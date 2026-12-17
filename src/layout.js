// Optional browser adapter. Import this file alone, never the Node/SQLite host.
export const giftLayouts = Object.freeze(['adaptive', 'immersive', 'reading']);
const channel = 'surprise-box:layout:1';

// The root is marked by the author. Its natural height stays independent of
// the iframe viewport, including when the document background fills the screen.
const frameStyles = `
  html, body, body * { scrollbar-width: none !important; }
  ::-webkit-scrollbar { display: none !important; }
  body { margin: 0; }
  [data-surprise-layout="adaptive"] { margin-block: 0; box-sizing: border-box; }
  [data-surprise-layout="reading"] {
    box-sizing: border-box; max-inline-size: min(100%, 68ch); margin-inline: auto;
    padding: clamp(16px, 5vw, 32px); overflow-wrap: anywhere; line-height: 1.8;
  }
  [data-surprise-layout="reading"] :where(img,video,svg) { max-inline-size: 100%; height: auto; }
`;

const frameScript = `
  addEventListener('DOMContentLoaded', () => {
    let root, previous, pending = false;
    const resize = new ResizeObserver(schedule);
    function schedule() {
      if (pending) return;
      pending = true;
      requestAnimationFrame(report);
    }
    function report() {
      pending = false;
      const next = document.querySelector('[data-surprise-layout]');
      if (root !== next) {
        resize.disconnect();
        root = next;
        if (root) resize.observe(root);
      }
      const mode = root?.dataset.surpriseLayout;
      const valid = ${JSON.stringify(giftLayouts)}.includes(mode);
      if (valid) document.documentElement.dataset.boxMode = mode;
      else delete document.documentElement.dataset.boxMode;
      const height = mode === 'adaptive' ? Math.ceil(Math.max(root.offsetHeight, root.scrollHeight)) : 0;
      const key = (valid ? mode : 'immersive') + ':' + height;
      if (previous === key) return;
      previous = key;
      parent.postMessage({type:'${channel}',mode:valid ? mode : 'immersive',height}, '*');
    }
    new MutationObserver(records => {
      if (!root?.isConnected || records.some(r => r.type === 'attributes' || r.target === root)) schedule();
    }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-surprise-layout']});
    report();
  }, {once:true});
`;

// Use only as srcdoc of an iframe sandboxed with allow-scripts and no same-origin permission.
export function giftDocument(html, {notifyReady=false}={}) {
  const optIn = html.includes('data-surprise-layout');
  const ready=notifyReady ? `addEventListener('DOMContentLoaded',()=>parent.postMessage({type:'${channel}',ready:true},'*'),{once:true});` : '';
  const bridge=ready+(optIn?frameScript:'');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'"><style>${frameStyles}</style>${bridge ? '<script>'+bridge+'</script>' : ''}</head><body>${html}</body></html>`;
}

export function observeGiftLayout(frame, update, onReady) {
  const win = frame.ownerDocument.defaultView;
  let pending = 0, last, pinned;
  function receive(event) {
    if (!frame.contentWindow || event.source !== frame.contentWindow || event.origin !== 'null') return;
    const msg = event.data;
    if (msg?.type !== channel) return;
    // Opaque origins all serialize to "null". Always require the exact window.
    if(win.Origin?.from){
      try {
        const origin=win.Origin.from(event);
        if(!origin.opaque || (pinned && !pinned.isSameOrigin(origin)))return;
        pinned=origin;
      } catch {return}
    }
    if(msg.ready===true){onReady?.();return}
    if(!giftLayouts.includes(msg.mode)) return;
    if (!Number.isFinite(msg.height) || msg.height < 0) return;
    last = {mode:msg.mode, height:msg.mode === 'adaptive' && msg.height > 0
      ? Math.min(4096, Math.ceil(msg.height)) : null};
    if (!pending) pending = win.requestAnimationFrame(() => {pending = 0; update(last);});
  }
  win.addEventListener('message',receive);
  return () => {
    win.removeEventListener('message',receive);
    if (pending) win.cancelAnimationFrame(pending);
  };
}
