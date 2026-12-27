// Small helpers shared by the room screens.

import { tx } from '../util.js';
import { L } from '../i18n.js';

/** Helpers from app.js (header, stepper, toggle, toast…), set when a room page opens. */
export let kit = null;
export function setKit(k) { kit = k; }

/** Leave the room (with a confirmation where needed); set by ui.js. */
export let exitRoom = () => {};
export function setExitRoom(f) { exitRoom = f; }

export const T = (zh, en) => L(tx(zh, en));
export const lines = (x) => [].concat(x ?? []).filter(Boolean);

// ---------- device identity ----------
export function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* private mode */ }
  return value;
}
export function devicePid() {
  let id = store('bgmc-pid');
  if (!id) id = store('bgmc-pid', Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
  return id;
}
export const savedName = () => (store('bgmc-name') || '').trim();
export const saveName = (n) => store('bgmc-name', String(n || '').trim().slice(0, 12));

// What was ticked on the game's page goes along into the room opened from there (once).
const PAGE_KEY = 'bgmc-page-setup';
export function handPageSetup(gameId, setup) {
  try {
    if (setup) sessionStorage.setItem(PAGE_KEY, JSON.stringify({ gameId, setup }));
    else sessionStorage.removeItem(PAGE_KEY);
  } catch { /* private mode */ }
}
export function takePageSetup(gameId) {
  try {
    const s = JSON.parse(sessionStorage.getItem(PAGE_KEY) || 'null');
    sessionStorage.removeItem(PAGE_KEY);
    return s?.gameId === gameId ? s.setup : null;
  } catch { return null; }
}

export function askName(current) {
  const v = prompt(T('你的名字（最多 12 個字）', 'Your name (up to 12 characters)'), current || '');
  if (v == null) return null;
  const name = v.trim().slice(0, 12);
  if (name) saveName(name);
  return name || null;
}


export function isActionable(p) {
  if (!p || p.tone === 'done') return false;
  if (p.kind === 'info') return false;
  if (p.id === 'readyVote') return false; // optional "ready to vote" during discussion: no buzz
  if (p.kind === 'card') return !p.done;
  return true;
}

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

/** Invite text for WhatsApp and the share sheet. */
export function inviteText(meta, pin, url) {
  return T(`一起玩「${meta.name.zh}」！按這個連結加入（房間 PIN：${pin}）：\n${url}`, `Come play ${meta.name.en}! Tap the link to join (room PIN ${pin}):\n${url}`);
}

