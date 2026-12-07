import fs from 'node:fs';
import path from 'node:path';
import { API } from './sdk.mjs';

const pageMethods = new Set(API.page);
const locatorMethods = new Set(['getByRole', 'getByText', 'getByControlLabel', 'getByTestId', 'locator']);
const regionMethods = new Set(['region']);
const actions = new Set(['click', 'fill', 'follow', 'tap', 'chooseFile']);
const locatorApi = new Set(API.locator);
const pageMatchers = new Set(API.matchers.page);
const controlMatchers = new Set(API.matchers.locator);
const regionMatchers = new Set(API.matchers.region);

export function checkSdkCalls(source, file, { assertionOffsets } = {}) {
  const issues = [];
  const pattern = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[A-Za-z_$][\w$]*|[^\s]/gu;
  const regexPattern = /^\/(?![*/])(?:\\[^\r\n]|\[(?:\\[^\r\n]|[^\]\\\r\n])*\]|[^/\\[\r\n])+\/[a-z]*/u;
  const regexPrefixes = new Set([undefined, '(', '[', '{', '=', ':', ',', '!', '?', ';', 'return', 'throw', 'case', '&', '|', '>']);
  const tokens = [];
  for (let match; (match = pattern.exec(source));) {
    let text = match[0];
    if (text.startsWith('//') || text.startsWith('/*')) continue;
    if (text === '/' && regexPrefixes.has(tokens.at(-1)?.text)) {
      const literal = regexPattern.exec(source.slice(match.index));
      if (literal) {
        text = literal[0];
        pattern.lastIndex = match.index + text.length;
      }
    }
    tokens.push({ text, offset: match.index });
  }
  const value = index => tokens[index]?.text;
  const report = (index, code, message) => issues.push({
    code, file, line: source.slice(0, tokens[index].offset).split('\n').length, message,
  });
  const close = start => {
    let depth = 0;
    for (let cursor = start; cursor < tokens.length; cursor++) {
      if (value(cursor) === '(') depth++;
      if (value(cursor) === ')' && --depth === 0) return cursor;
    }
    return tokens.length;
  };
  const scopes = [new Map([['page', 'page']])];
  const binding = name => scopes.findLast(scope => scope.has(name))?.get(name);
  const assignedType = index => {
    let start = index;
    if (value(start) === 'await') start++;
    return binding(value(start)) === 'page' && value(start + 1) === '.'
      ? locatorMethods.has(value(start + 2)) ? 'locator' : regionMethods.has(value(start + 2)) ? 'region' : 'value'
      : value(start + 1) !== '.' && value(start + 1) !== '(' ? binding(value(start)) : undefined;
  };
  for (let index = 0; index < tokens.length; index++) {
    if (value(index) === '{') scopes.push(new Map());
    if (value(index) === '}' && scopes.length > 1) scopes.pop();
    if (['const', 'let'].includes(value(index)) && /^[A-Za-z_$][\w$]*$/u.test(value(index + 1) || '')) {
      scopes.at(-1).set(value(index + 1), value(index + 2) === '=' ? assignedType(index + 3) : undefined);
    } else if (value(index + 1) === '=' && value(index + 2) !== '=' &&
        !['const', 'let', '.'].includes(value(index - 1))) {
      scopes.findLast(scope => scope.has(value(index)))?.set(value(index), assignedType(index + 2));
    }
    if (value(index) === 'from' && /^['"]\./u.test(value(index + 1) || '')) {
      const relative = value(index + 1).slice(1, -1);
      if (!fs.existsSync(path.resolve(path.dirname(file), relative))) {
        report(index, 'SDK_IMPORT', `Relative import does not exist: ${relative}; tests/*.e2e.mjs imports ../sdk.mjs`);
      }
    }
    if ((assertionOffsets ? assertionOffsets.has(tokens[index].offset) : value(index) === 'expect') &&
        value(index + 1) === '(') {
      const end = close(index + 1);
      const subject = value(index + 2);
      const locator = (subject === 'page' && locatorMethods.has(value(index + 4))) ||
        (binding(subject) === 'locator' && value(index + 3) === ')');
      const region = (subject === 'page' && regionMethods.has(value(index + 4))) ||
        (binding(subject) === 'region' && value(index + 3) === ')');
      const plainPage = binding(subject) === 'page' && value(index + 3) === ')';
      let matcherIndex = end + 2;
      const negated = value(matcherIndex) === 'not';
      if (negated) matcherIndex += 2;
      const matcher = value(matcherIndex);
      if (binding(subject) === 'value' || /^['"`\d[{]/u.test(subject || '') ||
          ['null', 'true', 'false', 'undefined'].includes(subject)) {
        report(index, 'SDK_API', 'expect requires a Page or Locator; assert the visible business result, not a returned value');
      }
      if (value(end + 1) === '.' && (!(pageMatchers.has(matcher) || controlMatchers.has(matcher)) ||
          (negated && !API.matchers.not.includes(matcher)))) {
        report(index, 'SDK_API', `Unsupported expect matcher: ${matcher}; use the local E2E_GUIDE.md`);
      } else if ((plainPage && !pageMatchers.has(matcher)) || (locator && !controlMatchers.has(matcher)) ||
          (region && !regionMatchers.has(matcher))) {
        report(index, 'SDK_API', `${matcher} has the wrong Page/Locator subject`);
      }
      if ([';', '{', '}'].includes(value(index - 1)) || index === 0) {
        report(index, 'SDK_AWAIT', 'Await the SDK assertion (or return its Promise from a helper)');
      }
    }
    if (value(index) !== 'page' || value(index + 1) !== '.' || value(index + 3) !== '(') continue;
    let method = value(index + 2);
    if (!pageMethods.has(method) && !locatorMethods.has(method) && method !== 'follow') {
      report(index, 'SDK_API', `Unsupported Page method: ${method}`);
      continue;
    }
    if (!locatorMethods.has(method) && ([';', '{', '}'].includes(value(index - 1)) || index === 0)) {
      report(index, 'SDK_AWAIT', `Await page.${method}()`);
    }
    if (!locatorMethods.has(method)) continue;
    let cursor = close(index + 3) + 1;
    while (value(cursor) === '.' && value(cursor + 2) === '(') {
      method = value(cursor + 1);
      if (!locatorApi.has(method)) {
        report(cursor + 1, 'SDK_API', `Unsupported Locator method: ${method}; assertions use await expect(locator).matcher()`);
        break;
      }
      cursor = close(cursor + 2) + 1;
      if (actions.has(method)) {
        if ([';', '{', '}'].includes(value(index - 1)) || index === 0) report(index, 'SDK_AWAIT', 'Await the Locator action');
        break;
      }
    }
  }
  return issues;
}
