// Room pages: the room home, hosting, joining, TV mode and the tutorial.
// Screens are in screen.js (play), lobby.js and results.js; small helpers in shared.js.

import { h, isEnter } from '../util.js';
import { L, N } from '../i18n.js';
import { settings, recordPlay } from '../settings.js';
import { saveNight } from '../history.js';
import { speak, cancel as cancelSpeech, voiceParams } from '../speech.js';
import { stopMusic } from '../music.js';
import { canScan, openScanner } from '../qrscan.js';
import { installBanner } from '../install.js';
import { unlockAudio } from '../sound.js';
import { gameById } from '../games/index.js';
import { ClientNet, validPin } from './net.js';
import { RoomHost, loadSavedRoom, savedGameAt, forgetSavedRoom, adoptRoom } from './host.js';
import { ROOM_GAMES } from './games/index.js';
import { gapScale } from '../speed.js';
import { VERSION, reloadApp } from '../version.js';
import { keepAwake } from '../awake.js';
import { T, kit, setKit, setExitRoom, devicePid, takePageSetup, savedName, saveName } from './shared.js';
import { RoomScreen } from './screen.js';
import { BOT_NAMES, DemoNet, Bot } from './demo.js';

export { ROOM_GAMES };

let cur = null;  // the open room: { key, host?, client?, screen }

const onBeforeUnload = (e) => {
  if (cur?.host && !cur.demo && cur.host.players.length > 1) { e.preventDefault(); e.returnValue = ''; }
};

// ---------- entry points (called from app.js routing) ----------
export function mountRoom(app, k, page, arg) {
  setKit(k);
  setExitRoom(exitRoom);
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

/** Somebody is in a room that the back button must not end. */
const inRoom = () => !!cur && !cur.demo && !cur.tv && !cur.leaving && !cur.screen?.over
  && (cur.host ? cur.host.players.length > 1 : !!cur.client?.lastView);

function holdRoom() {
  history.pushState({ room: true }, '', `${location.pathname}${location.search}#/${cur.key}`);
  kit.toast(T('你仍然在房間裏。要離開，請按左上角的 ✕。', 'You are still in the room. To leave, tap ✕ at the top left.'));
}

// Most guests come straight from the QR code: there is no page of ours behind the room, so "back" would close it.
// The first tap in the room puts one there (browsers skip a page that was added without a tap).
document.addEventListener('click', () => { if (inRoom() && !history.state?.room) history.pushState({ room: true }, ''); }, true);
window.addEventListener('popstate', () => { if (inRoom() && !history.state?.room && location.hash === `#/${cur.key}`) holdRoom(); });

/**
 * The back button (or a swipe from the edge of an iPhone) must not throw somebody out of the room, or close it
 * for the whole table. Called when the address changes: true = we stay, the address is put back.
 */
export function stayInRoom() {
  if (!inRoom() || !history.state?.seen) return false; // not seen: a link or an address somebody chose, not the back button
  holdRoom();
  return true;
}

/** Leave with a confirmation when that would end a room in progress. */
function exitRoom() {
  if (cur?.demo) { location.hash = `#/game/${cur.host.engine.id}`; return; }
  if (cur?.tv) { location.hash = '#/room'; return; }
  if (cur?.host && cur.host.players.length > 1 && !confirm(T('離開會解散房間，所有玩家都會斷線。確定離開？', 'Leaving closes the room for everyone. Leave?'))) return;
  if (cur?.client && cur.client.lastView?.stage === 'play' && !confirm(T('遊戲進行中，確定離開？', 'A game is in progress. Leave?'))) return;
  if (cur) cur.leaving = true;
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
  pinIn.addEventListener('keydown', (e) => { if (isEnter(e)) join(); });
  nameIn.addEventListener('keydown', (e) => { if (isEnter(e)) join(); });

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
      h('a', { class: 'room-cta stats-cta', href: '#/stats' },
        h('span', { class: 'room-cta-icon', 'aria-hidden': 'true' }, '📊'),
        h('span', {}, h('b', {}, T('我的戰績', 'My stats')), h('small', {}, T('勝率、最常拿到的身份、每一局的紀錄', 'Win rate, your most common role, every game you played'))),
        h('span', { 'aria-hidden': 'true' }, '→')),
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
    onRecord: (result, night) => { recordPlay(night.game, result); saveNight(night); },
    scale: 1 / speed,
    words: startingWords(),
  });
  screen.host = host;
  screen.switchTo = (id) => switchGame(id);
  screen.reload = () => { window.removeEventListener('beforeunload', onBeforeUnload); reloadApp(); }; // the room reopens by itself
  host.onSleep = (ms) => kit.toast(T(`這部手機剛才休眠了 ${Math.round(ms / 1000)} 秒。遊戲已經繼續；主持的手機請保持螢幕開啟。`, `This phone was asleep for ${Math.round(ms / 1000)} s. The game carries on; please keep the host's screen on.`));
  host.onMoved = joinNewHost;
  screen.send = (a, data) => host.act(host.hostPid, a, data);
  cur = { key, host, screen };
  window.addEventListener('beforeunload', onBeforeUnload);
  keepAwake();
  host.pageSetup = takePageSetup(gameId);
  host.onPageSetup = () => kit.toast(T('已套用你在遊戲頁選好的設定。', 'Your settings from the game page are in use.'));
  host.open(loadSavedRoom(gameId)).catch((e) => screen.fatal(e));
}

