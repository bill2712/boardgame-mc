// "Add to Home Screen" prompt: the app then opens full screen, without the browser bars.
// Android/Chrome: our own button triggers the browser's install dialog.
// iPhone/iPad Safari: there is no dialog, so we show the two taps it takes.

import { h, tx } from './util.js';
import { L } from './i18n.js';

const T = (zh, en) => L(tx(zh, en));
const KEY = 'bgmc-install-dismissed';
const QUIET_DAYS = 10;

let deferred = null;
const listeners = new Set();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // we show our own button instead of the browser's mini bar
    deferred = e;
    listeners.forEach((fn) => fn());
  });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((fn) => fn()); });
}

export const isStandalone = () => typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: fullscreen)').matches || navigator.standalone === true);

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
// Only Safari can add to the home screen on older iPhones; other iOS browsers show the same steps in their share menu.
const isPhoneLike = () => window.matchMedia?.('(pointer: coarse)').matches;

function dismissed() {
  try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < QUIET_DAYS * 864e5; } catch { return false; }
}
function dismiss() {
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
}

/** A banner that offers to install the app, or null when there is nothing to offer. Updates itself. */
export function installBanner() {
  const slot = h('div', { class: 'install-slot' });
  const paint = () => {
    if (!slot.isConnected && slot.dataset.painted) { listeners.delete(paint); return; }
    slot.dataset.painted = '1';
    if (isStandalone() || dismissed() || (!deferred && !(isIOS() && isPhoneLike()))) { slot.replaceChildren(); return; }
    const close = h('button', { class: 'icon-btn small', 'aria-label': T('不用了', 'No thanks'), onclick: () => { dismiss(); slot.replaceChildren(); } }, '✕');
    const body = deferred
      ? [h('div', { class: 'ib-text' }, h('b', {}, T('安裝成手機 App', 'Install as an app')), h('div', { class: 'small' }, T('放在主畫面，一按就開，全螢幕玩，沒有網絡也能用。', 'One tap from your home screen, full screen, works offline.'))),
        h('button', { class: 'btn primary', onclick: async () => {
          const e = deferred;
          deferred = null;
          try { await e.prompt(); await e.userChoice; } catch { /* closed */ }
          paint();
        } }, '📲 ', T('安裝', 'Install'))]
      : [h('div', { class: 'ib-text' }, h('b', {}, T('加入主畫面，全螢幕玩', 'Add to Home Screen for full screen')),
        h('ol', { class: 'small ib-steps' },
          h('li', {}, T('按瀏覽器的「分享」按鈕', 'Tap the browser\'s Share button'), ' ', h('span', { class: 'ios-share', 'aria-hidden': 'true' }, '⬆︎')),
          h('li', {}, T('選「加入主畫面」', 'Choose "Add to Home Screen"'), ' ➕')))];
    slot.replaceChildren(h('div', { class: 'install-banner' }, h('span', { class: 'ib-icon', 'aria-hidden': 'true' }, '📱'), ...body, close));
  };
  listeners.add(paint);
  paint();
  return slot;
}
