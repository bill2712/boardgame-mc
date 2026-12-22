// "Report a problem": a short text about what happened lately, for the person to copy and send.
// It is kept on this phone and never sent anywhere by the app. While a game runs it holds nothing
// secret (no cards, no answers), because the person who opens it is usually still playing.

import { h, tx } from './util.js';
import { L } from './i18n.js';
import { VERSION } from './version.js';

const KEY = 'bgmc-log';
const KEEP = 160;  // events kept on the phone
const SHOWN = 90;  // events in a report
const T = (zh, en) => L(tx(zh, en));

let list = null;
let timer = null;

function all() {
  if (list) return list;
  try { list = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  list = list.filter((e) => e && typeof e.m === 'string');
  return list;
}

function store() {
  clearTimeout(timer);
  timer = null;
  try { localStorage.setItem(KEY, JSON.stringify(all())); } catch { /* full or private mode */ }
}

/** Remember one event. The same event many times in a row is counted instead of repeated. */
export function note(m, t = Date.now()) {
  const a = all();
  const text = String(m).replace(/\s+/g, ' ').slice(0, 400);
  const last = a.at(-1);
  if (last?.m === text) { last.x = (last.x || 1) + 1; last.t = t; } else a.push({ t, m: text });
  if (a.length > KEEP) a.splice(0, a.length - KEEP);
  timer ??= setTimeout(store, 800);
  timer?.unref?.(); // Node only: do not keep the tests running
}

/** Remember an error with the first places it came from (file names only, no web address). */
export function noteError(e, where = '') {
  const at = String(e?.stack || '').split('\n').filter((l) => /:\d+:\d+/.test(l)).slice(0, 4)
    .map((l) => l.replace(/^\s*at\s*/, '').replace(/(?:https?|file):\/\/[^\s)]*\/([^/\s)?]+)(?:\?[^\s):]*)?(:\d+:\d+)/g, '$1$2').trim());
  note(`❌ ${where ? `${where}: ` : ''}${e?.message || e}${at.length ? ` @ ${at.join(' < ')}` : ''}`);
}

export const events = () => all().slice();
export function forgetEvents() { list = []; store(); }

/** Put "Player 3" where a player's name was. Names of one letter are only replaced when they stand alone. */
export function hideNames(text, names) {
  let s = String(text ?? '');
  const order = names.map((name, i) => ({ name: String(name || ''), i })).filter((x) => x.name).sort((a, b) => b.name.length - a.name.length);
  // Two steps, so that a player called "2" does not change the number put in for someone else.
  for (const { name, i } of order) s = name.length > 1 ? s.split(name).join(`\u0001${i}\u0002`) : s === name ? `\u0001${i}\u0002` : s;
  return s.replace(/\u0001(\d+)\u0002/g, (_, i) => `P${Number(i) + 1}`);
}

