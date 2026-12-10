// Screens for rooms: the room home page, the host lobby, the player lobby and the shared play screen.
// The same play screen renders the host's own view (locally) and every phone's view (from the network).

import { h, tx } from '../util.js';
import { L, N } from '../i18n.js';
import { settings, saveSettings, recordPlay } from '../settings.js';
import { speak, cancel as cancelSpeech, unlockWith, resetVoiceMemory, voiceParams } from '../speech.js';
import { claimMusic, stopMusic } from '../music.js';
import { canScan, openScanner } from '../qrscan.js';
import { installBanner } from '../install.js';
import { botAnswer, botTurns } from './bots.js';
import { unlockAudio, sfx } from '../sound.js';
import { renderRoleCard } from '../runner.js';
import { confetti, sky } from '../fx.js';
import { gameById } from '../games/index.js';
import { ClientNet, validPin } from './net.js';
import { RoomHost, loadSavedRoom, forgetSavedRoom } from './host.js';
import { checkPick, actionable } from './runtime.js';
import { ROOM_GAMES } from './games/index.js';
import { renderBoard, renderExtraPanel, CanvasView } from './widgets.js';
import { gapScale, speedButton } from '../speed.js';
import { keepAwake } from '../awake.js';
import { shareCard } from '../shareimg.js';

export { ROOM_GAMES };
const T = (zh, en) => L(tx(zh, en));
const lines = (x) => [].concat(x ?? []).filter(Boolean);

let cur = null;  // the open room: { key, host?, client?, screen }
let kit = null;  // helpers from app.js: header, stepper, toggle, toast, unitLabel