/** Another game in the same room. The address follows, so a reload reopens the room on the new game. */
function switchGame(id) {
  if (!cur?.host || cur.demo || !cur.host.switchGame(ROOM_GAMES[id])) return false;
  history.replaceState(history.state, '', `${location.pathname}${location.search}#/host/${id}`);
  cur.key = `host/${id}`;
  return true;
}

// ---------- joining ----------
function startJoining(app, pin, key) {
  if (!validPin(pin)) { location.hash = '#/room'; return; }
  const meta = null;
  if (!savedName()) {
    // First visit from a QR code: ask for a name, then join.
    const nameIn = h('input', { class: 'text-input', type: 'text', maxlength: 12, placeholder: T('例如：阿明', 'e.g. Sam'), autocomplete: 'nickname' });
    const go = () => { const n = nameIn.value.trim(); if (!n) { kit.toast(T('請先輸入你的名字', 'Type your name first')); nameIn.focus(); return; } unlockAudio(); saveName(n); startJoining(app, pin, key); };
    nameIn.addEventListener('keydown', (e) => { if (isEnter(e)) go(); });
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
      if (m.t === 'backup' && typeof m.room === 'string') { saveBackup(m.room); return; }
      if (m.t !== 'view') return;
      if (client.bestRtt === Infinity && typeof m.now === 'number') client.offset = m.now - Date.now();
      client.lastView = m.v;
      client.altPin = m.v.handoff?.pin || null;
      screen.show(m.v);
    },
    onState: (st) => screen.netStatus(st),
    onPin: (newPin) => followPin('join', newPin),
  });
  screen.client = client;
  screen.send = (a, data) => client.send({ t: 'act', a, data });
  screen.takeOver = takeOver;
  const mine = savedGameAt(pin);
  if (mine) screen.reopen = () => { location.hash = `#/host/${mine}`; };
  cur = { key, client, screen };
  keepAwake();
  client.start({ name: savedName(), v: 1, app: VERSION });
}

// ---------- taking over from a lost host ----------
const BACKUP_KEY = 'bgmc-room-backup';
function saveBackup(room) {
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ room, t: Date.now() })); } catch { /* full or private mode */ }
}

/** The room moved to the backup phone's PIN: keep the address in step (reloads land in the right room). */
function followPin(page, pin) {
  history.replaceState(history.state, '', `${location.pathname}${location.search}#/${page}/${pin}`);
  if (cur) cur.key = `${page}/${pin}`;
  kit.toast(T(`已轉到新主持的房間（PIN ${pin}）`, `Moved to the new host's room (PIN ${pin})`));
}

/** This phone is the backup: reopen the room here, on the backup PIN, where the game was. */
function takeOver() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); } catch { /* ignore */ }
  if (!saved?.room) { kit.toast(T('這部手機沒有房間的資料，不能接手。', 'This phone has no copy of the room.')); return; }
  if (!confirm(T('確定由你接手主持？\n其他手機會自動轉到你的房間，遊戲在剛才的位置繼續。', 'Take over as host?\nThe other phones will move to your room and the game carries on where it was.'))) return;
  const gameId = adoptRoom(saved.room);
  if (!gameId) { kit.toast(T('房間資料損壞，不能接手。', 'The copy of the room is damaged.')); return; }
  try { localStorage.removeItem(BACKUP_KEY); } catch { /* ignore */ }
  unlockAudio();
  location.hash = `#/host/${gameId}`;
}

/** This phone was away and the backup phone runs the room now: join it there, on the same seat. */
function joinNewHost(pin) {
  forgetSavedRoom();
  window.removeEventListener('beforeunload', onBeforeUnload);
  kit.toast(T(`你離開期間，後備主持已經接手。正在加入新房間（PIN ${pin}）`, `The backup host took over while you were away. Joining the new room (PIN ${pin})`));
  location.hash = `#/join/${pin}`;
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
  input.addEventListener('keydown', (e) => { if (isEnter(e)) go(); });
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
        client.altPin = m.v.handoff?.pin || null;
        screen.show(m.v);
      } else if (m.t === 'say') {
        speak(String(m.text || ''), { voiceLang: m.voiceLang, rate: m.rate, pitch: m.pitch }).then(() => client.send({ t: 'said', id: m.id }));
      } else if (m.t === 'hush') cancelSpeech();
    },
    onState: (st) => screen.netStatus(st),
    onPin: (newPin) => followPin('tv', newPin),
  });
  screen.client = client;
  cur = { key, client, screen, tv: true };
  keepAwake();
  client.start({ tv: true, v: 1, app: VERSION });
}

// ---------- tutorial: you and a few computer players, on this phone only ----------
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