const clock = (t) => { const d = new Date(t); return [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join(':'); };

/** Watch one screen's views and remember what changed between them. */
export class RoomLog {
  constructor(who) { this.who = who; this.last = null; this.setup = null; }

  see(v) {
    const p = this.last;
    this.last = v;
    if (!v?.players) { if (v?.stage && v.stage !== p?.stage) note(`${this.who} ${v.stage}`); return; }
    const names = v.players.map((x) => x.name);
    const say = (m) => note(hideNames(m, names));
    if (v.game !== p?.game) say(`🎲 ${v.game}`);
    if (v.setup) this.setup = { game: v.game, ...v.setup };
    if (v.stage !== p?.stage) {
      say(`${this.who} ${p?.stage || '–'} → ${v.stage}, ${v.players.length}P${v.resumed ? ' (resumed)' : ''}`);
      if (v.stage === 'play' && this.setup?.game === v.game) note(`setup ${setupText(this.setup)}`);
    }
    if (p?.players?.length === v.players.length) {
      v.players.forEach((x, i) => { if (x.online !== p.players[i].online) note(`P${i + 1} ${x.online ? 'online' : 'offline'}`); });
    } else if (p?.players) note(`players ${p.players.length} → ${v.players.length}`);
    if (v.stage !== 'play' && v.stage !== 'end') return;
    const title = v.pub?.phase?.title;
    if (v.stage === 'play' && title && L(title) !== (p?.pub?.phase?.title ? L(p.pub.phase.title) : '')) say(`▸ ${v.pub.round ? `R${v.pub.round} ` : ''}${L(title)}`);
    if (!!v.paused !== !!p?.paused) note(v.paused ? 'paused' : 'resumed');
    const total = v.stage === 'play' ? v.pub?.timer?.total || 0 : 0;
    const was = p?.pub?.timer;
    if (total && (total !== was?.total || Math.abs((v.pub.timer.endsAt || 0) - (was?.endsAt || 0)) > total)) note(`timer ${Math.round(total / 1000)}s`);
    // Everything is public once the game is over: who had what is what most reports are about.
    if (v.stage === 'end' && p?.stage !== 'end' && v.pub?.reveal) {
      say(`🏁 ${L(v.pub.reveal.winner)}`);
      for (const r of v.pub.reveal.rows || []) say(`   ${r.name}: ${r.from ? `${L(r.from)} → ` : ''}${L(r.main)}${r.sub ? ` (${typeof r.sub === 'string' ? r.sub : L(r.sub)})` : ''}`);
    }
  }
}

function setupText(s) {
  const pairs = (o) => Object.entries(o || {}).filter(([, v]) => v !== 0).map(([k, v]) => `${k}=${v}`).join(' ');
  return [pairs(s.roles), pairs(s.opts)].filter(Boolean).join(' | ');
}

/** The report itself. room: { view, net, host, tv, log } of the open room, or null. */
export function buildReport({ room = null, page = '', now = Date.now(), env = {} } = {}) {
  const v = room?.view;
  const out = [`${T('桌遊主持人 問題報告', 'Board Game MC problem report')} · v${VERSION}`, new Date(now).toISOString()];
  if (page) out.push(`page: ${page}`);
  if (v?.players) {
    out.push(`game: ${v.game} · ${v.stage} · ${room.host ? 'host' : room.tv ? 'TV' : 'player'} · ${room.net || ''}${v.app && v.app !== VERSION ? ` · host v${v.app}` : ''}`);
    out.push(`players ${v.players.length}: ${v.players.map((p, i) => `P${i + 1}${p.isHost ? '(host)' : ''}${p.me ? '(me)' : ''}${p.online ? '' : ' offline'}${p.old ? ' old version' : ''}`).join(', ')}`);
    out.push(`flags: ${Object.entries(v.flags || {}).map(([k, x]) => `${k}=${x}`).join(' ')} · TVs ${v.tvs || 0}`);
    if (room.log?.setup) out.push(`setup: ${setupText(room.log.setup)}`);
  }
  for (const [k, x] of Object.entries(env)) if (x) out.push(`${k}: ${x}`);
  out.push('', ...all().slice(-SHOWN).map((e) => `${clock(e.t)} ${e.m}${e.x ? ` ×${e.x}` : ''}`));
  return out.join('\n');
}

const browserInfo = () => ({
  browser: navigator.userAgent,
  screen: `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio || 1}${window.matchMedia?.('(display-mode: standalone)').matches ? ' app' : ''}`,
  language: document.documentElement.lang || navigator.language,
});

/** One tap: copy the report at once, and show it so the person can read what they are about to send. */
export function openReport({ room = null, toast = () => {} } = {}) {
  // The room PIN and invite links stay out of it.
  const text = buildReport({ room, page: location.hash.replace(/\/\d{4}$/, '') || '#/', env: browserInfo() });
  const area = h('textarea', { class: 'textarea report-text', rows: 9, readonly: true, spellcheck: 'false', 'aria-label': T('報告內容', 'Report text') });
  area.value = text;
  const state = h('div', { class: 'msg ok report-state', role: 'status' });
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* no permission: select it instead */ }
    area.focus(); area.select();
    try { return document.execCommand('copy'); } catch { return false; }
  };
  const tell = (ok) => {
    state.className = `msg ${ok ? 'ok' : 'warn'} report-state`;
    state.textContent = ok ? T('✅ 已複製，現在可以貼給開發者。', '✅ Copied. Paste it to the developer.') : T('⚠️ 未能自動複製，請長按下面的文字再複製。', '⚠️ Could not copy by itself. Press and hold the text below to copy it.');
  };
  const dlg = h('dialog', { class: 'dialog report-dialog' });
  dlg.addEventListener('close', () => dlg.remove());
  dlg.append(h('div', { class: 'dialog-body' },
    h('div', { class: 'dialog-head' }, h('h2', {}, '🐞 ', T('回報問題', 'Report a problem')), h('button', { class: 'icon-btn', 'aria-label': T('關閉', 'Close'), onclick: () => dlg.close() }, '✕')),
    state,
    h('p', { class: 'muted small' }, T('貼上之後，請加一句說明發生了什麼事。報告只留在這部手機，不會自動上傳；玩家名字已換成 P1、P2，遊戲進行中不會寫出任何人的身份。',
      'After pasting, add a line about what went wrong. The report stays on this phone and is never uploaded; names are replaced by P1, P2, and nobody\'s role is in it while a game is running.')),
    area,
    h('div', { class: 'btn-col' },
      h('button', { class: 'btn big primary', onclick: async () => { const ok = await copy(); tell(ok); if (ok) toast(T('已複製報告', 'Report copied')); } }, '📋 ', T('再複製一次', 'Copy again')),
      navigator.share ? h('button', { class: 'btn big', onclick: () => navigator.share({ text }).catch(() => {}) }, '📤 ', T('分享到其他 app', 'Share to another app')) : null)));
  document.body.append(dlg);
  dlg.showModal();
  copy().then(tell);
}

/** Remember errors nobody caught, and when the page goes away or comes back. Called once at start-up. */
export function watchProblems() {
  window.addEventListener('error', (e) => { if (e.error || e.message) noteError(e.error || e.message, 'error'); });
  window.addEventListener('unhandledrejection', (e) => noteError(e.reason, 'promise'));
  window.addEventListener('pagehide', store);
  document.addEventListener('visibilitychange', () => { note(document.visibilityState === 'hidden' ? '🌙 screen off / app in background' : '☀️ back on screen'); if (document.visibilityState === 'hidden') store(); });
  note(`— v${VERSION} ${location.hash.replace(/\/\d{4}$/, '') || '#/'}`);
}
