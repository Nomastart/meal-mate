import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const executeFile = promisify(execFile);
const localRuntime = fileURLToPath(new URL('./runtime/pcsdk.mjs', import.meta.url));
const runtime = fs.existsSync(localRuntime) ? localRuntime : fileURLToPath(new URL('../../scripts/pcsdk.mjs', import.meta.url));
const { parseSteps } = await import(pathToFileURL(runtime).href);
const { normalizeLayoutSelectors } = await import(new URL('./lib/inspect-preview-state.mjs', pathToFileURL(runtime)).href);
const cases = [];
const failure = (code, message) => Object.assign(new Error(message), { code });
const normalize = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const waitForTexts = (page, texts, mode, { timeoutMs = page.timeoutMs, stableMs = 500 } = {}) => {
  if (!Array.isArray(texts) || !texts.length ||
      texts.some(text => typeof text !== 'string' || !normalize(text))) {
    throw failure('INVALID_ARGUMENTS', 'Text waits require a non-empty string array');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000 ||
      !Number.isInteger(stableMs) || stableMs < 0 || stableMs > 10000) {
    throw failure('INVALID_ARGUMENTS', 'timeoutMs: 1..120000; stableMs: 0..10000');
  }
  const expected = [...new Set(texts.map(normalize))];
  return page.observed('wait', [JSON.stringify(expected)], { timeoutMs, observationDeadline: Date.now() + timeoutMs,
    flags: [`--${mode}-text`, '--stable-ms', String(stableMs)] });
};
const evidenceCommands = new Set(['snapshot', 'screenshot', 'logs', 'inspect', 'close']);
export const SCREENSHOT_MODES = ['all', 'explicit', 'failure', 'none'];
export const captureAfterTest = (mode, status) =>
  mode === 'all' || (mode === 'failure' && status !== 'passed');
export const hasUnknownOutcome = (error, command) => {
  if (['ACTION_RESULT_UNKNOWN', 'CLI_TRANSPORT_UNKNOWN', 'SESSION_BUSY', 'TEST_TIMEOUT'].includes(error?.code)) return true;
  if (error?.receipt?.outcomeKnown === true && error.receipt.dispatched === false) return false;
  const outcome = error?.receipt?.operation?.outcome;
  if (outcome === 'unknown') return true;
  if (['not-dispatched', 'confirmed', 'reconciled'].includes(outcome)) return false;
  if (error?.code === 'PREVIEW_WAIT_TIMEOUT') {
    if (error.receipt?.steps?.some(step => step.outcome === 'unknown')) return true;
    if (error.receipt?.phase === 'post-action' && error.receipt.steps?.length &&
        error.receipt.steps.every(step => step.op === 'wait' || ['confirmed', 'reconciled'].includes(step.outcome))) return false;
    if (error.receipt?.phase === 'post-action' && !error.receipt.steps && command) return false;
    return !['wait', 'waitForAnyText', 'waitForAllText', 'snapshot'].includes(command) &&
      error.receipt?.phase !== 'wait';
  }
  return error?.receipt?.phase === 'action' && !['TARGET_DISABLED', 'ACTION_FAILED'].includes(error.code);
};
const transientObservation = error => error?.code === 'PREVIEW_NOT_READY' &&
  /^(?:target-document-not-found|target-document-hidden|No readable business document)$/u.test(error.message);

export function test(name, options, run) {
  if (typeof options === 'function') [run, options] = [options, {}];
  options ||= {};
  if (typeof name !== 'string' || !name.trim() || typeof run !== 'function' ||
      Object.keys(options).some(key => !['tags', 'writes', 'checkpoints', 'requireFollow', 'restore'].includes(key)) ||
      !Array.isArray(options?.tags ?? []) || (options.tags ?? []).some(tag => typeof tag !== 'string') ||
      !Array.isArray(options.checkpoints ?? []) ||
      (options.checkpoints ?? []).some(name => typeof name !== 'string' || !name.trim()) ||
      new Set(options.checkpoints ?? []).size !== (options.checkpoints ?? []).length ||
      (options.requireFollow !== undefined && typeof options.requireFollow !== 'boolean') ||
      (options.writes !== undefined && typeof options.writes !== 'boolean') ||
      (options.restore !== undefined && (typeof options.restore !== 'function' || options.writes !== true))) {
    throw failure('INVALID_TEST', 'test(name, { tags?: string[], writes?: boolean, checkpoints?: string[], requireFollow?: boolean, restore?: function (requires writes:true) }, async ({ page, state }) => {})');
  }
  if (cases.some(entry => entry.name === name)) throw failure('DUPLICATE_TEST', name);
  cases.push({ name, tags: options.tags || [], writes: options.writes === true, run,
    checkpoints: options.checkpoints || [], requireFollow: options.requireFollow === true,
    ...(options.restore ? { restore: options.restore } : {}) });
}

export function takeTests() {
  return cases.splice(0);
}

