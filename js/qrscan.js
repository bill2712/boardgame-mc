// Scan the room QR code with the phone camera, inside the app.
// Uses the browser's own QR reader (BarcodeDetector) when there is one, otherwise jsQR.

import { h, tx } from './util.js';
import { L } from './i18n.js';

const T = (zh, en) => L(tx(zh, en));

export const canScan = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

/** The room PIN in a scanned text: an invite link (…#/join/1234) or just four digits. */
export function pinFromText(text) {
  const s = String(text || '').trim();
  const m = /#\/(?:join|tv)\/(\d{4})\b/.exec(s) || /^(\d{4})$/.exec(s);
  return m ? m[1] : null;
}

let jsqrLoading = null;
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR);
  jsqrLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'js/vendor/jsQR.js';
    s.onload = () => resolve(window.jsQR);
    s.onerror = () => { jsqrLoading = null; reject(new Error('jsQR')); };
    document.head.append(s);
  });
  return jsqrLoading;
}

async function makeReader() {
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats?.();
      if (!formats || formats.includes('qr_code')) {
        const det = new window.BarcodeDetector({ formats: ['qr_code'] });
        return async (video) => (await det.detect(video))[0]?.rawValue || null;
      }
    } catch { /* fall back to jsQR */ }
  }
  const jsQR = await loadJsQR();
  const canvas = document.createElement('canvas');
  const c2d = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const w = video.videoWidth;
    const hgt = video.videoHeight;
    if (!w || !hgt) return null;
    const scale = Math.min(1, 640 / Math.max(w, hgt));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(hgt * scale);
    c2d.drawImage(video, 0, 0, canvas.width, canvas.height);
    const img = c2d.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
}

/**
 * Open the camera and look for a room QR code. onPin(pin) is called once with the room PIN.
 * Returns a function that closes the scanner.
 */
export function openScanner(onPin) {
  const video = h('video', { class: 'scan-video', playsinline: '', muted: '', autoplay: '' });
  video.muted = true;
  const msg = h('div', { class: 'scan-msg' }, T('正在打開相機…', 'Opening the camera…'));
  const dlg = h('dialog', { class: 'dialog scan-dialog' });
  let stream = null;
  let stopped = false;
  const close = () => {
    stopped = true;
    stream?.getTracks().forEach((tr) => tr.stop());
    if (dlg.open) dlg.close();
  };
  dlg.addEventListener('close', () => { close(); dlg.remove(); });
  dlg.append(h('div', { class: 'dialog-body scan-body' },
    h('div', { class: 'dialog-head' }, h('h2', {}, '📷 ', T('掃描房間 QR code', 'Scan the room QR code')),
      h('button', { class: 'icon-btn', 'aria-label': T('關閉', 'Close'), onclick: close }, '✕')),
    h('div', { class: 'scan-frame' }, video, h('div', { class: 'scan-box', 'aria-hidden': 'true' })),
    msg,
    h('button', { class: 'btn big', onclick: close }, T('取消', 'Cancel'))));
  document.body.append(dlg);
  dlg.showModal();

  (async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (stopped) { stream.getTracks().forEach((tr) => tr.stop()); return; }
      video.srcObject = stream;
      await video.play().catch(() => {});
      msg.textContent = T('把房主手機上的 QR code 放在框內', "Point the camera at the QR code on the host's phone");
      const read = await makeReader();
      let busy = false;
      let lastText = '';
      const loop = async () => {
        if (stopped) return;
        if (!busy && video.readyState >= 2) {
          busy = true;
          try {
            const text = await read(video);
            const pin = pinFromText(text);
            if (pin) { close(); onPin(pin); return; }
            if (text && text !== lastText) { lastText = text; msg.textContent = T('這不是房間的 QR code，請再試一次。', 'That is not a room QR code. Try again.'); }
          } catch { /* a frame that could not be read */ }
          busy = false;
        }
        setTimeout(loop, 180);
      };
      loop();
    } catch (e) {
      msg.textContent = e?.name === 'NotAllowedError'
        ? T('未能使用相機：請在瀏覽器設定允許使用相機，或者直接輸入 PIN。', 'Camera blocked: allow the camera in your browser settings, or type the PIN.')
        : T('這部手機打不開相機，請直接輸入 PIN。', 'Could not open the camera. Type the PIN instead.');
    }
  })();
  return close;
}