// ---------- device identity ----------
function store(key, value) {
  try {
    if (value === undefined) return localStorage.getItem(key);
    localStorage.setItem(key, value);
  } catch { /* private mode */ }
  return value;
}
function devicePid() {
  let id = store('bgmc-pid');
  if (!id) id = store('bgmc-pid', Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
  return id;
}
const savedName = () => (store('bgmc-name') || '').trim();
const saveName = (n) => store('bgmc-name', String(n || '').trim().slice(0, 12));

function askName(current) {
  const v = prompt(T('你的名字（最多 12 個字）', 'Your name (up to 12 characters)'), current || '');
  if (v == null) return null;
  const name = v.trim().slice(0, 12);
  if (name) saveName(name);
  return name || null;
}


const onBeforeUnload = (e) => {
  if (cur?.host && !cur.demo && cur.host.players.length > 1) { e.preventDefault(); e.returnValue = ''; }
};

// ---------- entry points (called from app.js routing) ----------
export function mountRoom(app, k, page, arg) {
  kit = k;
  const key = `${page}/${arg || ''}`;
  if (cur && cur.key === key) { keepAwake(); cur.screen?.redraw(); return; }
  leaveRoom();
  if (page === 'host') return startHosting(app, arg, key);
  if (page === 'join') return startJoining(app, arg, key);
  if (page === 'tv') return startTv(app, arg, key);
  if (page === 'demo') return startDemo(app, arg, key);
  return renderRoomHome(app);
}

export function leaveRoom() {
  if (!cur) return;
  cur.host?.close();
  cur.client?.close();
  cur.screen?.destroy();
  cur = null;
  cancelSpeech();
  stopMusic();
  keepAwake(false);
  window.removeEventListener('beforeunload', onBeforeUnload);
  document.body.classList.remove('night', 'day', 'playing', 'in-room');
}

/** Leave with a confirmation when that would end a room in progress. */
function exitRoom() {
  if (cur?.demo) { location.hash = `#/game/${cur.host.engine.id}`; return; }
  if (cur?.tv) { location.hash = '#/room'; return; }
  if (cur?.host && cur.host.players.length > 1 && !confirm(T('離開會解散房間，所有玩家都會斷線。確定離開？', 'Leaving closes the room for everyone. Leave?'))) return;
  if (cur?.client && cur.client.lastView?.stage === 'play' && !confirm(T('遊戲進行中，確定離開？', 'A game is in progress. Leave?'))) return;
  if (cur?.host) forgetSavedRoom();
  cur?.client?.send({ t: 'leave' });
  location.hash = '#/room';
}

// ---------- room home ----------
function renderRoomHome(app) {
  const pinIn = h('input', { class: 'pin-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 4, placeholder: '0000', autocomplete: 'off', 'aria-label': 'PIN' });
  const nameIn = h('input', { class: 'text-input', type: 'text', maxlength: 12, value: savedName(), placeholder: T('例如：阿明', 'e.g. Sam'), autocomplete: 'nickname' });
  const join = () => {
    const pin = pinIn.value.replace(/\D/g, '');
    const name = nameIn.value.trim();
    if (!validPin(pin)) { kit.toast(T('請輸入 4 位數字的房間 PIN', 'Enter the 4-digit room PIN')); pinIn.focus(); return; }
    if (!name) { kit.toast(T('請輸入你的名字', 'Enter your name')); nameIn.focus(); return; }
    saveName(name);
    unlockAudio();
    location.hash = `#/join/${pin}`;
  };
  pinIn.addEventListener('input', () => { pinIn.value = pinIn.value.replace(/\D/g, '').slice(0, 4); });
  pinIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

  app.replaceChildren(
    kit.header({ back: true }),
    h('main', { class: 'wrap room-home' },
      h('section', { class: 'room-hero' },
        h('div', { class: 'room-hero-emoji', 'aria-hidden': 'true' }, '📱📱📱'),
        h('h1', {}, T('每人一部手機一起玩', "Play on everyone's phones")),
        h('p', { class: 'muted' }, T('一部手機開房做主持（負責讀出旁白），其他人輸入 PIN 或者掃 QR code 加入。身份只會在自己的手機出現，夜晚行動和投票都在手機完成，計時全部同步。',
          'One phone opens a room and narrates; everyone else joins with the PIN or QR code. Your role only shows on your own phone, night actions and votes happen on the phones, and every timer is in sync.'))),
      installBanner(),
      kit.bigTextToggle(),
      h('section', { class: 'card-sec room-card' },
        h('h3', {}, '🔑 ', T('加入房間', 'Join a room')),
        h('label', { class: 'field' }, h('span', {}, T('你的名字', 'Your name')), nameIn),
        h('label', { class: 'field' }, h('span', {}, T('房間 PIN', 'Room PIN')), pinIn),
        h('button', { class: 'btn big primary', onclick: join }, T('加入', 'Join')),
        canScan() ? h('button', { class: 'btn big scan-btn', onclick: () => openScanner((pin) => { pinIn.value = pin; join(); }) }, '📷 ', T('用相機掃描 QR code 加入', 'Scan the QR code to join')) : null),
      h('section', { class: 'card-sec room-card' },
        h('h3', {}, '🏠 ', T('開新房間', 'Create a room')),
        h('p', { class: 'muted small' }, T('你的手機會做主持和讀出旁白，你也可以一起玩。', 'Your phone hosts and narrates; you can play too.')),
        h('div', { class: 'room-games' }, Object.keys(ROOM_GAMES).map((id) => {
          const g = gameById(id);
          return h('a', { class: 'room-game', href: `#/host/${id}`, style: { '--c1': g.colors[0], '--c2': g.colors[1] } },
            h('span', { class: 'rg-emoji' }, g.emoji), h('span', {}, h('b', {}, L(g.name)), h('small', {}, `👥 ${ROOM_GAMES[id].min}–${ROOM_GAMES[id].max}`, ROOM_GAMES[id].endless ? ` · ♾️ ${T('無限回合', 'Endless')}` : '')));
        }))),
      h('section', { class: 'card-sec room-card' },
        h('h3', {}, '📺 ', T('大電視模式', 'TV mode')),
        h('p', { class: 'muted small' }, T('把電視、平板或電腦變成大螢幕：分數、計時、投票結果和旁白都在大螢幕顯示，各人手機只顯示自己的身份和按鈕。先用手機開房，再在大螢幕輸入同一個 PIN。',
          'Turn a TV, tablet or laptop into the big screen: scores, timers, vote results and narration show there, while each phone only shows its own role and buttons. Open a room on a phone, then enter the same PIN here.')),
        tvPinForm()),
      h('section', { class: 'card-sec room-card' },
        h('h3', {}, '🎓 ', T('新手示範', 'Tutorials')),
        h('p', { class: 'muted small' }, T('還不懂怎樣玩？和電腦玩家玩一局示範，每一步都有提示，一部手機就可以。', 'Not sure how a game works? Play a round with computer players, with a hint at every step. One phone is enough.')),
        h('div', { class: 'room-games demo-games' }, Object.keys(ROOM_GAMES).map((id) => {
          const g = gameById(id);
          return h('a', { class: 'room-game small', href: `#/demo/${id}`, style: { '--c1': g.colors[0], '--c2': g.colors[1] } }, h('span', { class: 'rg-emoji' }, g.emoji), h('span', {}, h('b', {}, L(g.name))));
        }))),
      h('section', { class: 'card-sec room-card' },
        h('h3', {}, '💡 ', T('小貼士', 'Tips')),
        h('ul', { class: 'room-tips' },
          h('li', {}, T('所有手機最好連同一個 Wi-Fi，連線會最穩定。', 'Phones on the same Wi-Fi connect most reliably.')),
          h('li', {}, T('玩的時候不要關掉這個頁面。鎖屏或者切換 app 後回來，會自動重新連線。', 'Keep this page open. After locking the screen or switching apps, it reconnects by itself.')),
          h('li', {}, T('主持手機請調高音量。手機會保持螢幕開啟。', 'Turn up the volume on the host phone. Screens stay on during the game.')))),
    ),
  );
}

// ---------- hosting ----------
function startHosting(app, gameId, key) {
  const engine = ROOM_GAMES[gameId];
  if (!engine) { location.hash = '#/room'; return; }
  const speed = Number(new URLSearchParams(location.search).get('speed')) || 1; // tests only
  const meta = gameById(gameId);
  const screen = new RoomScreen(app, { isHost: true, meta });
  const host = new RoomHost({
    engine,
    hostPid: devicePid(),
    hostName: savedName() || T('房主', 'Host'),
    speech: hostSpeech(),
    onView: (v) => screen.show(v),
    onStatus: (st, d) => screen.netStatus(st, d),
    onRecord: (result) => recordPlay(gameId, result),
    scale: 1 / speed,
    words: startingWords(),
  });
  screen.host = host;
  screen.send = (a, data) => host.act(host.hostPid, a, data);
  cur = { key, host, screen };
  window.addEventListener('beforeunload', onBeforeUnload);
  keepAwake();
  host.open(loadSavedRoom(gameId)).catch((e) => screen.fatal(e));
}

// ---------- joining ----------
function startJoining(app, pin, key) {
  if (!validPin(pin)) { location.hash = '#/room'; return; }
  const meta = null;
  if (!savedName()) {
    // First visit from a QR code: ask for a name, then join.
    const nameIn = h('input', { class: 'text-input', type: 'text', maxlength: 12, placeholder: T('例如：阿明', 'e.g. Sam'), autocomplete: 'nickname' });
    const go = () => { const n = nameIn.value.trim(); if (!n) { kit.toast(T('請先輸入你的名字', 'Type your name first')); nameIn.focus(); return; } unlockAudio(); saveName(n); startJoining(app, pin, key); };
    nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    app.replaceChildren(kit.header({ back: true }), h('main', { class: 'wrap room-home join-page' },
      h('section', { class: 'room-hero' }, h('div', { class: 'room-hero-emoji' }, '👋'),
        h('h1', {}, T('朋友邀請你一起玩！', 'Your friends invited you to play!')),
        h('p', { class: 'muted' }, T(`房間 PIN：${pin}`, `Room PIN: ${pin}`))),
      h('section', { class: 'card-sec room-card' },
        h('label', { class: 'field big-field' }, h('span', {}, h('i', { class: 'step-no' }, '1'), T('輸入你的名字（大家會看到）', 'Type your name (everyone will see it)')), nameIn),
        h('div', { class: 'field big-field' }, h('span', {}, h('i', { class: 'step-no' }, '2'), T('按下面的按鈕', 'Tap the button below'))),
        h('button', { class: 'btn big primary join-go', onclick: go }, '✅ ', T('加入房間', 'Join the room'))),
      kit.bigTextToggle()));
    setTimeout(() => nameIn.focus(), 50);
    return;
  }
  const screen = new RoomScreen(app, { isHost: false, meta, pin });
  const client = new ClientNet(pin, devicePid(), {
    onMessage: (m) => {
      if (m.t !== 'view') return;
      if (client.bestRtt === Infinity && typeof m.now === 'number') client.offset = m.now - Date.now();
      client.lastView = m.v;
      screen.show(m.v);
    },
    onState: (st) => screen.netStatus(st),
  });
  screen.client = client;
  screen.send = (a, data) => client.send({ t: 'act', a, data });
  cur = { key, client, screen };
  keepAwake();
  client.start({ name: savedName(), v: 1 });
}

/** Narration on this phone; voice() lets the big screen read it the same way. */
function hostSpeech() {
  return { speak: (text) => speak(text), cancel: cancelSpeech, narrate: N, gap: gapScale, voice: () => ({ ...voiceParams(), music: !!settings.music }) };
}

/** The room word pack starts from the words this host used last time (or their one-phone custom lists). */
function startingWords() {
  if (Array.isArray(settings.roomWords)) return settings.roomWords;
  return [settings.customWords, settings.customPairs].join('\n').split('\n');
}

// ---------- TV mode: a big shared screen that shows the public view and can narrate ----------
function tvPinForm(pin = '') {
  const input = h('input', { class: 'pin-input', type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: 4, placeholder: '0000', autocomplete: 'off', 'aria-label': 'PIN', value: pin });
  const go = () => {
    const v = input.value.replace(/\D/g, '');
    if (!validPin(v)) { kit.toast(T('請輸入 4 位數字的房間 PIN', 'Enter the 4-digit room PIN')); input.focus(); return; }
    unlockAudio();
    location.hash = `#/tv/${v}`;
  };
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 4); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  return h('div', { class: 'qj-row tv-form' }, input, h('button', { class: 'btn primary', onclick: go }, '📺 ', T('打開大螢幕', 'Open the big screen')));
}

function startTv(app, pin, key) {
  if (!validPin(pin)) {
    app.replaceChildren(kit.header({ back: true }), h('main', { class: 'wrap room-home' },
      h('section', { class: 'room-hero' }, h('div', { class: 'room-hero-emoji' }, '📺'),
        h('h1', {}, T('大電視模式', 'TV mode')),
        h('p', { class: 'muted' }, T('輸入主持手機上的房間 PIN。', "Enter the room PIN shown on the host's phone."))),
      h('section', { class: 'card-sec room-card' }, tvPinForm())));
    return;
  }
  const screen = new RoomScreen(app, { isHost: false, isTv: true, pin });
  const client = new ClientNet(pin, `tv-${devicePid()}`, {
    onMessage: (m) => {
      if (m.t === 'view') {
        if (client.bestRtt === Infinity && typeof m.now === 'number') client.offset = m.now - Date.now();
        client.lastView = m.v;
        screen.show(m.v);
      } else if (m.t === 'say') {
        speak(String(m.text || ''), { voiceLang: m.voiceLang, rate: m.rate, pitch: m.pitch }).then(() => client.send({ t: 'said', id: m.id }));
      } else if (m.t === 'hush') cancelSpeech();
    },
    onState: (st) => screen.netStatus(st),
  });
  screen.client = client;
  cur = { key, client, screen, tv: true };
  keepAwake();
  client.start({ tv: true, v: 1 });
}

// ---------- tutorial: you and a few computer players, on this phone only ----------
const BOT_NAMES = [tx('阿星', 'Alex'), tx('小晴', 'Sam'), tx('阿樂', 'Jo'), tx('Kiki', 'Kiki'), tx('小雲', 'Robin'), tx('阿謙', 'Max'), tx('小麥', 'Charlie')];

/** Stands in for the network: every "phone" is a computer player in this page. */
class DemoNet {
  constructor(onMessage, pace) { this.onMessage = onMessage; this.pace = pace; this.bots = new Map(); }
  async open() {}
  isOnline() { return true; }
  send(pid, msg) { if (msg.t === 'view') this.bots.get(pid)?.see(msg.v); return true; }
  drop() {}
  close() { for (const b of this.bots.values()) b.stop(); }
}

class Bot {
  constructor(pid, net) { this.pid = pid; this.net = net; this.key = null; this.timer = null; }
  stop() { clearTimeout(this.timer); this.key = null; }
  see(v) {
    const p = v.stage === 'play' ? v.priv?.panel : null;
    const key = actionable(p) ? JSON.stringify([p.id, p.kind, p.title, p.text, p.round, p.last]) : null;
    if (key === this.key) return;
    this.stop();
    this.key = key;
    if (!key) return;
    this.timer = setTimeout(() => this.answer(p, key, 0), (1200 + Math.random() * 2600) * this.net.pace);
  }
  answer(p, key, i) {
    if (this.key !== key) return;
    const data = botAnswer(p, i);
    if (data) this.net.onMessage(this.pid, { t: 'act', a: p.id, data });
    if (i + 1 < botTurns(p)) { this.timer = setTimeout(() => this.answer(p, key, i + 1), 350 * this.net.pace); return; }
    // Still the same question a while later (the answer did not fit): try another one.
    this.timer = setTimeout(() => this.answer(p, key, 0), 5000 * this.net.pace);
  }
}

function startDemo(app, gameId, key) {
  const engine = ROOM_GAMES[gameId];
  if (!engine) { location.hash = '#/room'; return; }
  const speed = Number(new URLSearchParams(location.search).get('speed')) || 1; // tests only
  const meta = gameById(gameId);
  const n = Math.min(engine.max, Math.max(engine.min, engine.roles.length ? 5 : 4));
  const screen = new RoomScreen(app, { isHost: true, meta, demo: true });
  let net = null;
  const host = new RoomHost({
    engine,
    hostPid: 'me',
    hostName: savedName() || T('你', 'You'),
    speech: hostSpeech(),
    onView: (v) => screen.show(v),
    onStatus: () => {},
    scale: 0.35 / speed, // shorter timers: it is only a demo
    persist: false,
    makeNet: (pin, events) => (net = new DemoNet(events.onMessage, 1 / speed)),
  });
  host.rotate = false;
  screen.host = host;
  screen.send = (a, data) => host.act(host.hostPid, a, data);
  cur = { key, host, screen, demo: true };
  keepAwake();
  host.open(null).then(() => {
    for (let i = 1; i < n; i++) {
      const pid = `bot${i}`;
      net.bots.set(pid, new Bot(pid, net));
      host.onMessage(pid, { t: 'hello', name: L(BOT_NAMES[(i - 1) % BOT_NAMES.length]) });
    }
  }).catch((e) => screen.fatal(e));
}

/** A panel that still waits for this player to do something. */
function isActionable(p) {
  if (!p || p.tone === 'done') return false;
  if (p.kind === 'info') return false;
  if (p.id === 'readyVote') return false; // optional "ready to vote" during discussion: no buzz
  if (p.kind === 'card') return !p.done;
  return true;
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

/** Invite text for WhatsApp and the share sheet. */
function inviteText(meta, pin, url) {
  return T(`一起玩「${meta.name.zh}」！按這個連結加入（房間 PIN：${pin}）：\n${url}`, `Come play ${meta.name.en}! Tap the link to join (room PIN ${pin}):\n${url}`);
}

// ---------- the room screen (host and players) ----------
class RoomScreen {
  constructor(app, { isHost, meta, pin, isTv = false, demo = false }) {
    this.app = app;
    this.isHost = isHost;
    this.isTv = isTv;
    this.demo = demo;
    this.meta = meta;
    this.pin = pin || null;
    this.view = null;
    this.net = isHost ? 'opening' : 'connecting';
    this.netDetail = null;
    this.sections = new Map();
    this.timer = null;
    this.timerEl = null;
    this.lastPhaseNight = null;
    this.stage = null;
    this.canvas = new CanvasView();
    this.tick = setInterval(() => this.paintTimer(), 200);
    this.paintShell();
  }

  destroy() {
    clearInterval(this.tick);
    this.dialog?.close?.();
    document.body.classList.remove('tv-mode');
  }

  hostNow() { return this.isHost ? Date.now() : (this.client ? this.client.hostNow() : Date.now()); }

  // ----- shell -----
  paintShell() {
    const g = this.meta || (this.view && gameById(this.view.game));
    this.statusEl = h('div', { class: 'room-status' });
    this.body = h('div', { class: 'room-body' });
    this.cardBtn = h('button', { class: 'icon-btn small hidden', 'aria-label': T('我的身份', 'My role'), title: T('我的身份', 'My role'), onclick: () => this.openMyCard() }, '🪪');
    this.app.replaceChildren(
      sky(h),
      h('div', { class: 'play room-play', style: g ? { '--c1': g.colors[0], '--c2': g.colors[1] } : null },
        h('header', { class: 'play-top' },
          h('button', { class: 'icon-btn', 'aria-label': T('離開', 'Leave'), onclick: exitRoom }, '✕'),
          h('div', { class: 'play-title' },
            h('div', { class: 'play-game' }, g ? `${g.emoji} ${L(g.name)}` : T('房間', 'Room')),
            this.phaseEl = h('div', { class: 'phase' }, this.pin ? `PIN ${this.pin}` : '')),
          h('div', { class: 'play-right' }, this.isHost ? speedButton(T('旁白速度', 'Narration speed')) : null,
            this.isTv ? h('button', { class: 'icon-btn small', 'aria-label': T('全螢幕', 'Full screen'), title: T('全螢幕', 'Full screen'), onclick: () => toggleFullscreen() }, '⛶') : null,
            this.cardBtn, this.pinBadge = h('span', { class: 'pin-badge' }, this.pin || ''))),
        this.isTv && !this.soundOn ? this.soundBar = h('button', { class: 'tv-sound', onclick: () => this.enableSound() }, '🔊 ', T('按一下開啟大螢幕的聲音（旁白和音樂）', 'Tap once to turn on sound on the big screen (narration and music)')) : null,
        this.statusEl,
        this.body));
    document.body.classList.add('playing', 'in-room');
    document.body.classList.toggle('tv-mode', this.isTv);
    document.body.classList.toggle('day', !document.body.classList.contains('night'));
    this.paintStatus();
    if (!this.view) this.body.replaceChildren(h('div', { class: 'room-wait' }, h('div', { class: 'spinner' }), h('p', {}, this.isHost ? T('正在開房…', 'Opening the room…') : T('正在連線到房間…', 'Connecting to the room…'))));
  }

  /** TV: browsers only play sound after a tap on the page. */
  enableSound() {
    this.soundOn = true;
    unlockAudio();
    unlockWith(N(tx('大螢幕已連線。', 'The big screen is connected.')));
    this.soundBar?.remove();
    if (this.view) this.syncMusic(this.view);
  }

  /** Music plays on the device that reads the narration. */
  syncMusic(v) {
    const play = v.stage === 'play';
    if (this.isTv) {
      if (play && v.music?.music && this.soundOn) claimMusic(v.music.mood, true);
      else stopMusic();
    } else if (this.isHost) {
      if (play && !(v.flags?.tvVoice && v.tvs)) claimMusic();
      else stopMusic();
    }
  }

  redraw() { this.sections.clear(); this.stage = null; this.paintShell(); if (this.view) this.show(this.view); }

  netStatus(st, detail) {
    this.net = st;
    this.netDetail = detail;
    this.paintStatus();
  }

  paintStatus() {
    const s = this.net;
    let msg = null;
    if (this.isHost) {
      if (s === 'restoring') msg = T(`正在恢復房間 ${this.netDetail}（可能需要一分鐘）…`, `Restoring room ${this.netDetail} (can take a minute)…`);
      else if (s === 'broker-lost') msg = T('連線伺服器中斷，已加入的玩家不受影響；正在重新連線…', 'Lost the connection server. Joined players are fine; reconnecting…');
      else if (s === 'error') msg = T(`連線出錯（${this.netDetail}）。請檢查網絡後重新整理頁面。`, `Connection error (${this.netDetail}). Check the network and reload.`);
    } else if (s === 'connecting') msg = T('正在連線…', 'Connecting…');
    else if (s === 'noroom') msg = T('找不到這個房間，請檢查 PIN，或者等房主開房。正在重試…', 'Room not found. Check the PIN or wait for the host. Retrying…');
    else if (s === 'offline') msg = T('連線中斷，正在重新連線…', 'Connection lost. Reconnecting…');
    else if (s === 'failed') msg = T('這個瀏覽器不支援連線，請改用 Chrome 或 Safari。', 'This browser cannot connect. Try Chrome or Safari.');
    this.statusEl.replaceChildren(...(msg ? [h('div', { class: `room-banner ${s === 'online' ? '' : 'warn'}` }, s === 'connecting' || s === 'restoring' ? h('span', { class: 'spinner small' }) : '📡', ' ', msg)] : []));
  }

  fatal(e) {
    this.body.replaceChildren(h('div', { class: 'panel' },
      h('div', { class: 'panel-title' }, '😵 ', T('開房失敗', 'Could not open the room')),
      h('div', { class: 'panel-text' }, T('請檢查網絡連線，然後再試一次。', 'Check your internet connection and try again.'), ` (${e?.message || e})`),
      h('button', { class: 'btn big primary', onclick: () => location.reload() }, T('再試一次', 'Try again'))));
  }

  // ----- views -----
  show(v) {
    this.view = v;
    this.syncMusic(v);
    if (this.isHost && !this.demo && v.words?.list && JSON.stringify(v.words.list) !== JSON.stringify(settings.roomWords)) { settings.roomWords = v.words.list; saveSettings(); }
    if (this.isHost && v.stage === 'play' && v.rotated && !this.rotNoted) { this.rotNoted = true; kit.toast(T('🔄 已輪換身份：上一局的特別角色這局會給其他人', '🔄 Roles rotated: last game\'s special roles go to others')); }
    if (v.stage === 'lobby') this.rotNoted = false;
    if (v.pin && !this.pin) { this.pin = v.pin; }
    if (v.pin && !this.demo) this.pinBadge.textContent = `PIN ${v.pin}`;
    if (!this.meta && v.game) { this.meta = gameById(v.game); this.redraw(); return; }
    const stage = v.stage === 'end' ? 'play' : v.stage;
    if (stage !== this.stage) { this.stage = stage; this.sections.clear(); this.body.replaceChildren(); }
    if (stage === 'lobby' && this.isTv) this.showTvLobby(v);
    else if (stage === 'lobby' && this.demo) this.showDemoIntro(v);
    else if (stage === 'lobby') this.showLobby(v);
    else if (stage === 'play') this.showPlay(v);
    else this.showGone(v);
  }

  showGone(v) {
    document.body.classList.remove('night');
    this.cardBtn.classList.add('hidden');
    const text = v.stage === 'removed' ? T('房主把你移出了房間。', 'The host removed you from the room.') : T('房主已經關閉房間。', 'The host closed the room.');
    this.client?.close();
    this.body.replaceChildren(h('div', { class: 'panel' },
      h('div', { class: 'panel-title' }, '👋 ', text),
      h('a', { class: 'btn big primary', href: '#/room' }, T('返回', 'Back'))));
  }

  // ----- lobby -----
  showLobby(v) {
    document.body.classList.remove('night');
    document.body.classList.add('day');
    this.phaseEl.textContent = T('等待玩家加入', 'Waiting for players');
    this.cardBtn.classList.add('hidden');
    const engine = ROOM_GAMES[v.game];
    const host = this.host;
    const n = v.players.filter((p) => !p.out).length;
    const res = v.check;

    const players = h('section', { class: 'card-sec' },
      h('h3', {}, T(`玩家（${n} 人）`, `Players (${n})`)),
      h('div', { class: 'player-list' }, v.players.map((p, i) => h('div', { class: `pl ${p.online ? '' : 'off'} ${p.out ? 'out' : ''}` },
        h('span', { class: 'pl-dot', title: p.online ? T('在線', 'Online') : T('離線', 'Offline') }),
        h('span', { class: 'pl-name' }, p.name),
        p.isHost ? h('span', { class: 'pl-tag' }, p.out ? T('主持', 'Narrator') : T('房主', 'Host')) : null,
        p.me ? h('span', { class: 'pl-tag me' }, T('你', 'You')) : null,
        p.me ? h('button', { class: 'link-btn small', onclick: () => this.rename() }, '✏️') : null,
        host && !p.isHost ? h('button', { class: 'link-btn small', 'aria-label': T('移除', 'Remove'), onclick: () => { if (confirm(T(`把 ${p.name} 移出房間？`, `Remove ${p.name}?`))) host.removePlayer(host.players[i].pid); } }, '✕') : null))),
      host ? h('div', { class: 'row' },
        h('div', { class: 'row-label' }, h('b', {}, T('我也一起玩', 'I play too')), h('div', { class: 'row-desc' }, T('關掉的話，這部手機只做主持（例如放在桌子中間的平板）。', 'Turn off to use this device only as the narrator (e.g. a tablet in the middle).'))),
        kit.toggle(v.hostPlays, (x) => host.setHostPlays(x))) : null);

    const pinCard = h('section', { class: 'card-sec pin-card' },
      h('div', { class: 'muted small' }, T('房間 PIN', 'Room PIN')),
      h('div', { class: 'pin-big' }, v.pin || '····'),
      host ? [
        this.qr ??= h('div', { class: 'qr' }),
        h('div', { class: 'muted small' }, T('朋友用手機相機掃描這個 QR code，或者打開網站輸入 PIN。最簡單：按下面把連結傳到 WhatsApp 群組。', 'Friends scan this with their phone camera or enter the PIN. Easiest: send the link to your WhatsApp group below.')),
        h('div', { class: 'btn-col share-col' },
          h('button', { class: 'btn big share-btn', onclick: () => this.shareInvite() }, '📤 ', navigator.share ? T('分享邀請連結給朋友', 'Send the invite link') : T('用 WhatsApp 傳邀請', 'Invite on WhatsApp')),
          h('button', { class: 'btn small', onclick: () => this.copyLink() }, '🔗 ', T('複製連結', 'Copy link'))),
      ] : null);
    if (host && v.pin && this.qr.dataset.pin !== v.pin) this.paintQr(v.pin);

    let settingsSec;
    if (host) {
      settingsSec = h('section', { class: 'card-sec' },
        engine.roles.length ? [
          h('h3', {}, T('角色卡', 'Cards')),
          h('div', { class: 'role-list' }, engine.roles.map((r) => h('div', { class: `role team-${r.team} ${(v.setup.roles[r.id] || 0) > 0 ? 'active' : ''}` },
            h('div', { class: 'role-emoji' }, r.emoji),
            h('div', { class: 'row-label' }, h('b', {}, L(r.name)), h('div', { class: 'row-desc' }, L(r.desc))),
            kit.stepper(v.setup.roles[r.id] || 0, 0, r.max || 1, 1, (x) => host.setRole(r.id, x))))),
          h('button', { class: 'link-btn small', onclick: () => host.resetRoles() }, '↺ ', T('按人數自動配置', 'Reset to the default for this player count')),
        ] : null,
        h('h3', {}, T('設定', 'Settings')),
        engine.options.filter((o) => !o.showIf || o.showIf(v.setup)).map((o) => h('div', { class: 'row' },
          h('div', { class: 'row-label' }, L(o.label), o.desc ? h('div', { class: 'row-desc' }, L(o.desc)) : null),
          o.type === 'toggle'
            ? kit.toggle(!!v.setup.opts[o.id], (x) => host.setOption(o.id, x))
            : o.type === 'select'
              ? h('select', { class: 'select', onchange: (e) => host.setOption(o.id, e.target.value) },
                o.choices.map((c) => h('option', { value: c.value, selected: c.value === v.setup.opts[o.id] }, L(c.label))))
              : kit.stepper(v.setup.opts[o.id], o.min, o.max, o.step || 1, (x) => host.setOption(o.id, x), kit.unitLabel(o.unit)))));
    } else {
      const inPlay = engine.roles.filter((r) => v.setup.roles[r.id] > 0);
      settingsSec = h('section', { class: 'card-sec' },
        inPlay.length ? [h('h3', {}, T('角色卡', 'Cards')), h('div', { class: 'chips wrap' }, inPlay.map((r) => h('span', { class: 'chip' }, `${r.emoji} ${L(r.name)} ×${v.setup.roles[r.id]}`)))] : null,
        h('h3', {}, T('設定', 'Settings')),
        engine.options.filter((o) => !o.showIf || o.showIf(v.setup)).map((o) => h('div', { class: 'row small' }, h('div', { class: 'row-label' }, L(o.label)),
          h('b', {}, o.type === 'toggle' ? (v.setup.opts[o.id] ? '✓' : '—')
            : o.type === 'select' ? L(o.choices.find((c) => c.value === v.setup.opts[o.id])?.label || tx('—', '—'))
              : `${v.setup.opts[o.id]} ${kit.unitLabel(o.unit)}`))));
    }

    const summary = h('section', { class: `card-sec summary ${res.errors.length ? 'has-errors' : ''}` },
      h('div', { class: 'summary-main' }, '📋 ', L(res.summary)),
      res.errors.map((e) => h('div', { class: 'msg error' }, '⛔ ', L(e))),
      res.warnings.map((w) => h('div', { class: 'msg warn' }, '⚠️ ', L(w))));

    const need = Math.max(0, engine.min - n); // n already leaves out a host who only narrates
    const start = host
      ? h('div', { class: 'sticky-start' }, need > 0 ? h('button', { class: 'btn big primary start', disabled: true },
        '⏳ ', T(`還差 ${need} 位玩家`, `${need} more player${need > 1 ? 's' : ''} needed`)) : h('button', {
        class: 'btn big primary start', disabled: res.errors.length > 0 || !v.pin,
        onclick: () => {
          // Speech must be unlocked inside the tap (iOS).
          resetVoiceMemory();
          unlockWith(N(this.meta.name));
          unlockAudio();
          host.startGame();
        },
      }, '▶ ', T('開始遊戲', 'Start game')))
      : h('div', { class: 'room-wait-start' }, h('span', { class: 'spinner small' }), ' ', T('等待房主開始遊戲…', 'Waiting for the host to start…'));
    const me = v.players.find((p) => p.me);
    const joined = host ? null : h('section', { class: 'card-sec joined-card' },
      h('div', { class: 'joined-tick' }, '✅'),
      h('h2', {}, T(`${me?.name || ''}，你已經加入了！`, `You're in, ${me?.name || ''}!`)),
      h('p', {}, T('現在不用做任何事，等房主按「開始」。', 'Nothing to do yet: wait for the host to tap Start.')),
      h('ul', { class: 'joined-steps' },
        h('li', {}, '📱 ', T('請不要關掉這個頁面。', 'Keep this page open.')),
        h('li', {}, '👂 ', T('遊戲開始後，聽主持手機的旁白。', 'Once it starts, listen to the host phone.')),
        h('li', {}, '📳 ', T('輪到你的時候，手機會震動，畫面會寫「輪到你」，照著按就可以。', 'When it is your turn, your phone buzzes and shows "Your turn". Just tap what it asks.'))));

    const roomSec = host ? h('section', { class: 'card-sec' },
      h('h3', {}, '🛡️ ', T('房間設定', 'Room settings')),
      h('div', { class: 'row' },
        h('div', { class: 'row-label' }, h('b', {}, T('自動跳過斷線玩家', 'Skip players who drop out')),
          h('div', { class: 'row-desc' }, T('有人斷線時，輪到他們的步驟等 15 秒後自動跳過，遊戲不會卡住。你也可以在遊戲中按玩家名字，把人跳過或者移出。',
            'If a phone drops out, its turn is skipped after 15 seconds so the game never gets stuck. During the game you can also tap a name to skip or remove that player.'))),
        kit.toggle(v.flags.autoSkip, (x) => host.setFlag('autoSkip', x))),
      !engine.endless ? h('div', { class: 'row' },
        h('div', { class: 'row-label' }, h('b', {}, T('再玩一局時輪換身份', 'Rotate roles between games')),
          h('div', { class: 'row-desc' }, T('上一局做壞人或特別角色的玩家，下一局會拿到普通身份，人人都有機會做主角。', 'Whoever was the villain or a special role last game gets an ordinary card next, so everyone gets a turn in the spotlight.'))),
        kit.toggle(v.flags.rotate, (x) => host.setFlag('rotate', x))) : null,
      kit.moodBox()) : null;

    this.body.replaceChildren(h('div', { class: 'room-lobby' }, joined, pinCard, players, this.renderAwards(v), this.renderTotals(v.totals), this.renderAwardsButton(v),
      settingsSec, this.renderWords(v), roomSec, host ? this.renderTvCard(v) : null, summary, start));
  }

  /** The room word pack: the host edits the list, players can add words without seeing it. */
  renderWords(v) {
    if (!v.words) return null;
    const count = v.words.count;
    if (this.host) {
      const area = h('textarea', { class: 'textarea', rows: 6, spellcheck: 'false', placeholder: T('例如：\n火鍋\n珍珠奶茶\n可樂/雪碧', 'e.g.\nHot pot\nBubble tea\nCola/Lemonade') }, (v.words.list || []).join('\n'));
      return h('section', { class: 'card-sec words-sec' },
        h('h3', {}, '📝 ', T(`房間詞庫（${count} 個）`, `Room words (${count})`)),
        h('p', { class: 'muted small' }, T('大家一起出題！每行一個詞；「誰是臥底」這類一次要兩個詞的遊戲，一行寫兩個，用「/」分開（例如：可樂/雪碧）。玩家也可以用自己的手機加詞。在上面「詞庫」設定選擇怎樣使用。',
          'Make your own word list together! One word per line; for games that need two words at once (like Undercover) write both on one line with "/" (e.g. Cola/Lemonade). Players can add words from their phones too. Choose how to use them in the "Word list" setting above.')),
        h('details', { class: 'words-edit' },
          h('summary', {}, '👀 ', T('查看和修改（會看到所有詞）', 'View and edit (shows every word)')),
          area,
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn primary', onclick: () => { this.host.setWords(area.value.split('\n')); kit.toast(T('已儲存詞庫', 'Word list saved')); } }, '💾 ', T('儲存', 'Save')),
            h('button', { class: 'btn', onclick: () => { if (confirm(T('清空房間詞庫？', 'Clear the room word list?'))) this.host.setWords([]); } }, '🗑️ ', T('清空', 'Clear')))));
    }
    const input = h('input', { class: 'text-input', type: 'text', maxlength: 40, placeholder: T('輸入一個詞，例如：火鍋', 'Type a word, e.g. Hot pot'), autocomplete: 'off' });
    const add = () => {
      const w = input.value.trim();
      if (!w) { input.focus(); return; }
      this.client?.send({ t: 'word', word: w });
      input.value = '';
      kit.toast(T(`已加入「${w}」`, `Added "${w}"`));
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    return h('section', { class: 'card-sec words-sec' },
      h('h3', {}, '📝 ', T(`一起出題（詞庫有 ${count} 個詞）`, `Add words (${count} so far)`)),
      h('p', { class: 'muted small' }, T('想到好玩的詞？加進房間詞庫，其他玩家看不到你加了什麼。', 'Got a fun word? Add it to the room list; other players will not see what you added.')),
      h('div', { class: 'qj-row' }, input, h('button', { class: 'btn primary', onclick: add }, '➕ ', T('加入', 'Add'))));
  }

  /** How to put the game on a TV or tablet. */
  renderTvCard(v) {
    const url = `${location.href.split('#')[0]}#/tv/${v.pin || ''}`;
    return h('section', { class: 'card-sec tv-card' },
      h('h3', {}, '📺 ', T('大電視／平板做大螢幕', 'Use a TV or tablet as the big screen')),
      h('p', { class: 'muted small' }, T('在電視、平板或電腦的瀏覽器打開下面的網址（或者在本網站的「每人一部手機」頁選「大電視模式」再輸入 PIN）。分數、計時和投票結果會在大螢幕顯示。',
        'Open this address in the browser of a TV, tablet or laptop (or choose "TV mode" on this site and enter the PIN). Scores, timers and vote results show on the big screen.')),
      h('div', { class: 'tv-url' }, h('code', {}, url), h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(url); kit.toast(T('已複製連結', 'Link copied')); } catch { prompt('', url); } } }, '🔗 ', T('複製', 'Copy'))),
      v.tvs ? [
        h('div', { class: 'msg ok' }, '✅ ', T(`已連接 ${v.tvs} 個大螢幕`, `${v.tvs} big screen${v.tvs > 1 ? 's' : ''} connected`)),
        h('div', { class: 'row' },
          h('div', { class: 'row-label' }, h('b', {}, T('由大螢幕讀出旁白', 'Narrate on the big screen')),
            h('div', { class: 'row-desc' }, T('旁白和背景音樂改由大螢幕播放（記得在大螢幕按一下開啟聲音）。', 'Narration and music play on the big screen instead (tap it once to turn on its sound).'))),
          kit.toggle(v.flags.tvVoice, (x) => this.host.setFlag('tvVoice', x))),
      ] : null);
  }

  /** "Awards" button: the end of the night, after a few games. */
  renderAwardsButton(v) {
    if (!this.host || this.demo || v.awards || !v.totals?.length || !v.totals.some((r) => r.games >= 1)) return null;
    return h('div', { class: 'btn-col awards-btn' }, h('button', { class: 'btn big gold', onclick: () => { unlockAudio(); this.host.announceAwards(); } }, '🏅 ', T('今晚頒獎典禮', "Tonight's awards")));
  }

  renderAwards(v) {
    const a = v.awards;
    if (!a) return null;
    return h('section', { class: 'card-sec awards' },
      h('h3', {}, '🏅 ', T('今晚頒獎典禮', "Tonight's awards")),
      a.awards.length ? h('div', { class: 'award-list' }, a.awards.map((x, i) => h('div', { class: 'award', style: { '--i': i } },
        h('div', { class: 'award-emoji' }, x.emoji),
        h('div', {}, h('div', { class: 'award-title' }, L(x.title)), h('b', { class: 'award-names' }, x.names.join(T('、', ' & '))), h('div', { class: 'muted small' }, L(x.detail))))))
        : h('p', { class: 'muted' }, T('再多玩幾局，就會有更多獎項！', 'Play a few more games for more awards!')),
      this.isTv ? null : this.shareButton(T('分享頒獎圖片', 'Share the awards'), () => this.awardsCard(v), 'awards'),
      this.host ? h('button', { class: 'btn', onclick: () => this.host.closeAwards() }, '✓ ', T('收起', 'Close')) : null);
  }

  // ----- TV lobby: big PIN and QR code so people can join from across the room -----
  showTvLobby(v) {
    document.body.classList.remove('night');
    document.body.classList.add('day');
    this.phaseEl.textContent = T('等待玩家加入', 'Waiting for players');
    const players = v.players.filter((p) => !p.out);
    if (!this.qr) this.qr = h('div', { class: 'qr' });
    if (v.pin && this.qr.dataset.pin !== v.pin) this.paintQr(v.pin, 300);
    this.body.replaceChildren(h('div', { class: 'tv-lobby' },
      h('section', { class: 'card-sec tv-join' },
        h('div', { class: 'muted' }, T('用手機相機掃描加入，或者輸入 PIN', 'Scan with your phone camera to join, or enter the PIN')),
        h('div', { class: 'tv-join-row' }, this.qr, h('div', { class: 'pin-big tv-pin' }, v.pin || '····'))),
      h('section', { class: 'card-sec' },
        h('h3', {}, T(`玩家（${players.length} 人）`, `Players (${players.length})`)),
        h('div', { class: 'tv-players' }, players.map((p) => h('span', { class: `tv-player ${p.online ? '' : 'off'}` }, p.name)))),
      this.renderAwards(v),
      this.renderTotals(v.totals),
      h('div', { class: 'room-wait-start' }, h('span', { class: 'spinner small' }), ' ', T('等待房主開始遊戲…', 'Waiting for the host to start…'))));
  }

  // ----- tutorial intro: the rules in short, then play -----
  showDemoIntro(v) {
    document.body.classList.remove('night');
    document.body.classList.add('day');
    this.phaseEl.textContent = T('新手示範', 'Tutorial');
    const g = this.meta;
    const rules = settings.uiLang === 'en' ? g.rules.en : g.rules.zh.map((r) => L({ zh: r }));
    const bots = v.players.filter((p) => !p.me);
    this.body.replaceChildren(h('div', { class: 'room-lobby demo-intro' },
      h('section', { class: 'card-sec joined-card' },
        h('div', { class: 'joined-tick' }, '🎓'),
        h('h2', {}, T(`${L(g.name)}：新手示範`, `${L(g.name)}: tutorial`)),
        h('p', {}, T(`你會和 ${bots.length} 個電腦玩家（${bots.map((p) => p.name).join('、')}）玩一局。旁白會一步一步帶你玩，每一步上面都有提示。`,
          `You will play one round with ${bots.length} computer players (${bots.map((p) => p.name).join(', ')}). The narrator guides you, and there is a hint at every step.`))),
      h('section', { class: 'card-sec' },
        h('h3', {}, '📖 ', T('規則重點', 'The rules in short')),
        h('ul', { class: 'room-tips' }, rules.map((r) => h('li', {}, r)))),
      h('section', { class: 'card-sec' }, kit.moodBox()),
      h('div', { class: 'sticky-start' }, h('button', {
        class: 'btn big primary start', disabled: v.check.errors.length > 0,
        onclick: () => { resetVoiceMemory(); unlockWith(N(g.name)); unlockAudio(); this.host.startGame(); },
      }, '▶ ', T('開始示範', 'Start the tutorial')))));
  }

  /** The room leaderboard over every game played since the room opened. */
  renderTotals(list) {
    if (!list?.length) return null;
    const anyPts = list.some((r) => r.pts);
    return h('section', { class: 'card-sec totals' },
      h('h3', {}, '🏆 ', T('房間排行榜', 'Room leaderboard')),
      h('div', { class: 'bl-rows ranks' }, list.map((r, i) => h('div', { class: 'bl-row' },
        h('i', { class: 'rank' }, (() => {
          // Equal records share a place; nobody gets a medal for zero wins and zero points.
          const place = list.findIndex((x) => x.wins === r.wins && x.pts === r.pts);
          return place < 3 && (r.wins || r.pts) ? ['🥇', '🥈', '🥉'][place] : String(place + 1);
        })()), h('b', {}, r.name),
        h('span', { class: 'muted small' }, T(`${r.wins} 勝／${r.games} 局${anyPts ? `・${r.pts} 分` : ''}`, `${r.wins} W / ${r.games} games${anyPts ? ` · ${r.pts} pts` : ''}`))))));
  }

  joinUrl() { return `${location.href.split('#')[0]}#/join/${this.view.pin}`; }

  async shareInvite() {
    const url = this.joinUrl();
    const text = inviteText(this.meta, this.view.pin, url);
    if (navigator.share) {
      try { await navigator.share({ title: L(this.meta.name), text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  }

  async copyLink() {
    try { await navigator.clipboard.writeText(this.joinUrl()); kit.toast(T('已複製連結', 'Link copied')); } catch { prompt('', this.joinUrl()); }
  }

  async paintQr(pin, size = 180) {
    this.qr.dataset.pin = pin;
    try {
      if (!window.qrcode) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'js/vendor/qrcode.js';
          s.onload = resolve; s.onerror = reject;
          document.head.append(s);
        });
      }
      const qr = window.qrcode(0, 'M');
      qr.addData(this.joinUrl());
      qr.make();
      this.qr.replaceChildren(h('img', { src: qr.createDataURL(size > 200 ? 10 : 6, 2), alt: T(`加入房間 ${pin} 的 QR code`, `QR code to join room ${pin}`), width: size, height: size }));
    } catch { this.qr.replaceChildren(); }
  }

  rename() {
    const me = this.view.players.find((p) => p.me);
    const name = askName(me?.name);
    if (!name) return;
    if (this.host) this.host.setHostName(name);
    else this.client?.send({ t: 'name', name });
  }

  // ----- play -----
  /** Rebuild a part of the screen only when its data changed, so taps and selections survive updates. */
  section(key, data, build) {
    const json = JSON.stringify(data ?? null);
    const s = this.sections.get(key);
    if (s && s.json === json) return s.el;
    const el = build(data) || h('div', { class: 'hidden' });
    if (s) s.el.replaceWith(el);
    this.sections.set(key, { json, el });
    return el;
  }

  showPlay(v) {
    const pub = v.pub;
    const priv = v.priv;
    const night = !!pub.phase?.night;
    if (night !== this.lastPhaseNight) {
      document.body.classList.toggle('night', night);
      document.body.classList.toggle('day', !night);
      if (this.lastPhaseNight !== null && this.isHost) sfx(night ? 'night' : 'day');
      this.lastPhaseNight = night;
    }
    this.phaseEl.textContent = pub.phase ? L(pub.phase.title) : '';
    this.cardBtn.classList.toggle('hidden', !priv?.card);
    this.timer = pub.timer;
    const first = !this.sections.size;

    const parts = [
      this.section('strip', [v.players.map((p) => [p.name, p.online, p.me, p.seat, p.off ? Math.min(99, p.off) : 0]), pub.out, pub.spotlight, pub.scores, pub.round, pub.gone, v.stage],
        () => h('div', { class: 'room-strip' },
          pub.round ? h('span', { class: 'rs round' }, T(`第 ${pub.round} 回合`, `Round ${pub.round}`)) : null,
          v.players.map((p, i) => {
            if (!p.seat) return null;
            const gone = pub.gone?.includes(p.seat);
            const canTap = this.isHost && !this.demo && !p.me && !gone && v.stage === 'play';
            return h(canTap ? 'button' : 'span', {
              class: `rs ${p.online ? '' : 'off'} ${p.me ? 'me' : ''} ${pub.out?.includes(p.seat) || gone ? 'out' : ''} ${pub.spotlight?.includes(p.seat) ? 'spot' : ''} ${canTap ? 'tap' : ''}`,
              onclick: canTap ? () => this.seatMenu(i) : null,
              title: canTap ? T('按一下：跳過或移出這位玩家', 'Tap to skip or remove this player') : null,
            }, h('i', {}), gone ? '🚪 ' : pub.out?.includes(p.seat) ? '💀 ' : '', !p.online && !gone ? '📵 ' : '', p.name,
            p.off && !gone ? h('small', { class: 'rs-off' }, ` ${p.off}s`) : null,
            pub.scores ? h('b', { class: 'rs-pts' }, String(pub.scores[p.seat] ?? 0)) : null);
          }))),
      this.section('resumed', [v.resumed, this.isHost], () => v.resumed && (this.isHost
        ? h('div', { class: 'panel room-panel resumed-panel' },
          h('div', { class: 'panel-title' }, '♻️ ', T('遊戲已經恢復', 'The game is back')),
          h('div', { class: 'panel-text' }, T('剛才的頁面重新載入了，遊戲已經回到剛才的位置。大家的手機會自動重新連線。準備好就按「繼續」。', 'The page reloaded and the game is back where it was. Phones reconnect by themselves. Tap Resume when everyone is ready.')),
          h('button', { class: 'btn big primary', onclick: () => this.resumeTap() }, '▶ ', T('繼續遊戲', 'Resume the game')))
        : h('div', { class: 'room-banner' }, '♻️ ', T('主持手機剛重新載入，遊戲會從剛才的位置繼續，請稍等。', 'The host phone reloaded; the game will continue from where it was. Please wait.')))),
      this.section('coach', this.demo ? [priv?.panel?.kind, priv?.panel?.id, actionable(priv?.panel), night, !!pub.reveal, v.stage] : null, (c) => c && this.renderCoach(v)),
      this.section('track', pub.track, (tr) => tr && h('div', { class: 'night-track' }, tr.steps.map((s, i) => {
        const at = tr.steps.findIndex((x) => x.id === tr.current);
        return h('div', { class: `nt-step ${at >= 0 && i < at ? 'past' : ''} ${s.id === tr.current ? 'now' : ''}` },
          h('span', { class: 'nt-icon' }, s.icon), h('span', { class: 'nt-label' }, L(s.label)));
      }))),
      this.section('caption', [v.stage === 'end' ? null : pub.caption, v.paused], ([c, paused]) => h('div', { class: 'play-main room-main' },
        paused ? h('div', { class: 'paused-badge' }, '⏸ ', T('已暫停', 'Paused')) : null,
        c ? h('div', { class: 'caption-card' }, h('div', { class: 'caption pop' }, L(c))) : null,
        this.timerEl = h('div', { class: 'countdown hidden' }))),
      this.section('progress', pub.progress, (p) => p && h('div', { class: 'room-progress' },
        h('div', { class: 'rp-bar' }, h('i', { style: { width: `${Math.round((p.done / p.total) * 100)}%` } })),
        h('span', {}, `${L(p.label)} ${p.done}/${p.total}`))),
      this.section('board', [priv?.board || pub.board, pub.scores],
        ([b]) => b && renderBoard(b, { players: v.players, scores: pub.scores, canvas: this.canvas })),
      this.section('panel', [priv?.panel, night, !!pub.reveal, v.seat, v.gone], () => this.renderPanel(v)),
      this.section('reveal', [pub.reveal, priv?.outcome], () => pub.reveal && this.renderReveal(pub.reveal, priv?.outcome)),
      this.section('notes', !night && priv?.notes?.length ? priv.notes : null, (notes) => notes && h('details', { class: 'night-log room-notes', open: !!pub.reveal },
        h('summary', {}, '📝 ', T('我的記錄（只有你看到）', 'My notes (only you can see)')),
        h('ol', {}, notes.map((x) => h('li', {}, L(x)))))),
      this.section('end', [v.stage, this.isHost, v.totals, v.awards], () => v.stage === 'end' && h('div', {}, this.renderEnd(), this.renderAwards(v), this.renderTotals(v.totals), this.renderAwardsButton(v))),
      this.section('controls', [this.isHost, v.paused, v.stage, v.endless, v.wantsFinish], () => this.isHost && v.stage === 'play' && this.renderControls(v.paused, v.endless, v.wantsFinish)),
    ];
    if (first) this.body.replaceChildren(...parts);
    this.paintTimer();
    const p = priv?.panel;
    const turnKey = isActionable(p) ? JSON.stringify([p.id, p.kind, p.title, p.text]) : null;
    if (turnKey && turnKey !== this.turnKey) this.yourTurn();
    this.turnKey = turnKey;
    if (v.stage === 'end' && !this.celebrated) { this.celebrated = true; if (priv?.outcome === 'win' || (!priv && (this.isHost || this.isTv))) confetti(); if (this.isHost) sfx('end'); }
    if (v.stage !== 'end') this.celebrated = false;
  }

  paintTimer() {
    if (!this.timerEl) return;
    const tm = this.timer;
    if (!tm) { this.timerEl.classList.add('hidden'); return; }
    const rem = Math.max(0, tm.paused ? tm.remaining : tm.endsAt - this.hostNow()) / 1000;
    const pct = tm.total ? Math.max(0, Math.min(1, (rem * 1000) / tm.total)) : 0;
    const big = tm.total >= 60000;
    const text = big ? `${Math.floor(Math.ceil(rem) / 60)}:${String(Math.ceil(rem) % 60).padStart(2, '0')}` : String(Math.ceil(rem));
    this.timerEl.classList.remove('hidden');
    if (!this.timerEl.firstChild) this.timerEl.append(h('div', { class: 'cd-ring' }, h('span', {})), h('div', { class: 'cd-label' }));
    const [ring, label] = this.timerEl.children;
    ring.style.setProperty('--p', pct);
    ring.classList.toggle('big', big);
    ring.firstChild.textContent = text;
    label.textContent = tm.label ? L(tm.label) : '';
  }

  /** Wraps the action panel: an unanswered action gets a "Your turn" badge. */
  renderPanel(v) {
    const el = this.renderPanelBody(v);
    if (el && isActionable(v.priv?.panel)) {
      el.classList.add('my-turn');
      el.prepend(h('div', { class: 'turn-badge' }, '👉 ', T('輪到你！', 'Your turn!')));
    }
    return el;
  }

  /** A new action for this phone: buzz, chime, and scroll it into view. */
  yourTurn() {
    // Browsers only allow vibration after the person has tapped the page once.
    if (navigator.userActivation?.hasBeenActive !== false) { try { navigator.vibrate?.([160, 80, 160]); } catch { /* not supported */ } }
    if (!this.isHost) sfx('chime'); // the host phone is already talking
    requestAnimationFrame(() => {
      const el = this.body.querySelector('.room-panel.my-turn');
      if (!el) return;
      const r = el.getBoundingClientRect();
      const head = Math.ceil(document.querySelector('.room-play .play-top')?.getBoundingClientRect().bottom || 0);
      el.style.scrollMarginTop = `${head + 12}px`; // keep the badge clear of the sticky header
      if (r.top < head + 8 || r.bottom > window.innerHeight) el.scrollIntoView({ behavior: 'smooth', block: r.height > window.innerHeight * 0.8 ? 'start' : 'center' });
    });
  }

  renderPanelBody(v) {
    const p = v.priv?.panel;
    const night = !!v.pub.phase?.night;
    if (p?.kind !== 'draw') this.canvas.setPanel(null);
    if (this.isTv) {
      return night && !v.pub.reveal ? h('div', { class: 'panel room-panel night-idle' }, h('div', { class: 'ni-moon' }, '🌙'), h('div', { class: 'panel-title' }, T('天黑請閉眼', 'Night: eyes closed'))) : null;
    }
    if (v.gone) {
      return h('div', { class: 'panel room-panel' }, h('div', { class: 'panel-text' }, T('你已經離開了這一局，可以在旁邊觀看；下一局會自動加入。', 'You left this game; you can watch. You will join the next one.')));
    }
    if (!p) {
      if (!v.seat && v.stage === 'play' && !v.pub.reveal) {
        return h('div', { class: 'panel room-panel' }, h('div', { class: 'panel-text' }, this.isHost ? T('這部裝置只做主持，沒有身份。', 'This device only narrates and has no role.') : T('這一局你沒有參加，可以在旁邊觀看。下一局會自動加入。', 'You are not in this game; you can watch. You will join the next one.')));
      }
      if (night) {
        return h('div', { class: 'panel room-panel night-idle' },
          h('div', { class: 'ni-moon' }, '🌙'),
          h('div', { class: 'panel-title' }, T('請閉上眼睛', 'Close your eyes')),
          h('div', { class: 'panel-text' }, T('叫到你的時候，這裡會出現你的行動。', 'When you are called, your action shows up here.')));
      }
      return null;
    }
    const send = (a, data) => { this.send?.(a, data); };
    const head = (title) => h('div', { class: 'panel-title' }, L(title));
    const text = (t) => lines(t).map((x) => h('div', { class: 'panel-text' }, L(x)));
    const cls = `panel room-panel night-act ${p.tone === 'done' ? 'done' : ''}`;

    if (p.kind === 'info') {
      const [main, ...rest] = lines(p.lines);
      return h('div', { class: cls }, head(p.title), main ? h('div', { class: 'act-result' }, L(main)) : null, ...rest.map((x) => h('div', { class: 'panel-text' }, L(x))));
    }
    if (p.kind === 'card') {
      const card = v.priv.card;
      if (p.done) return h('div', { class: cls }, h('div', { class: 'panel-text' }, L(p.text)), this.holdCard(card));
      return h('div', { class: cls },
        h('div', { class: 'panel-title' }, '🪪 ', T('你的身份', 'Your role')),
        h('div', { class: 'panel-text' }, T('用手遮住螢幕，按一下下面的卡查看。記住之後按「我記住了」。', 'Shield the screen and tap the card to look. Then tap the button below.')),
        this.holdCard(card),
        h('button', { class: 'btn big primary', onclick: (e) => { e.currentTarget.disabled = true; send(p.id); } }, L(p.button)));
    }
    if (p.kind === 'buttons') {
      return h('div', { class: cls }, head(p.title), ...text(p.text),
        h('div', { class: 'btn-col' }, p.buttons.map((b) => h('button', {
          class: `btn big ${b.style || ''}`,
          onclick: (e) => { e.currentTarget.closest('.btn-col').querySelectorAll('button').forEach((x) => { x.disabled = true; }); send(p.id, { choice: b.id }); },
        }, L(b.label)))));
    }
    const extra = renderExtraPanel(p, { send, hostNow: () => this.hostNow(), canvas: this.canvas, cls, head, text, kit });
    if (extra) return extra;
    if (p.kind === 'pick') {
      let picked = [];
      const cells = new Map();
      const confirmBtn = p.confirm ? h('button', { class: 'btn big primary', disabled: true, onclick: () => submit() }, L(p.confirm)) : null;
      const lock = () => { for (const c of cells.values()) c.disabled = true; if (confirmBtn) confirmBtn.disabled = true; if (noneBtn) noneBtn.disabled = true; };
      const submit = () => { if (!checkPick(p, picked)) return; lock(); send(p.id, { picked }); };
      const noneBtn = p.none ? h('button', { class: 'btn', onclick: () => { picked = []; lock(); send(p.id, { picked: [] }); } }, L(p.none)) : null;
      const toggleItem = (it) => {
        if (picked.includes(it.id)) picked = picked.filter((x) => x !== it.id);
        else {
          // Switching between players and center cards starts a new selection.
          const g0 = p.items.find((x) => x.id === picked[0])?.group;
          if (g0 && g0 !== it.group) picked = [];
          const rule = p.rules.find((r) => r.group === it.group);
          if (picked.length >= rule.count) picked = rule.count === 1 ? [] : picked;
          if (picked.length < rule.count) picked.push(it.id);
        }
        for (const [id, c] of cells) c.classList.toggle('sel', picked.includes(id));
        const ok = !!checkPick(p, picked) && picked.length > 0;
        if (confirmBtn) confirmBtn.disabled = !ok;
        else if (ok) setTimeout(submit, 250); // no confirm step: act as soon as the pick is complete
      };
      const groups = [...new Set(p.items.map((i) => i.group))];
      return h('div', { class: cls }, head(p.title), ...text(p.text),
        groups.map((gid) => {
          const items = p.items.filter((i) => i.group === gid);
          const cols = p.cols?.[gid] || (gid === 'c' ? 3 : null);
          return h('div', { class: `grid ${cols === 3 ? 'three' : ''} ${p.layout === 'words' ? 'words' : ''}`, style: cols && cols !== 3 ? { gridTemplateColumns: `repeat(${cols}, 1fr)` } : null }, items.map((it) => {
            const c = h('button', { class: `cell ${gid === 'c' ? 'center-card' : ''} ${it.tone ? `tone-${it.tone}` : ''}`, disabled: !!it.disabled, onclick: () => toggleItem(it) },
              gid === 'p' ? [h('span', { class: 'cell-main small-name' }, it.label), h('span', { class: 'cell-name' }, `#${it.sub}`)]
                : [h('span', { class: 'cell-main' }, L(it.label)), it.sub ? h('span', { class: 'cell-sub' }, L(it.sub)) : null]);
            cells.set(it.id, c);
            return c;
          }));
        }),
        confirmBtn || noneBtn ? h('div', { class: 'btn-col' }, confirmBtn, noneBtn) : null);
    }
    return null;
  }

  /**
   * A face-down card. A quick tap turns it over for a few seconds (tap again to hide);
   * holding it shows the role until you let go.
   */
  holdCard(card) {
    if (!card) return null;
    const slot = h('div', { class: 'recall-slot' });
    const hint = h('div', { class: 'muted small hold-hint' });
    const back = () => h('div', { class: 'flip-card' }, h('div', { class: 'flip-back' }, h('span', {}, '?')));
    let open = false;
    let downAt = 0;
    let timer = null;
    let wasOpen = false;
    const show = () => { if (!open) slot.replaceChildren(renderRoleCard(card)); open = true; hint.textContent = T('🙈 再按一下收起', '🙈 Tap again to hide'); };
    const hide = () => { clearTimeout(timer); open = false; slot.replaceChildren(back()); hint.textContent = T('👆 按一下卡片查看（只有你看到）', '👆 Tap the card to look (only you can see it)'); };
    hide();
    const up = () => {
      if (!downAt) return;
      const held = Date.now() - downAt;
      downAt = 0;
      if (held > 450 || wasOpen) { hide(); return; } // held down, or a tap on an open card
      clearTimeout(timer);
      timer = setTimeout(hide, 6000); // a tap shows it for a few seconds
    };
    return h('div', {
      class: 'hold hold-card', role: 'button', tabindex: 0, 'aria-label': T('按一下查看身份', 'Tap to see your role'),
      oncontextmenu: (e) => e.preventDefault(),
      onpointerdown: (e) => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } wasOpen = open; downAt = Date.now(); show(); },
      onpointerup: up, onpointercancel: () => { downAt = 0; hide(); },
      onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (open) hide(); else { show(); timer = setTimeout(hide, 6000); } } },
    }, slot, hint);
  }

  openMyCard() {
    const v = this.view;
    if (!v?.priv?.card) return;
    const dlg = h('dialog', { class: 'dialog recall' });
    dlg.addEventListener('close', () => { dlg.remove(); if (this.dialog === dlg) this.dialog = null; });
    dlg.append(h('div', { class: 'dialog-body recall-body' },
      h('div', { class: 'dialog-head' }, h('h2', {}, '🪪 ', T('我的身份', 'My role')), h('button', { class: 'icon-btn', 'aria-label': T('關閉', 'Close'), onclick: () => dlg.close() }, '✕')),
      h('div', { class: 'muted small' }, T('這是遊戲開始時派給你的卡。', 'This is the card you were dealt at the start.')),
      this.holdCard(v.priv.card),
      v.priv.notes?.length ? h('details', { class: 'night-log' }, h('summary', {}, '📝 ', T('我的記錄', 'My notes')), h('ol', {}, v.priv.notes.map((x) => h('li', {}, L(x))))) : null,
      h('button', { class: 'btn big', onclick: () => dlg.close() }, '✓ ', T('關閉', 'Close'))));
    document.body.append(dlg);
    this.dialog = dlg;
    dlg.showModal();
  }

  renderReveal(r, outcome) {
    return h('div', { class: 'room-reveal' },
      outcome ? h('div', { class: `outcome ${outcome}` }, outcome === 'win' ? T('🎉 你贏了！', '🎉 You win!') : outcome === 'draw' ? T('🤝 平手', '🤝 A tie') : T('😢 你輸了', '😢 You lose')) : null,
      h('div', { class: `winner-line win-${r.team || 'none'}` }, L(r.winner)),
      h('div', { class: 'reveal-list' }, r.rows.map((row) => h('div', { class: `reveal team-${row.team} ${row.dead ? 'dead' : ''} ${row.top ? 'voted' : ''}` },
        h('div', { class: 'rv-head' }, h('b', {}, row.name), row.dead ? ' 💀' : '', row.top ? ' 👉' : '', row.votes != null ? h('span', { class: 'rv-votes' }, `🗳️ ${row.votes}`) : null),
        h('div', {}, row.from ? h('span', { class: 'muted' }, `${L(row.from)} → `) : null, L(row.main)),
        row.sub ? h('div', { class: 'muted small' }, typeof row.sub === 'string' ? row.sub : L(row.sub)) : null,
        row.votedFor === undefined ? null : h('div', { class: 'muted small' }, row.votedFor ? T(`投給 ${row.votedFor}`, `Voted for ${row.votedFor}`) : T('沒有投票', 'Did not vote'))))),
      r.center ? h('div', { class: 'center-row' }, h('span', { class: 'muted small' }, T('中間：', 'Center: ')), r.center.map((c) => h('span', { class: 'center-chip' }, L(c)))) : null,
      r.log?.length ? h('details', { class: 'night-log' }, h('summary', {}, '🌙 ', T('昨晚發生了什麼', 'What happened last night')), h('ol', {}, r.log.map((x) => h('li', {}, L(x))))) : null,
      this.isTv ? null : this.shareButton(T('分享結果圖片', 'Share the result'), () => this.revealCard(r), 'result'));
  }

  /** "Share as a picture" button: WhatsApp / any app on phones, a download elsewhere. */
  shareButton(label, makeCard, name) {
    const btn = h('button', {
      class: 'btn big share-btn share-img',
      onclick: async () => {
        btn.disabled = true;
        try {
          const how = await shareCard(makeCard(), { filename: `boardgame-mc-${name}.png`, text: T('桌遊主持人', 'Board Game MC') });
          if (how === 'saved') kit.toast(T('已儲存圖片', 'Picture saved'));
        } catch { kit.toast(T('未能製作圖片', 'Could not make the picture')); }
        btn.disabled = false;
      },
    }, '📸 ', label);
    return h('div', { class: 'btn-col share-col' }, btn);
  }

  cardFoot() {
    return `${new Date().toLocaleDateString(settings.uiLang === 'en' ? 'en-GB' : 'zh-HK')} · ${T('桌遊主持人', 'Board Game MC')} · bill2712.github.io/boardgame-mc`;
  }

  revealCard(r) {
    return {
      game: L(this.meta.name), title: T('遊戲結果', 'Game result'), winner: L(r.winner), team: r.team || 'none',
      rows: r.rows.map((row) => ({
        name: row.name, tone: row.team, dead: row.dead,
        main: `${row.from ? `${L(row.from)} → ` : ''}${L(row.main)}`,
        sub: row.sub ? (typeof row.sub === 'string' ? row.sub : L(row.sub)) : null,
      })),
      foot: this.cardFoot(),
    };
  }

  awardsCard(v) {
    const a = v.awards;
    const rows = a.awards.map((x) => ({ emoji: x.emoji, name: L(x.title), main: x.names.join(T('、', ' & ')), sub: L(x.detail), tone: 'none' }));
    const list = v.totals || [];
    const anyPts = list.some((r) => r.pts);
    for (const r of list.slice(0, 8)) {
      const place = list.findIndex((x) => x.wins === r.wins && x.pts === r.pts); // equal records share a place
      rows.push({
        emoji: place < 3 && (r.wins || r.pts) ? ['🥇', '🥈', '🥉'][place] : `${place + 1}.`, name: r.name, tone: 'good',
        main: T(`${r.wins} 勝／${r.games} 局${anyPts ? `・${r.pts} 分` : ''}`, `${r.wins} W / ${r.games} games${anyPts ? ` · ${r.pts} pts` : ''}`),
      });
    }
    const top = a.awards[0];
    return { game: T('今晚頒獎典禮', "Tonight's awards"), title: T('房間排行榜', 'Room leaderboard'), winner: top ? `${top.emoji} ${top.names.join(T('、', ' & '))}` : '🏅', team: 'none', rows, foot: this.cardFoot() };
  }


  renderEnd() {
    if (this.isTv) return null;
    if (!this.isHost) return h('div', { class: 'room-wait-start' }, h('span', { class: 'spinner small' }), ' ', T('等待房主開始下一局…', 'Waiting for the host to start the next game…'));
    const host = this.host;
    if (this.demo) {
      const id = host.engine.id;
      return h('div', { class: 'btn-col room-end' },
        h('div', { class: 'coach done' }, '🎉 ', T('示範完成！你已經懂得怎樣玩了。現在可以開房間，和朋友用各自的手機一起玩。', 'Tutorial done! You know how to play now. Open a room and play with friends on their own phones.')),
        h('a', { class: 'btn big primary', href: `#/host/${id}` }, '📱 ', T('開房間和朋友玩', 'Open a room for friends')),
        h('button', { class: 'btn big', onclick: () => { resetVoiceMemory(); unlockWith(N(this.meta.name)); host.startGame(); } }, '🔄 ', T('再示範一次', 'Play the tutorial again')),
        h('a', { class: 'btn', href: `#/game/${id}` }, '←', ' ', T('返回遊戲介紹', 'Back to the game page')));
    }
    return h('div', { class: 'btn-col room-end' },
      h('button', { class: 'btn big primary', onclick: () => { resetVoiceMemory(); unlockWith(N(this.meta.name)); host.startGame(); } }, '🔄 ', T('同一班人再玩一局', 'Play again')),
      h('button', { class: 'btn big', onclick: () => host.toLobby() }, '⚙️ ', T('返回大廳（改設定／人數）', 'Back to the lobby (change settings)')));
  }

  renderControls(paused, endless, finishing) {
    const host = this.host;
    return h('footer', { class: `controls ${endless ? 'five' : ''}` },
      h('button', { class: 'ctl', onclick: () => host.repeat() }, h('span', { class: 'ctl-ico' }, '↺'), h('span', {}, T('重複', 'Repeat'))),
      h('button', { class: 'ctl main', onclick: () => (paused ? this.resumeTap() : host.pause()) }, h('span', { class: 'ctl-ico' }, paused ? '▶' : '⏸'), h('span', {}, paused ? T('繼續', 'Resume') : T('暫停', 'Pause'))),
      h('button', { class: 'ctl', onclick: () => host.skip() }, h('span', { class: 'ctl-ico' }, '⏭'), h('span', {}, T('跳過', 'Skip'))),
      endless ? h('button', { class: `ctl ${finishing ? 'on' : ''}`, disabled: finishing, onclick: () => host.finish() }, h('span', { class: 'ctl-ico' }, '🏁'), h('span', {}, finishing ? T('結算中', 'Finishing') : T('結算', 'Finish'))) : null,
      h('button', { class: 'ctl', onclick: () => { if (confirm(T('結束這一局並返回大廳？', 'End this game and go back to the lobby?'))) host.toLobby(); } }, h('span', { class: 'ctl-ico' }, '⏹'), h('span', {}, T('結束', 'End'))));
  }

  /** Resume after a pause or a reload. A reload needs this tap to allow speech again. */
  resumeTap() {
    if (this.host.resumed) { resetVoiceMemory(); unlockWith(N(tx('繼續遊戲。', 'Let us continue.'))); }
    unlockAudio();
    this.host.resumed = false;
    this.host.resume();
  }

  /** Host taps a player in the strip: skip their current step, or take them out of the game. */
  seatMenu(i) {
    const host = this.host;
    const p = this.view.players[i];
    const pid = host.players[i]?.pid;
    if (!p || !pid) return;
    const dlg = h('dialog', { class: 'dialog' });
    dlg.addEventListener('close', () => { dlg.remove(); if (this.dialog === dlg) this.dialog = null; });
    dlg.append(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', {}, p.online ? '👤 ' : '📵 ', p.name), h('button', { class: 'icon-btn', 'aria-label': T('關閉', 'Close'), onclick: () => dlg.close() }, '✕')),
      h('p', { class: 'muted' }, p.online ? T('這位玩家在線。', 'This player is online.') : T(`這位玩家斷線了${p.off ? `（${p.off} 秒）` : ''}。手機重新打開網頁就會自動連線回來。`, `This player is offline${p.off ? ` (${p.off}s)` : ''}. They reconnect by reopening the page.`)),
      h('div', { class: 'btn-col' },
        h('button', { class: 'btn big', onclick: () => { host.skipSeat(pid); dlg.close(); kit.toast(T(`已跳過 ${p.name} 這一步`, `Skipped ${p.name} for this step`)); } }, '⏭ ', T('這一步跳過這位玩家', 'Skip them for this step')),
        h('button', { class: 'btn big danger', onclick: () => { if (confirm(T(`把 ${p.name} 移出這局遊戲？之後輪到這位玩家的步驟都會跳過。`, `Remove ${p.name} from the game? Their turns will be skipped from now on.`))) { host.kick(pid); dlg.close(); } } }, '🚪 ', T('移出遊戲', 'Remove from the game')),
        h('button', { class: 'btn', onclick: () => dlg.close() }, T('取消', 'Cancel')))));
    document.body.append(dlg);
    this.dialog = dlg;
    dlg.showModal();
  }

  /** Tutorial hints: what this step is about and what to tap. */
  renderCoach(v) {
    const p = v.priv?.panel;
    const night = !!v.pub.phase?.night;
    let tip;
    if (v.stage === 'end') return null;
    if (v.pub.reveal) tip = T('結果揭曉！每個人的身份和選擇都會公開。看看誰贏了，然後按下面再玩或者開房間。', 'The reveal! Everyone\'s role and choices are shown. See who won, then play again or open a room below.');
    else if (p && actionable(p)) {
      tip = {
        card: T('這是你的身份卡。真正玩的時候，用手遮住螢幕才看，不要讓別人看到。看完按下面的按鈕。', 'This is your role card. In a real game, shield the screen so nobody else sees it. Then tap the button below.'),
        buttons: T('選一個答案。不確定的話，聽旁白的說明再按。', 'Pick an answer. Not sure? Listen to the narrator first.'),
        pick: T('按名字或卡片作出選擇；如果下面有確認按鈕，選好後再按確認。', 'Tap a name or card to choose; if there is a confirm button, tap it when you are done.'),
        input: T('輸入你的答案，然後按送出。', 'Type your answer, then send it.'),
        slider: T('拉動滑桿選一個數字，然後按確定。', 'Drag the slider to a number, then confirm.'),
        form: T('填好之後按送出。', 'Fill it in, then send it.'),
        reaction: T('看清楚畫面，一變色就盡快按！', 'Watch the screen and tap as soon as it changes!'),
        draw: T('用手指在框內畫畫，畫好按完成。', 'Draw in the box with your finger, then tap done.'),
        bid: T('選數量和點數出價（要比上一個人高），或者質疑上一個人的出價。', 'Bid a count and a face (higher than the last bid), or challenge the last bid.'),
      }[p.kind] || T('輪到你了：照畫面的指示按。', 'Your turn: follow what the screen says.');
    } else if (p?.kind === 'info') tip = T('這是只有你看到的資料，記住它，之後討論時用得著。', 'This is secret information only you can see. Remember it for the discussion.');
    else if (night) tip = T('晚上：真正玩的時候大家要閉上眼睛。電腦玩家正在行動，等旁白叫到你。', 'Night: in a real game everyone closes their eyes. The computer players are acting; wait for the narrator to call you.');
    else tip = T('現在輪到其他玩家（電腦），聽旁白說明正在發生什麼。想快一點可以按下面的「跳過」。', 'The computer players are taking their turn. Listen to the narrator; tap Skip below to speed things up.');
    return h('div', { class: 'coach' }, h('span', { class: 'coach-icon', 'aria-hidden': 'true' }, '🎓'), h('span', {}, tip));
  }
}

export { savedName };
export const roomSettings = () => settings;
