import { samePreviewPage } from './cdp-client.mjs';
import { boundPage } from './session.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code });

export const validateCardFrame = (width, height) => {
  if (![width, height].every(value => Number.isInteger(value) && value >= 1 && value <= 4096)) {
    throw fail('INVALID_ARGUMENTS', 'Card frame width and height must be integers from 1 to 4096');
  }
  return { width, height };
};

export const cardFrameExpression = (width, height) => {
  validateCardFrame(width, height);
  return `(async () => {
    const width = ${width};
    const height = ${height};
    const frames = [...document.querySelectorAll('#opencard-preview-iframe')];
    if (frames.length !== 1 || !frames[0].parentElement) return {ok:false, reason:'Card preview iframe is missing or ambiguous'};
    if (width > innerWidth || height > innerHeight) return {ok:false, reason:'Requested card frame exceeds the outer viewport'};
    const iframe = frames[0];
    const host = iframe.parentElement;
    const originalMargin = Number.parseFloat(getComputedStyle(host).marginLeft) || 0;
    host.style.setProperty('width', width + 'px', 'important');
    host.style.setProperty('height', height + 'px', 'important');
    iframe.style.setProperty('width', width + 'px', 'important');
    iframe.style.setProperty('height', height + 'px', 'important');
    const first = host.getBoundingClientRect();
    host.style.setProperty('margin-left', (originalMargin + (innerWidth - width) / 2 - first.x) + 'px', 'important');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const box = element => { const rect = element.getBoundingClientRect(); return {x:rect.x,y:rect.y,width:rect.width,height:rect.height}; };
    const hostRect = box(host);
    const iframeRect = box(iframe);
    if ([hostRect, iframeRect].some(rect => Math.abs(rect.width-width) > 0.5 || Math.abs(rect.height-height) > 0.5)) {
      return {ok:false, reason:'Card frame dimensions did not take effect', outer:{width:innerWidth,height:innerHeight}, host:hostRect, iframe:iframeRect};
    }
    return {ok:true, outer:{width:innerWidth,height:innerHeight}, host:hostRect, iframe:iframeRect};
  })()`;
};

export async function setCardFrame(session, width, height, timeoutMs) {
  validateCardFrame(width, height);
  if (session.lastOperation?.outcome === 'unknown') throw fail('ACTION_RESULT_UNKNOWN', 'Inspect and reconcile the previous action before resizing');
  return boundPage(session, timeoutMs, async (client, sessionId, target) => {
    if (!samePreviewPage(target.url, session.previewUrl)) throw fail('INVALID_SCOPE', 'Card frame sizing requires the owned Feed preview');
    const response = await client.call('Runtime.evaluate', { expression: cardFrameExpression(width, height),
      returnByValue: true, awaitPromise: true }, sessionId);
    if (response.exceptionDetails || !response.result?.value?.ok) {
      throw fail('CARD_FRAME_UNAVAILABLE', response.result?.value?.reason || 'Could not resize the preview card frame');
    }
    return response.result.value;
  });
}