export function redact(value) {
  return JSON.parse(JSON.stringify(value, (key, item) => {
    if (item instanceof RegExp) return item.toString();
    if (/token|authorization|cookie|secret|password|api[_-]?key|openid|open_id/iu.test(key)) return '***';
    if (item?.role === 'textbox' && 'value' in item) return { ...item, value: '***' };
    if (typeof item !== 'string') return item;
    return item.replace(/([?&](?:jwt_token|token|expired_at|key|authorization)=)[^&\s"']*/giu, '$1***')
      .replace(/\bBearer\s+[a-zA-Z0-9._~+/-]+=*/gu, 'Bearer ***')
      .replace(/\beyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\b/gu, '***');
  }));
}

async function invoke(args, cwd, timeout, { signal } = {}) {
  let output;
  let executionError;
  const execution = executeFile(process.execPath, [runtime, ...args], {
    cwd, timeout, killSignal: 'SIGKILL', maxBuffer: 16 * 1024 * 1024, encoding: 'utf8',
  });
  const abort = () => execution.child.kill('SIGKILL');
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  try {
    output = await execution;
  } catch (error) {
    if (error.killed || signal?.aborted) {
      if (execution.child.exitCode === null && execution.child.signalCode === null) {
        await new Promise(resolve => execution.child.once('close', resolve));
      }
      throw failure('CLI_TRANSPORT_UNKNOWN', 'CLI was cancelled without a confirmed outcome; inspect the session before any further action');
    }
    executionError = error;
    output = error;
  } finally {
    signal?.removeEventListener('abort', abort);
  }
  let receipt;
  try { receipt = JSON.parse(output.stdout); } catch {
    throw failure('CLI_TRANSPORT_UNKNOWN', 'CLI did not return a complete receipt; inspect the session before any further action');
  }
  if (!receipt || typeof receipt !== 'object' || typeof receipt.ok !== 'boolean') {
    throw failure('CLI_TRANSPORT_UNKNOWN', 'CLI returned no valid success/failure receipt');
  }
  if (executionError || receipt.ok === false) {
    throw Object.assign(failure(receipt.code || receipt.webgl?.code ||
      (receipt.webgl?.ok === false ? 'WEBGL_UNAVAILABLE' : 'PCSDK_FAILED'),
    receipt.error || receipt.webgl?.error || 'PCSDK command failed'), { receipt });
  }
  return receipt;
}

export function verifyCardLayout(inspection, { width, height, root = '.widget-root', contain, disjoint = [] } = {}) {
  if (![width, height].every(value => Number.isInteger(value) && value > 0) ||
      typeof root !== 'string' || !root.trim() || !Array.isArray(contain) || !contain.length ||
      !Array.isArray(disjoint) || [...contain, ...disjoint].some(selector => typeof selector !== 'string' || !selector.trim())) {
    throw failure('INVALID_ARGUMENTS', 'Card layout requires frame dimensions and non-empty contain selectors');
  }
  const selectors = [...new Set([root, ...contain, ...disjoint])];
  if (selectors.length > 10 || disjoint.some(selector => !contain.includes(selector)) || disjoint.includes(root)) {
    throw failure('INVALID_ARGUMENTS', 'Use at most ten selectors; disjoint selectors must be contained siblings');
  }
  const documents = (inspection.documents || []).filter(document =>
    document.layout?.selectors?.some(item => item.selector === root && item.count === 1));
  if (documents.length !== 1) throw failure('LAYOUT_UNAVAILABLE', 'Expected one active card document with one root');
  const layout = documents[0].layout;
  if (layout.viewport?.width !== width || layout.viewport?.height !== height) {
    throw failure('LAYOUT_UNAVAILABLE', `Card viewport is not ${width}x${height}`);
  }
  const items = new Map(layout.selectors.map(item => [item.selector, item]));
  const elementsFor = selector => {
    const item = items.get(selector);
    if (!item || item.error || !item.count || item.count !== item.elements?.length) {
      throw failure('LAYOUT_UNAVAILABLE', `Missing or incomplete layout evidence: ${selector}`);
    }
    for (const element of item.elements) {
      const rect = element.rect;
      if (!rect || ![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ||
          rect.width <= 0 || rect.height <= 0 || [element, ...(element.ancestors || [])].some(node =>
            node.style?.display === 'none' || node.style?.visibility === 'hidden' || node.style?.opacity === '0')) {
        throw failure('LAYOUT_UNAVAILABLE', `Hidden or invalid layout element: ${selector}`);
      }
    }
    return item.elements;
  };
  const rootRect = elementsFor(root)[0].rect;
  const tolerance = 0.5;
  if (Math.abs(rootRect.x) > tolerance || Math.abs(rootRect.y) > tolerance ||
      Math.abs(rootRect.width - width) > tolerance || Math.abs(rootRect.height - height) > tolerance) {
    throw failure('ASSERTION_FAILED', 'Card root does not fill the requested viewport');
  }
  const measured = contain.flatMap(selector => elementsFor(selector).map(element => ({ selector, rect: element.rect })));
  for (const { selector, rect } of measured) {
    if (rect.x < -tolerance || rect.y < -tolerance || rect.x + rect.width > width + tolerance ||
        rect.y + rect.height > height + tolerance) {
      throw failure('ASSERTION_FAILED', `Card content outside viewport: ${selector}`);
    }
  }
  for (const selector of contain) {
    for (const element of elementsFor(selector)) {
      for (const ancestor of element.ancestors || []) {
        const bounds = ancestor.rect;
        const overflowX = ancestor.style?.overflowX || ancestor.style?.overflow;
        const overflowY = ancestor.style?.overflowY || ancestor.style?.overflow;
        const clipped = value => ['hidden', 'clip', 'scroll', 'auto'].includes(value);
        if (bounds && ((clipped(overflowX) && (element.rect.x < bounds.x - tolerance ||
            element.rect.x + element.rect.width > bounds.x + bounds.width + tolerance)) ||
            (clipped(overflowY) && (element.rect.y < bounds.y - tolerance ||
            element.rect.y + element.rect.height > bounds.y + bounds.height + tolerance)))) {
          throw failure('ASSERTION_FAILED', 'Card content clipped by ancestor: ' + selector);
        }
      }
    }
  }
  const siblings = measured.filter(item => disjoint.includes(item.selector));
  for (let index = 0; index < siblings.length; index++) {
    for (let next = index + 1; next < siblings.length; next++) {
      const first = siblings[index].rect;
      const second = siblings[next].rect;
      if (Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x) > tolerance &&
          Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y) > tolerance) {
        throw failure('ASSERTION_FAILED', `Card content overlaps: ${siblings[index].selector} / ${siblings[next].selector}`);
      }
    }
  }
  return { viewport: layout.viewport, checkedElements: measured.length };
}

export class Page {
  constructor({ projectRoot, sessionFile, outputDir, timeoutMs = 10000, readTimeoutMs = timeoutMs, screenshots = 'none', transport = invoke }) {
    if (!SCREENSHOT_MODES.includes(screenshots)) throw failure('INVALID_ARGUMENTS', `screenshots: ${SCREENSHOT_MODES.join('|')}`);
    if ([timeoutMs, readTimeoutMs].some(value => !Number.isInteger(value) || value < 1 || value > 120000)) {
      throw failure('INVALID_ARGUMENTS', 'Command timeouts must be integers from 1 to 120000');
    }
    this.projectRoot = path.resolve(projectRoot);
    this.sessionFile = path.resolve(sessionFile);
    this.outputDir = path.resolve(outputDir);
    this.timeoutMs = timeoutMs;
    this.readTimeoutMs = readTimeoutMs;
    this.transport = transport;
    this.screenshotMode = screenshots;
    this.events = [];
    this.screenshots = [];
    this.visualRequests = [];
    this.assertions = 0;
    this.errors = [];
    this.attempts = [];
    this.requiredCheckpoints = [];
    this.requireFollow = false;
    this.checkpointAssertions = 0;
    this.failedOperation = null;
    this.uncertain = false;
    this.busy = false;
    this.captureIndex = 0;
    this.pending = new Set();
    this.controlInventory = new Map();
    this.ended = false;
    this.deadline = Infinity;
    this.abortController = new AbortController();
    this.activeCommand = null;
  }

  track(operation) {
    if (this.ended) {
      const rejected = Promise.reject(failure('TEST_ENDED', 'Test already ended; no further operation allowed'));
      rejected.catch(() => {});
      return rejected;
    }
    const promise = Promise.resolve().then(operation);
    this.pending.add(promise);
    promise.then(() => this.pending.delete(promise), error => {
      this.pending.delete(promise);
      if (!this.errors.includes(error)) this.errors.push(error);
    });
    return promise;
  }

  async finish() {
    const outstanding = [...this.pending];
    this.ended = true;
    await Promise.allSettled(outstanding);
    if (outstanding.length) throw failure('UNAWAITED_OPERATIONS', 'Test returned before SDK operations finished; await every operation');
    if (this.errors.length) throw this.errors[0];
    if (this.coverage.missing.length) throw failure('COVERAGE_INCOMPLETE',
      `Required business checkpoints not reached: ${this.coverage.missing.join(', ')}`);
    if (this.requireFollow && !this.coverage.followVerified) {
      throw failure('COVERAGE_INCOMPLETE', 'Required Feed CTA follow was not verified; open landing is not navigation coverage');
    }
  }

  get coverage() {
    const reached = this.events.filter(event => event.checkpoint).map(event => event.checkpoint);
    const followVerified = this.events.some(event => event.receipt?.steps?.some(step =>
      step.op === 'follow' && step.outcome === 'confirmed' && ['native', 'preview-bridge'].includes(step.navigation?.mode)));
    return { required: this.requiredCheckpoints, reached,
      missing: this.requiredCheckpoints.filter(name => !reached.includes(name)),
      requireFollow: this.requireFollow, followVerified };
  }

  require(condition, reason) {
    if (typeof condition !== 'boolean' || typeof reason !== 'string' || !reason.trim()) {
      throw failure('INVALID_ARGUMENTS', 'require(boolean, reason) needs an observed precondition and explanation');
    }
    if (!condition) {
      const error = failure('PRECONDITION_NOT_MET', reason);
      this.failedOperation ||= error;
      throw error;
    }
  }

  recordActions(receipt) {
    for (const step of receipt?.steps || []) {
      if (step.outcome !== 'confirmed' || !step.control) continue;
      const key = JSON.stringify([step.scope, step.route, step.control.id]);
      const observed = this.controlInventory.get(key);
      this.controlInventory.set(key, { ...observed, ...step.control,
        scope: step.scope, route: step.route, operated: true });
    }
  }

  async cancel() {
    this.ended = true;
    this.abortController.abort();
    await Promise.allSettled([...this.pending, this.activeCommand].filter(Boolean));
  }

  async command(command, inputs = [], {
    timeoutMs = ['snapshot', 'inspect', 'logs', 'screenshot'].includes(command) ? this.readTimeoutMs : this.timeoutMs,
    flags = [], observationDeadline, locator, resolvedControl,
  } = {}) {
    const remaining = this.deadline - Date.now();
    if (remaining <= 0) throw failure('TEST_TIMEOUT', 'Test deadline exceeded; no more commands dispatched');
    timeoutMs = Math.min(timeoutMs, remaining);
    if (this.busy) throw failure('CONCURRENT_ACTIONS', 'Await each PCSDK operation; one session cannot run parallel commands');
    if (this.uncertain && !['snapshot', 'screenshot', 'logs', 'inspect'].includes(command)) {
      throw failure('ACTION_RESULT_UNKNOWN', `Inspect and reconcile ${this.sessionFile} before continuing; no automatic replay`);
    }
    if (this.failedOperation && !evidenceCommands.has(command)) {
      throw failure('PRIOR_OPERATION_FAILED',
        `A previous SDK command or assertion failed (${this.failedOperation.code || 'UNKNOWN'}); only snapshot, logs, inspect, screenshot or close may follow for evidence and cleanup`);
    }
    this.busy = true;
    const startedAt = new Date().toISOString();
    const operated = ['click', 'follow', 'fill', 'tap', 'choose-file'].includes(command) && this.latest
      ? this.controlInventory.get(JSON.stringify([this.latest.scope, this.latest.route, inputs[0]])) : null;
    const currentControl = resolvedControl || (operated && this.latest.controls.find(control => control.id === inputs[0]));
    const actionContext = ['click', 'follow', 'fill', 'tap', 'choose-file'].includes(command) ? {
      target: inputs[0], ...(locator ? { locator } : {}),
      ...(currentControl ? { resolvedControl: {
        id: currentControl.id, role: currentControl.role, label: currentControl.label,
        scope: this.latest.scope, route: this.latest.route,
      } } : {}),
    } : {};
    const observationRetries = [];
    try {
      let receipt;
      const readDeadline = Math.min(observationDeadline ?? 0, this.deadline);
      while (true) {
        const budget = observationDeadline === undefined ? timeoutMs : Math.min(timeoutMs, Math.max(1, readDeadline - Date.now()));
        this.activeCommand = this.transport([command, ...inputs, ...flags,
          '--project-root', this.projectRoot, '--session-file', this.sessionFile,
          '--timeout-ms', String(budget)], this.projectRoot, Math.min(this.deadline - Date.now(), Math.max(180000, budget * 4)),
        { signal: this.abortController.signal });
        try {
          receipt = await this.activeCommand;
          if (command === 'wait' && receipt.state && receipt.state !== 'ready') {
            throw Object.assign(failure('PREVIEW_WAIT_TIMEOUT', 'Wait returned a non-ready business document'), {
              receipt: { phase: 'wait', outcomeKnown: true, dispatched: false, observation: receipt },
            });
          }
          break;
        } catch (error) {
          if (!['snapshot', 'wait'].includes(command) || !transientObservation(error) || hasUnknownOutcome(error, command) ||
              this.abortController.signal.aborted || Date.now() >= readDeadline || observationRetries.length >= 2) {
            throw error;
          }
          observationRetries.push({ code: error.code, message: error.message });
          await new Promise(resolve => setTimeout(resolve, Math.min(150, Math.max(0, readDeadline - Date.now()))));
          if (Date.now() >= readDeadline) throw error;
        }
      }
      this.recordActions(receipt);
      this.latest = receipt.scope && Array.isArray(receipt.controls) ? receipt : this.latest;
      for (const control of receipt.controls || []) {
        const key = JSON.stringify([receipt.scope, receipt.route, control.id]);
        if (!this.controlInventory.has(key)) this.controlInventory.set(key, {
          scope: receipt.scope, route: receipt.route, id: control.id, role: control.role, label: control.label,
          operated: false,
        });
      }
      if (operated) operated.operated = true;
      this.events.push(redact({ command, startedAt, durationMs: Date.now() - Date.parse(startedAt),
        ...(observationRetries.length ? { observationRetries } : {}),
        ...actionContext, receipt }));
      return receipt;
    } catch (error) {
      this.recordActions(error.receipt);
      this.uncertain ||= hasUnknownOutcome(error, command);
      this.failedOperation ||= error;
      this.errors.push(error);
      this.events.push(redact({ command, startedAt, durationMs: Date.now() - Date.parse(startedAt),
        ...(observationRetries.length ? { observationRetries } : {}),
        ...actionContext,
        error: { code: error.code, message: error.message, receipt: error.receipt } }));
      throw error;
    } finally {
      this.activeCommand = null;
      this.busy = false;
    }
  }

  async checkpoint(name = 'checkpoint', options = {}) {
    const screenshot = options.screenshot ?? this.screenshotMode === 'all';
    if (typeof name !== 'string' || !name.trim() || typeof screenshot !== 'boolean') {
      throw failure('INVALID_ARGUMENTS', 'checkpoint requires a name and optional screenshot boolean');
    }
    if (this.requiredCheckpoints.includes(name) && this.assertions <= this.checkpointAssertions) {
      throw failure('CHECKPOINT_WITHOUT_ASSERTION', 'Assert the business result before each required checkpoint');
    }
    if (this.requiredCheckpoints.includes(name)) this.checkpointAssertions = this.assertions;
    if (Object.hasOwn(options, 'screenshot') && screenshot) {
      this.visualRequests.push({ type: 'checkpoint', name: name.trim() });
    }
    const event = { checkpoint: name, timestamp: new Date().toISOString(),
      scope: this.latest?.scope, route: this.latest?.route };
    this.events.push(event);
    const request = Object.hasOwn(options, 'screenshot') && screenshot ? this.visualRequests.at(-1) : undefined;
    const image = screenshot ? await this.capture(name, undefined, request) : null;
    event.screenshot = image?.path || null;
    return image || { name, ...event };
  }

  async screenshot(options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) ||
        Object.keys(options).some(key => !['path', 'fullPage', 'type'].includes(key)) ||
        (options.fullPage !== undefined && options.fullPage !== false) ||
        (options.type !== undefined && options.type !== 'png') ||
        (options.path !== undefined && (typeof options.path !== 'string' || !options.path.endsWith('.png')))) {
      throw failure('INVALID_ARGUMENTS', 'screenshot supports path, type:png and fullPage:false only');
    }
    this.visualRequests.push({ type: 'screenshot', path: options.path || null });
    const image = await this.capture('screenshot', options.path, this.visualRequests.at(-1));
    return image ? fs.readFileSync(image.path) : null;
  }

  nextScreenshotPath(name) {
    let target;
    do {
      const filename = `${String(++this.captureIndex).padStart(3, '0')}-${name.replace(/[^a-zA-Z0-9_-]/gu, '-').slice(0, 60) || 'state'}.png`;
      target = path.join(this.outputDir, filename);
    } while (fs.lstatSync(target, { throwIfNoEntry: false }));
    return target;
  }

  async capture(name, outputPath, visualRequest) {
    if (this.screenshotMode === 'none') return null;
    const target = outputPath === undefined ? this.nextScreenshotPath(name) : path.resolve(this.outputDir, outputPath);
    if (!target.startsWith(`${this.outputDir}${path.sep}`)) {
      throw failure('INVALID_ARGUMENTS', 'Screenshot path must stay inside this test output directory');
    }
    for (let ancestor = target; ancestor !== this.outputDir; ancestor = path.dirname(ancestor)) {
      if (fs.lstatSync(ancestor, { throwIfNoEntry: false })?.isSymbolicLink()) {
        throw failure('INVALID_ARGUMENTS', 'Screenshot path must not contain symlinks');
      }
    }
    if (fs.existsSync(target)) throw failure('SCREENSHOT_EXISTS', 'Choose a new screenshot path; existing evidence is not overwritten');
    await this.command('screenshot', [target]);
    const entry = { name, path: target, scope: this.latest?.scope, route: this.latest?.route, review: 'pending' };
    if (visualRequest) entry.visualRequest = visualRequest;
    this.screenshots.push(entry);
    return entry;
  }

  async observed(command, inputs, options) {
    if (this.screenshotMode !== 'all') return this.command(command, inputs, options);
    const target = this.nextScreenshotPath(command);
    const result = await this.command(command, inputs, { ...options,
      flags: [...(options?.flags || []), '--screenshot', target] });
    this.screenshots.push({ name: command, path: target, scope: result.scope, route: result.route, review: 'pending' });
    return result;
  }

  async open(surface = 'feed', { readyText, timeoutMs = 60000, previewScene } = {}) {
    if (previewScene !== undefined && !['feed', 'post'].includes(previewScene)) {
      throw failure('INVALID_ARGUMENTS', 'previewScene accepts feed or post');
    }
    const flags = previewScene === undefined ? [] : ['--preview-scene', previewScene];
    if (readyText === undefined) return this.observed('open', [surface], { timeoutMs, flags });
    if (typeof readyText !== 'string' || !normalize(readyText)) throw failure('INVALID_ARGUMENTS', 'readyText must be non-empty business text');
    const deadline = Date.now() + timeoutMs;
    const opened = await this.command('open', [surface], { timeoutMs, flags });
    if (normalize(opened.text).includes(normalize(readyText))) {
      if (this.screenshotMode === 'all') await this.capture('open-ready');
      return opened;
    }
    return this.observed('wait', [readyText], { timeoutMs: Math.max(1, deadline - Date.now()) });
  }
  async checkWebgl() {
    const receipt = await this.command('doctor', [], { timeoutMs: 30000 });
    if (receipt.webgl?.available !== true) {
      const error = failure('WEBGL_NOT_VERIFIED', 'No verified WebGL context; inspect project detection and browser setup before testing rendering');
      this.failedOperation ||= error;
      this.errors.push(error);
      throw error;
    }
    return receipt.webgl;
  }
  snapshot({ timeoutMs = this.readTimeoutMs } = {}) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw failure('INVALID_ARGUMENTS', 'timeoutMs must be an integer from 1 to 120000');
    }
    return this.command('snapshot', [], { timeoutMs, flags: ['--limit', '100'] });
  }
  logs({ since, level, limit, clear = false } = {}) {
    if ((since !== undefined && typeof since !== 'string') ||
        (level !== undefined && !['all', 'warning', 'error'].includes(level)) ||
        (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 100)) ||
        typeof clear !== 'boolean') {
      throw failure('INVALID_ARGUMENTS', 'logs requires a string cursor, all|warning|error, limit 1..100 and boolean clear');
    }
    return this.command('logs', [], { flags: [
      ...(since === undefined ? [] : ['--since', since]),
      ...(level === undefined ? [] : ['--level', level]),
      ...(limit === undefined ? [] : ['--limit', String(limit)]),
      ...(clear ? ['--clear'] : []),
    ] });
  }
  network(steps = [], { durationMs = 1000, urlIncludes = '/api/', timeoutMs = this.timeoutMs } = {}) {
    if (!Array.isArray(steps) || !Number.isInteger(durationMs) || durationMs < 1 || durationMs > 60000 ||
        typeof urlIncludes !== 'string' || !urlIncludes.trim() ||
        !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw failure('INVALID_ARGUMENTS', 'network requires a steps array, durationMs 1..60000, URL substring and timeoutMs 1..120000');
    }
    const parsed = steps.length ? parseSteps('run', [JSON.stringify(steps)]) : [];
    return this.command('network', parsed.length ? [JSON.stringify(parsed)] : [], {
      timeoutMs, flags: ['--duration-ms', String(durationMs), '--url-includes', urlIncludes],
    });
  }
  inspect(selectors) { return this.command('inspect', [JSON.stringify(normalizeLayoutSelectors(selectors))]); }
  setCardFrame({ width, height } = {}) {
    if (![width, height].every(value => Number.isInteger(value) && value >= 1 && value <= 4096)) {
      throw failure('INVALID_ARGUMENTS', 'Card frame width and height must be integers from 1 to 4096');
    }
    return this.command('card-frame', [String(width), String(height)]);
  }
  async assertCardLayout(options) {
    const { root = '.widget-root', contain = [], disjoint = [] } = options || {};
    if (!Array.isArray(contain) || !Array.isArray(disjoint)) {
      throw failure('INVALID_ARGUMENTS', 'contain and disjoint must be selector arrays');
    }
    const selectors = [...new Set([root, ...contain, ...disjoint])];
    try {
      const inspection = await this.inspect(selectors);
      const result = verifyCardLayout(inspection, options);
      this.assertions++;
      this.events.push({ assertion: 'card frame content is visible and non-overlapping', status: 'passed', ...result });
      return result;
    } catch (error) {
      this.failedOperation ||= error;
      if (!this.errors.includes(error)) this.errors.push(error);
      throw error;
    }
  }
  close() { return this.command('close'); }
  scroll(direction, distance) { return this.observed('scroll', [direction, ...(distance === undefined ? [] : [String(distance)])]); }
  async run(steps) {
    const parsed = parseSteps('run', [JSON.stringify(steps)]);
    if (this.screenshotMode !== 'all') {
      const receipt = await this.command('run', [JSON.stringify(parsed)]);
      return receipt.steps || [];
    }
    const results = [];
    for (const step of parsed) {
      const receipt = await this.observed('run', [JSON.stringify([step])]);
      results.push(...(receipt.steps || []).map(result => ({ ...result, step: results.length + 1 })));
    }
    return results;
  }
  async waitForText(text, { absent = false, timeoutMs = this.timeoutMs, stableMs = 500 } = {}) {
    if (typeof text !== 'string' || !normalize(text)) {
      throw failure('INVALID_ARGUMENTS',
        'waitForText accepts one non-empty string; use waitForAnyText([...]) for alternatives or waitForAllText([...]) for simultaneous texts');
    }
    if (!Number.isInteger(stableMs) || stableMs < 0 || stableMs > 10000) {
      throw failure('INVALID_ARGUMENTS', 'stableMs must be an integer from 0 to 10000');
    }
    return this.observed('wait', [text], { timeoutMs,
      flags: [...(absent ? ['--absent'] : []), '--stable-ms', String(stableMs)] });
  }
  async waitForAnyText(texts, options) {
    return waitForTexts(this, texts, 'any', options);
  }
  async waitForAllText(texts, options) {
    return waitForTexts(this, texts, 'all', options);
  }
  getByRole(role, { name, exact = true } = {}) { return new Locator(this, { role, name, exact }); }
  getByText(text, { exact = true } = {}) { return new Locator(this, { text, exact }); }
  getByControlLabel(name, { exact = true } = {}) { return new Locator(this, { name, exact }); }
  getByTestId(testId) { return new Locator(this, { testId }); }
  region(selector) { return new Region(this, selector); }
  locator(target) { return new Locator(this, { target }); }
  follow(target) { return this.locator(target).follow(); }
  chooseFile(target, fixture, options) { return this.locator(target).chooseFile(fixture, options); }

  async controls({ timeoutMs = this.timeoutMs } = {}) {
    const deadline = Date.now() + timeoutMs;
    const first = await this.command('snapshot', [], { timeoutMs, flags: ['--all-controls'] });
    const controls = [...first.controls];
    let current = first;
    while (current.nextOffset !== undefined) {
      if (controls.length >= 1000) throw failure('TOO_MANY_CONTROLS', 'Narrow the test to a smaller page state');
      if (Date.now() >= deadline) throw failure('ASSERTION_FAILED', 'Control discovery deadline exceeded');
      const offset = current.nextOffset;
      if (!Number.isInteger(offset) || offset !== controls.length) throw failure('INCOMPLETE_CONTROLS', 'Invalid pagination; controls were not fully discovered');
      current = await this.command('snapshot', [], { timeoutMs: Math.max(1, deadline - Date.now()),
        flags: ['--limit', '100', '--offset', String(offset)] });
      if (current.route !== first.route || current.text !== first.text || current.totalControls !== first.totalControls) {
        throw failure('PAGE_CHANGED', 'Page changed during control discovery; observe again without replaying writes');
      }
      controls.push(...current.controls);
    }
    if (controls.length !== first.totalControls || new Set(controls.map(control => control.id)).size !== controls.length) {
      throw failure('INCOMPLETE_CONTROLS', 'Control pages were incomplete or overlapping; no action dispatched');
    }
    return controls;
  }
}

export class Region {
  constructor(page, selector) {
    if (typeof selector !== 'string' || !selector.trim() || selector.length > 300) {
      throw failure('INVALID_ARGUMENTS', 'region requires one CSS selector up to 300 characters');
    }
    this.page = page;
    this.selector = selector;
  }
  async resolve({ timeoutMs = this.page.readTimeoutMs } = {}) {
    const inspection = await this.page.command('inspect', [JSON.stringify([this.selector])], { timeoutMs });
    const documents = inspection.documents || [];
    const receipt = { condition: { region: this.selector }, observation: inspection };
    if (documents.length !== 1) {
      throw Object.assign(failure('PREVIEW_NOT_READY', 'Region requires one bound business document'), { receipt });
    }
    const selected = documents[0].layout?.selectors?.find(entry => entry.selector === this.selector);
    if (selected?.error) throw Object.assign(failure('INVALID_SELECTOR', selected.error), { receipt });
    if (selected?.visibleCount > 1) throw Object.assign(failure('AMBIGUOUS_TARGET', 'Region matches multiple visible elements'), { receipt });
    if (inspection.state !== 'ready' || selected?.visibleCount !== 1) {
      throw Object.assign(failure('TARGET_NOT_FOUND', 'No unique visible region in a ready document'), { receipt });
    }
    const element = selected.elements.find(entry => entry.visible);
    if (!element || element.textTruncated) {
      throw Object.assign(failure('INCOMPLETE_REGION', 'Region text is missing or truncated; narrow the selector'), { receipt });
    }
    return { ...element, label: element.text, documentKey: documents[0].documentKey, route: documents[0].renderedRoute };
  }
}

export class Locator {
  constructor(page, query, index) { this.page = page; this.query = query; this.index = index; }
  nth(index) {
    if (!Number.isInteger(index) || index < 0) throw failure('INVALID_ARGUMENTS', 'nth requires a non-negative integer');
    return new Locator(this.page, this.query, index);
  }
  async resolve(options) {
    const { role, name, target, text, testId, exact = true } = this.query;
    const query = { ...this.query, ...(this.index === undefined ? {} : { index: this.index }) };
    if (typeof exact !== 'boolean' || Object.entries(this.query).some(([key, value]) =>
      key !== 'exact' && !(['name', 'text'].includes(key) && value instanceof RegExp) &&
      !(key === 'name' && value === undefined && typeof role === 'string') &&
      (typeof value !== 'string' || !normalize(value)))) {
      throw failure('INVALID_ARGUMENTS', 'Locator requires a non-empty role, label, ref or test ID; name/text also accept RegExp');
    }
    let controls;
    try {
      controls = await this.page.controls(options);
    } catch (error) {
      const latest = this.page.latest;
      error.receipt ||= {};
      error.receipt.phase ||= 'resolve-locator';
      error.receipt.condition ||= { locator: query };
      error.receipt.observation ||= latest ? {
        scope: latest.scope,
        route: latest.route,
        text: String(latest.text || '').slice(0, 600),
        controls: latest.controls?.slice(0, 12),
        totalControls: latest.totalControls,
      } : undefined;
      throw error;
    }
    const matchesLabel = (actual, expected) => expected instanceof RegExp
      ? new RegExp(expected.source, expected.flags).test(normalize(actual))
      : exact ? normalize(actual) === normalize(expected) : normalize(actual).includes(normalize(expected));
    const matches = controls.filter(control => (!role || control.role === role) &&
      (name === undefined || matchesLabel(control.label, name)) &&
      (target === undefined || (target.startsWith('@') ? control.id === target : normalize(control.label) === normalize(target))) &&
      (testId === undefined || control.testId === testId) &&
      (text === undefined || matchesLabel(control.label, text)));
    const selected = this.index === undefined ? matches : matches.slice(this.index, this.index + 1);
    if (selected.length !== 1) {
      const latest = this.page.latest;
      const relevance = control => {
        let score = 0;
        for (const [actual, expected] of [[control.label, name ?? text ?? target], [control.testId, testId]]) {
          if (expected instanceof RegExp) {
            if (new RegExp(expected.source, expected.flags).test(normalize(actual))) score += 4;
          } else if (typeof expected === 'string' && normalize(actual) && normalize(expected)) {
            const actualText = normalize(actual).toLocaleLowerCase();
            const expectedText = normalize(expected).toLocaleLowerCase();
            if (actualText === expectedText) score += 8;
            else if (actualText.includes(expectedText) || expectedText.includes(actualText)) score += 4;
            else if (actualText.length >= 3 && expectedText.length >= 3 && actualText.slice(0, 3) === expectedText.slice(0, 3)) score += 2;
          }
        }
        return score;
      };
      const candidates = controls.map((control, order) => ({ control, order,
        roleMatch: Boolean(role && control.role === role), score: relevance(control) }))
        .sort((left, right) => Number(right.roleMatch) - Number(left.roleMatch) ||
          right.score - left.score || left.order - right.order)
        .slice(0, 12).map(({ control }) => control);
      const receipt = {
        condition: { locator: query },
        observation: latest ? {
          scope: latest.scope,
          route: latest.route,
          text: String(latest.text || '').slice(0, 600),
          controls: candidates,
          totalControls: controls.length,
          ...(controls.length > candidates.length ? { controlsTruncated: true } : {}),
        } : undefined,
      };
      throw Object.assign(failure(selected.length ? 'AMBIGUOUS_TARGET' : 'TARGET_NOT_FOUND',
        `Control matches: ${selected.length}; inspect observation.controls labels, use exact:false for an intentional partial name, or nth for a known duplicate; no action dispatched`),
      { receipt });
    }
    return selected[0];
  }
  async action(command, values = [], { timeoutMs = this.page.timeoutMs, recover = false } = {}) {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw failure('INVALID_ARGUMENTS', 'timeoutMs: 1..120000');
    if (typeof recover !== 'boolean') throw failure('INVALID_ARGUMENTS', 'recover must be a boolean');
    const deadline = Date.now() + timeoutMs;
    let control;
    let lastResolutionError;
    const withLastResolution = error => {
      if (!lastResolutionError) return error;
      error.receipt ||= {};
      error.receipt.lastResolutionError = {
        code: lastResolutionError.code, message: lastResolutionError.message, receipt: lastResolutionError.receipt,
      };
      return error;
    };
    while (!control) {
      try {
        control = await this.resolve({ timeoutMs: Math.max(1, deadline - Date.now()) });
        if (control.disabled || (command === 'fill' && control.readonly)) {
          const readonly = !control.disabled;
          const observation = this.page.latest;
          const receipt = { condition: { locator: { ...this.query, ...(this.index === undefined ? {} : { index: this.index }) } },
            observation: observation ? { scope: observation.scope, route: observation.route,
              text: String(observation.text || '').slice(0, 600), controls: [control], totalControls: observation.totalControls } : undefined };
          control = null;
          throw Object.assign(failure(readonly ? 'TARGET_READONLY' : 'TARGET_DISABLED',
            'Target did not become editable/enabled; no action dispatched'), { receipt });
        }
      } catch (error) {
        if (!['TARGET_NOT_FOUND', 'TARGET_DISABLED', 'TARGET_READONLY'].includes(error.code) ||
            (error.code === 'TARGET_NOT_FOUND' && this.query.target?.startsWith('@'))) {
          if (lastResolutionError && error.code === 'CDP_TIMEOUT' &&
              (error.budgetExhausted || error.receipt?.budgetExhausted) && Date.now() >= deadline) {
            const result = withLastResolution(Object.assign(failure(lastResolutionError.code, lastResolutionError.message), {
              receipt: { ...lastResolutionError.receipt, cause: { code: error.code, message: error.message, receipt: error.receipt } },
            }));
            if (this.page.failedOperation === error) this.page.failedOperation = result;
            const errorIndex = this.page.errors.indexOf(error);
            if (errorIndex !== -1) this.page.errors[errorIndex] = result;
            throw result;
          }
          throw withLastResolution(error);
        }
        lastResolutionError = error;
        if (Date.now() >= deadline) throw withLastResolution(Object.assign(failure(error.code, error.message), { receipt: { ...error.receipt } }));
        await new Promise(resolve => setTimeout(resolve, Math.min(150, Math.max(0, deadline - Date.now()))));
        if (Date.now() >= deadline) throw withLastResolution(Object.assign(failure(error.code, error.message), { receipt: { ...error.receipt } }));
      }
    }
    const receipt = await this.page.observed(command, [control.id, ...values], {
      timeoutMs: Math.max(1, deadline - Date.now()),
      locator: { ...this.query, ...(this.index === undefined ? {} : { index: this.index }) },
      resolvedControl: control,
    });
    const attempt = recover && this.page.attempts.findLast(attempt => !attempt.recovered);
    if (attempt) {
      attempt.recovered = true;
      attempt.recoveredBy = { command, target: control.id };
      this.page.errors = this.page.errors.filter(error => error !== attempt.error);
    }
    return receipt;
  }
  click(options) { return this.action('click', [], options); }
  fill(value, options) { return this.action('fill', [value], options); }
  chooseFile(fixture, options) { return this.action('choose-file', [fixture], options); }
  follow(options) { return this.action('follow', [], options); }
  tap(x, y, options) { return this.action('tap', [String(x), String(y)], options); }
}

export function expect(subject) {
  if (!(subject instanceof Page) && !(subject instanceof Locator) && !(subject instanceof Region)) {
    throw failure('INVALID_ASSERTION_SUBJECT', 'SDK expect requires a Page, Locator or Region; use node:assert/strict for scalar values');
  }
  const page = subject instanceof Page ? subject : subject.page;
  const check = async (description, probe, { timeoutMs = page.timeoutMs } = {}) => {
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw failure('INVALID_ARGUMENTS', 'timeoutMs must be an integer from 1 to 120000');
    }
    const deadline = Date.now() + timeoutMs;
    let lastObservation;
    try {
      do {
        let matched = false;
        try {
          matched = await probe(Math.max(1, deadline - Date.now()), observation => { lastObservation = observation; });
        } catch (error) {
          if (error.code !== 'TARGET_NOT_FOUND') throw error;
        }
        if (matched) {
          page.assertions++;
          page.events.push({ assertion: description, status: 'passed' });
          return;
        }
        await new Promise(resolve => setTimeout(resolve, Math.min(150, Math.max(0, deadline - Date.now()))));
      } while (Date.now() < deadline);
      throw Object.assign(failure('ASSERTION_FAILED', description), lastObservation
        ? { receipt: { condition: { assertion: description }, observation: lastObservation } } : {});
    } catch (error) {
      page.failedOperation ||= error;
      page.errors.push(error);
      throw error;
    }
  };
  const contains = async (text, absent, options) => {
    try {
      await page.waitForText(text, { ...options, absent });
      page.assertions++;
      page.events.push({ assertion: absent ? 'text absent' : 'text present', status: 'passed' });
    } catch (error) {
      page.failedOperation ||= error;
      if (!page.errors.includes(error)) page.errors.push(error);
      throw error;
    }
  };
  const nonempty = text => {
    if (typeof text !== 'string' || !normalize(text)) throw failure('INVALID_ARGUMENTS', 'Expected text must not be empty');
    return text;
  };
  const scopedText = (text, absent, options) => {
    nonempty(text);
    return subject instanceof Page ? contains(text, absent, options)
      : check(absent ? 'control does not contain text' : 'control contains expected text',
        async (timeoutMs, observe) => {
          const resolved = await subject.resolve({ timeoutMs });
          observe(resolved);
          return normalize(resolved.label).includes(normalize(text)) !== absent;
        }, options);
  };
  const multipleTexts = async (texts, options, all = false) => {
    if (!(subject instanceof Page) || !Array.isArray(texts) || !texts.length ||
        texts.some(text => typeof text !== 'string' || !normalize(text))) {
      throw failure('INVALID_ARGUMENTS', 'Text matchers require page and a non-empty string array');
    }
    const expected = [...new Set(texts.map(normalize))];
    const description = `page contains ${all ? 'all' : 'one'} of: ${expected.join(' | ')}`;
    try {
      await (all ? page.waitForAllText(expected, options) : page.waitForAnyText(expected, options));
      page.assertions++;
      page.events.push({ assertion: description, status: 'passed' });
    } catch (error) {
      page.failedOperation ||= error;
      if (!page.errors.includes(error)) page.errors.push(error);
      throw error;
    }
  };
  const matchers = {
    toContainText: (text, options) => scopedText(text, false, options),
    toContainAnyText: (texts, options) => multipleTexts(texts, options),
    toContainAllText: (texts, options) => multipleTexts(texts, options, true),
    toContainTextInOrder: (texts, options) => {
      if (!Array.isArray(texts) || texts.length < 2 || texts.some(text => typeof text !== 'string' || !normalize(text))) {
        throw failure('INVALID_ARGUMENTS', 'toContainTextInOrder requires at least two non-empty strings');
      }
      const expected = texts.map(normalize);
      return check(`text occurs in order: ${expected.join(' → ')}`, async (timeoutMs, observe) => {
        const resolved = subject instanceof Page ? await page.command('snapshot', [], { timeoutMs })
          : await subject.resolve({ timeoutMs });
        observe(resolved);
        if (resolved.textTruncated || (resolved.state && resolved.state !== 'ready')) return false;
        const actual = normalize(subject instanceof Page ? resolved.text : resolved.label);
        let offset = 0;
        for (const text of expected) {
          const found = actual.indexOf(text, offset);
          if (found === -1) return false;
          offset = found + text.length;
        }
        return true;
      }, options);
    },
    not: { toContainText: (text, options) => scopedText(text, true, options) },
    toHaveRoute: (route, options) => check(`route equals ${nonempty(route)}`,
      async timeoutMs => (await page.command('snapshot', [], { timeoutMs })).route === route, options),
    toBeVisible: async options => {
      await check('control is visible', async timeoutMs => {
        try { return !(await subject.resolve({ timeoutMs })).offscreen; } catch (error) {
          if (error.code === 'TARGET_NOT_FOUND') return false;
          throw error;
        }
      }, options);
      if (subject.query?.text !== undefined) await page.checkpoint('text-visible');
    },
    toBeEnabled: options => check('control is enabled', async timeoutMs => !(await subject.resolve({ timeoutMs })).disabled, options),
    toHaveValue: (value, options) => check('input has expected value', async timeoutMs => {
      const control = await subject.resolve({ timeoutMs });
      return control.role === 'textbox' && control.value === value;
    }, options),
    toHaveText: (text, options) => check('control has expected text',
      async timeoutMs => normalize((await subject.resolve({ timeoutMs })).label) === normalize(nonempty(text)), options),
  };
  const tracked = entries => Object.fromEntries(Object.entries(entries).map(([name, matcher]) => [
    name, typeof matcher === 'function' ? (...args) => page.track(() => {
      const pageOnly = ['toContainAnyText', 'toContainAllText', 'toHaveRoute'].includes(name);
      const locatorOnly = ['toBeVisible', 'toBeEnabled', 'toHaveValue'].includes(name);
      const textOnly = name === 'toHaveText';
      if ((pageOnly && !(subject instanceof Page)) || (locatorOnly && !(subject instanceof Locator)) ||
          (textOnly && !(subject instanceof Locator) && !(subject instanceof Region))) {
        throw failure('INVALID_ARGUMENTS', `${name} requires ${pageOnly ? 'Page' : textOnly ? 'Locator or Region' : 'Locator'}`);
      }
      return matcher(...args);
    }) : tracked(matcher),
  ]));
  return tracked(matchers);
}

for (const name of ['open', 'checkWebgl', 'snapshot', 'logs', 'network', 'inspect', 'close', 'scroll', 'run', 'waitForText',
  'waitForAnyText', 'waitForAllText', 'controls', 'checkpoint', 'screenshot', 'require', 'setCardFrame', 'assertCardLayout']) {
  const original = Page.prototype[name];
  Page.prototype[name] = function (...args) { return this.track(() => original.apply(this, args)); };
}
for (const name of ['click', 'fill', 'follow', 'tap']) {
  const original = Locator.prototype[name];
  Locator.prototype[name] = function (...args) {
    return this.page.track(async () => {
      try {
        return await original.apply(this, args);
      } catch (error) {
        if (!this.page.failedOperation && !this.page.uncertain &&
            ['TARGET_NOT_FOUND', 'AMBIGUOUS_TARGET', 'TARGET_DISABLED', 'TARGET_READONLY'].includes(error.code)) {
          this.page.attempts.push({ error, recovered: false });
        }
        throw error;
      }
    });
  };
}

export const API = {
  page: Object.entries(Object.getOwnPropertyDescriptors(Page.prototype))
    .filter(([name, descriptor]) => name !== 'constructor' && typeof descriptor.value === 'function').map(([name]) => name),
  locator: Object.entries(Object.getOwnPropertyDescriptors(Locator.prototype))
    .filter(([name, descriptor]) => name !== 'constructor' && typeof descriptor.value === 'function').map(([name]) => name),
  matchers: {
    page: ['toContainText', 'toContainTextInOrder', 'toContainAnyText', 'toContainAllText', 'toHaveRoute'],
    locator: ['toContainText', 'toContainTextInOrder', 'toBeVisible', 'toBeEnabled', 'toHaveValue', 'toHaveText'],
    region: ['toContainText', 'toContainTextInOrder', 'toHaveText'],
    not: ['toContainText'],
  },
};
