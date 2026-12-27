// The room screen shared by the host, the players, the TV and the tutorial: header, status,
// the live play view, panels, timers and controls. Lobby and results live in lobby.js and results.js.

import { addPlay } from '../history.js';
import { ROOM_GAMES } from './games/index.js';
import { h, tx } from '../util.js';
import { L, N } from '../i18n.js';
import { settings, saveSettings } from '../settings.js';
import { unlockWith, resetVoiceMemory } from '../speech.js';
import { claimMusic, stopMusic } from '../music.js';
import { unlockAudio, sfx } from '../sound.js';
import { renderRoleCard } from '../runner.js';
import { confetti, fireworks, sky } from '../fx.js';
import { compareVersion, reloadApp, update } from '../version.js';
import { RoomLog, note, openReport } from '../report.js';
import { gameById } from '../games/index.js';
import { checkPick, actionable } from './runtime.js';
import { renderBoard, renderExtraPanel, CanvasView, giftBox, paper } from './widgets.js';
import { speedButton } from '../speed.js';
import { T, lines, kit, exitRoom, isActionable, toggleFullscreen } from './shared.js';
import { lobbyMethods } from './lobby.js';
import { resultMethods } from './results.js';

/** Games whose cards are named roles though the setup has no role list. */
const NAMED_ROLES = ['resistance', 'secret-hitler', 'insider'];
/** Rough width of a name: a Chinese character or an emoji counts as two letters. */
const nameWidth = (name) => [...String(name)].reduce((w, c) => w + (c.codePointAt(0) > 0x2e7f ? 2 : 1), 0);
const HANDOFF_WAIT = 12000; // ms without the host before the backup phone is offered to take over

export class RoomScreen {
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
    this.log = new RoomLog(demo ? 'tutorial' : isHost ? 'host' : isTv ? 'TV' : 'player');
    this.reload = reloadApp;
    this.onUpdate = () => this.paintStatus();
    window.addEventListener('bgmc-update', this.onUpdate);
    this.viewport = window.visualViewport || window;
    this.width = window.innerWidth;
    this.onResize = () => { clearTimeout(this.fitTimer); this.fitTimer = setTimeout(() => { this.fitField(); this.fitTimer = setTimeout(() => this.fitField(), 500); }, 200); }; // once more when everything has stopped moving
    this.viewport.addEventListener('resize', this.onResize);
    this.tick = setInterval(() => this.paintTimer(), 200);
    this.paintShell();
  }

  destroy() {
    clearInterval(this.tick);
    window.removeEventListener('bgmc-update', this.onUpdate);
    this.viewport.removeEventListener('resize', this.onResize);
    clearTimeout(this.fitTimer);
    document.body.style.paddingBottom = '';
    clearTimeout(this.handoffTimer);
    this.dialog?.close?.();
    document.body.classList.remove('tv-mode', 'party');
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
          h('button', { class: 'icon-btn', 'aria-label': T('離開', 'Leave'), onclick: () => exitRoom() }, '✕'),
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
    document.body.classList.toggle('party', !!ROOM_GAMES[g?.id]?.party);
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
    if (st !== this.net) note(`net ${st}${detail && !/^\d{4}$/.test(detail) ? ` ${detail}` : ''}`);
    if (st === 'online') { this.lostAt = 0; this.resync = !this.isHost; }
    else if (!this.isHost && !this.lostAt && this.net === 'online') this.lostAt = Date.now();
    this.net = st;
    this.netDetail = detail;
    this.paintStatus();
    if (st === 'moved' || st === 'myroom') this.showMoved(st === 'myroom');
  }

  /** This page stopped: the same person has the room open in another tab. */
  showMoved(mine) {
    this.over = true;
    this.stage = null;
    this.dialog?.close?.();
    document.body.classList.remove('night');
    this.cardBtn.classList.add('hidden');
    this.body.replaceChildren(h('div', { class: 'panel' },
      h('div', { class: 'panel-title' }, mine ? '👑 ' : '📑 ', mine ? T('你就是這個房間的主持', 'You are the host of this room') : T('你在另一個分頁打開了這個房間', 'You opened this room in another tab')),
      h('div', { class: 'panel-text' }, mine
        ? T('房間在這部手機的另一個分頁。請關掉這一頁，返回主持的分頁。這個連結是給朋友用的。', 'The room is in another tab on this phone. Close this page and go back to the host tab. This link is for your friends.')
        : T('這一頁已經停用，請關掉它，返回另一個分頁繼續玩。', 'This page has stopped. Close it and carry on in the other tab.')),
      mine ? null : h('button', { class: 'btn big', onclick: () => location.reload() }, '👉 ', T('改在這一頁玩', 'Play on this page instead'))));
  }

  /**
   * The host is gone for a while: the backup phone can take over; the others are told who will.
   * Shown under the status banner.
   */
  handoffBox() {
    const ho = this.view?.handoff;
    if (this.isHost || !ho || !this.lostAt || this.net === 'online' || ['closed', 'removed'].includes(this.view?.stage)) return null;
    const speed = Number(new URLSearchParams(location.search).get('speed')) || 1; // tests only
    const wait = HANDOFF_WAIT / speed - (Date.now() - this.lostAt);
    if (wait > 0) { clearTimeout(this.handoffTimer); this.handoffTimer = setTimeout(() => this.paintStatus(), wait + 50); return null; }
    if (ho.me && !this.isTv) {
      return h('div', { class: 'panel room-panel handoff-panel my-turn' },
        h('div', { class: 'panel-title' }, '📵 ', T('主持斷線了', 'The host is gone')),
        h('div', { class: 'panel-text' }, T('如果主持的手機沒電或者壞了，可以由你接手主持：其他手機會自動轉過來，遊戲在剛才的位置繼續。主持只是暫時斷線的話，請先等一等。',
          'If the host\'s phone died or broke, you can take over: the other phones move to you and the game carries on where it was. If the host is just reconnecting, wait a little.')),
        h('button', { class: 'btn big primary handoff-go', onclick: () => this.takeOver?.() }, '👑 ', T('由我接手主持', 'Take over as host')));
    }
    return h('div', { class: 'room-banner handoff-wait' }, h('span', { class: 'spinner small' }), ' ',
      T(`主持斷線了。等主持回來，或者由 ${ho.name} 接手主持…`, `The host is gone. Waiting for them to come back, or for ${ho.name} to take over…`));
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
    if (s === 'noroom' && this.reopen) {
      if (this.statusEl.querySelector('.reopen')) return; // every retry comes by here: do not swap the button under a finger
      this.statusEl.replaceChildren(h('div', { class: 'panel reopen' },
        h('div', { class: 'panel-title' }, '👑 ', T('這是你開的房間', 'This is the room you opened')),
        h('div', { class: 'panel-text' }, T('主持的分頁好像已經關掉了。如果還開着，請返回那一頁；否則可以在這裏重新打開房間，玩家會自動重新連線。', 'The host tab seems to be closed. If it is still open, go back to it. If not, open the room again here: the players reconnect by themselves.')),
        h('button', { class: 'btn big primary', onclick: () => this.reopen() }, '🔄 ', T('重新打開房間', 'Open the room again'))));
      return;
    }
    this.statusEl.replaceChildren(...(msg ? [h('div', { class: `room-banner ${s === 'online' ? '' : 'warn'}` }, s === 'connecting' || s === 'restoring' ? h('span', { class: 'spinner small' }) : '📡', ' ', msg)] : []), ...lines(this.versionBox()), ...lines(this.handoffBox()));
  }

  /** One phone in the room runs an old copy of the app: say which one, with a button if it is this one. */
  versionBox() {
    const v = this.view;
    if (this.demo || !v?.players || (this.isHost && v.stage === 'play')) return null; // the host reloads between games
    const how = update.ready ? 'old' : this.isHost ? (v.behind ? 'old' : null) : compareVersion(v.app);
    if (!how) return null;
    if (how === 'theirs') return h('div', { class: 'room-banner warn version-box' }, '🆕 ', T('主持的手機用的是舊版本。請主持在這一局之後重新載入頁面，房間會自動恢復。', 'The host phone runs an old version. Ask the host to reload after this game; the room comes back by itself.'));
    return h('div', { class: 'room-banner warn version-box' }, h('span', {}, '🆕 ', T('這部手機用的是舊版本，可能會出錯。', 'This phone runs an old version and may misbehave.')),
      h('button', { class: 'btn small primary', onclick: () => this.reload() }, T('重新載入', 'Reload')));
  }

  report() { openReport({ room: { view: this.view, net: this.net, host: this.isHost, tv: this.isTv, log: this.log }, toast: kit.toast }); }

  reportLink() {
    return this.isTv ? null : h('div', { class: 'report-row' }, h('button', { class: 'link-btn small report-link', onclick: () => this.report() }, '🐞 ', T('回報問題', 'Report a problem')));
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
    this.log.see(v);
    this.syncMusic(v);
    if (this.isHost && !this.demo && v.words?.list && JSON.stringify(v.words.list) !== JSON.stringify(settings.roomWords)) { settings.roomWords = v.words.list; saveSettings(); }
    if (this.isHost && v.stage === 'play' && v.rotated && !this.rotNoted) { this.rotNoted = true; kit.toast(T('🔄 已輪換身份：上一局的特別角色這局會給其他人', '🔄 Roles rotated: last game\'s special roles go to others')); }
    if (v.stage === 'lobby') this.rotNoted = false;
    if (v.pin) this.pin = v.pin; // it changes when a backup phone takes over
    if (this.isHost && v.tookOverFrom && !this.tookNoted) { this.tookNoted = true; kit.toast(T(`你已接手主持（代替 ${v.tookOverFrom}）`, `You are the host now (instead of ${v.tookOverFrom})`)); }
    if (v.pin && !this.demo) this.pinBadge.textContent = `PIN ${v.pin}`;
    const vkey = JSON.stringify([v.app, v.behind, v.stage === 'play']);
    if (vkey !== this.vkey) { this.vkey = vkey; this.paintStatus(); }
    if (v.game && v.game !== this.meta?.id) {
      const meta = gameById(v.game);
      if (!meta || !ROOM_GAMES[v.game]) { this.showUnknown(); return; } // a game this old copy does not have
      const switched = !!this.meta;
      this.meta = meta;
      this.presetSec = null; // saved setups belong to one game
      this.dialog?.close?.();
      this.redraw();
      if (switched) { window.scrollTo({ top: 0, behavior: 'instant' }); kit.toast(T(`🔀 換遊戲：${L(meta.name)}`, `🔀 Next game: ${L(meta.name)}`)); }
      return;
    }
    const stage = v.stage === 'end' ? 'play' : v.stage;
    if (stage !== this.stage) { this.stage = stage; this.sections.clear(); this.body.replaceChildren(); }
    if (stage === 'lobby' && this.isTv) this.showTvLobby(v);
    else if (stage === 'lobby' && this.demo) this.showDemoIntro(v);
    else if (stage === 'lobby') this.showLobby(v);
    else if (stage === 'play') this.showPlay(v);
    else this.showGone(v);
  }

  /** The host chose a game that is newer than the copy of the app on this phone. */
  showUnknown() {
    this.stage = null;
    this.body.replaceChildren(h('div', { class: 'panel' },
      h('div', { class: 'panel-title' }, '🆕 ', T('請重新載入頁面', 'Please reload the page')),
      h('div', { class: 'panel-text' }, T('房主選了一個新遊戲，這部手機的版本還沒有。重新載入後會自動回到房間。', 'The host chose a new game that this phone does not have yet. After a reload you are back in the room.')),
      h('button', { class: 'btn big primary', onclick: () => this.reload() }, '🔄 ', T('重新載入', 'Reload'))));
  }

  showGone(v) {
    this.over = true; // nothing left to stay for
    document.body.classList.remove('night');
    this.cardBtn.classList.add('hidden');
    const text = v.stage === 'removed' ? T('房主把你移出了房間。', 'The host removed you from the room.') : T('房主已經關閉房間。', 'The host closed the room.');
    this.client?.close();
    this.body.replaceChildren(h('div', { class: 'panel' },
      h('div', { class: 'panel-title' }, '👋 ', text),
      h('a', { class: 'btn big primary', href: '#/room' }, T('返回', 'Back'))));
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
    const ended = v.stage === 'end';
    const night = !ended && !!pub.phase?.night;
    if (night !== this.lastPhaseNight) {
      document.body.classList.toggle('night', night);
      document.body.classList.toggle('day', !night);
      if (this.lastPhaseNight !== null && this.isHost) sfx(night ? 'night' : 'day');
      this.lastPhaseNight = night;
    }
    // At the end the last step's title ("Round 4: vote") would be stale.
    this.phaseEl.textContent = ended ? T('遊戲結束', 'Game over') : pub.phase ? L(pub.phase.title) : '';
    this.cardBtn.classList.toggle('hidden', !priv?.card);
    if (pub.phase?.tint) pub.phase.tint.forEach((c, i) => document.body.style.setProperty(`--t${i + 1}`, c)); // the party backdrop
    this.timer = pub.timer;
    const first = !this.sections.size;

    const parts = [
      this.section('strip', [v.players.map((p) => [p.name, p.online, p.me, p.seat, !!p.off]), pub.out, pub.spotlight, pub.scores, pub.round, pub.gone, v.stage],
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
            p.off && !gone ? h('small', { class: 'rs-off', 'data-i': i }) : null, // filled in below, so the name stays tappable
            pub.scores ? h('b', { class: 'rs-pts' }, String(pub.scores[p.seat] ?? 0)) : null);
          }))),
      this.section('resumed', [v.resumed, this.isHost], () => v.resumed && (this.isHost
        ? h('div', { class: 'panel room-panel resumed-panel' },
          h('div', { class: 'panel-title' }, '♻️ ', T('遊戲已經恢復', 'The game is back')),
          h('div', { class: 'panel-text' }, T('剛才的頁面重新載入了，遊戲已經回到剛才的位置。大家的手機會自動重新連線。準備好就按「繼續遊戲」。', 'The page reloaded and the game is back where it was. Phones reconnect by themselves. Tap Resume when everyone is ready.')),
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
      this.section('controls', [this.isHost, v.paused, v.stage, v.endless, v.wantsFinish, v.finish], () => this.isHost && v.stage === 'play' && this.renderControls(v.paused, v.finish || (v.endless ? { icon: '🏁', label: tx('結算', 'Finish'), done: tx('結算中', 'Finishing') } : null), v.wantsFinish)),
      this.section('report', 1, () => this.reportLink()),
    ];
    if (first) this.body.replaceChildren(...parts);
    for (const el of this.body.querySelectorAll('.rs-off')) el.textContent = ` ${Math.min(99, v.players[el.dataset.i]?.off || 0)}s`;
    this.paintTimer();
    const p = priv?.panel;
    this.resend(v);
    const turnKey = isActionable(p) ? JSON.stringify([p.id, p.kind, p.title, p.text]) : null;
    if (turnKey && turnKey !== this.turnKey) { this.yourTurn(); this.answered = true; }
    this.turnKey = turnKey;
    // With a full table the name strip and the panels are tall, so this phone may be scrolled down when the
    // result comes up above. Bring it back into view, once per result.
    const news = v.stage === 'end' ? 'end' : pub.board ? JSON.stringify([pub.board].flat().map((b) => [b?.kind, b?.title, b?.big])) : null;
    if (news !== this.news && !turnKey && (v.stage === 'end' || (this.answered && news))) { // a TV only moves at the end: it has no turns
      this.answered = false;
      this.showResult(v.stage === 'end' ? ['.outcome', '.winner-line', '.board'] : ['.board']);
    }
    this.news = news;
    // A board may ask for confetti (a gift opened, an award), once.
    const show = v.stage === 'play' ? [priv?.board || pub.board].flat().find((b) => b?.burst) : null;
    const burst = show?.burst;
    if (burst && burst !== this.burst && !first) confetti({ count: 90, duration: 2600, emoji: show.fx, sides: true });
    this.burst = burst || this.burst;
    // News at night (you saw the thief, you were picked): bring it into view, but no buzz on the table.
    const seeKey = !turnKey && night && p?.kind === 'info' && p.tone !== 'done' ? JSON.stringify([p.title, p.lines]) : null;
    if (seeKey && seeKey !== this.seeKey) this.showPanel('.room-panel.night-act');
    this.seeKey = seeKey;
    // Something to read or do on this phone: shrink the narration and the countdown so it fits on screen.
    this.body.classList.toggle('has-board', !!(priv?.board || pub.board));
    this.body.classList.toggle('has-act', !!p && !this.isTv && !pub.reveal && v.stage === 'play');
    if (v.stage === 'end' && v.priv && v.gid && !this.demo && !this.isTv && gameById(v.game)?.category !== 'tool') { // tools (picker, timer) are not games played
      const c = v.priv.card;
      const named = ROOM_GAMES[v.game]?.roles.length || NAMED_ROLES.includes(v.game); // elsewhere the card shows a word, not a role
      addPlay({ id: v.gid, game: v.game, outcome: v.priv.outcome, team: c?.team, role: named && c?.title ? { title: c.title, emoji: c.emoji } : null, pts: v.pts, n: v.n });
    }
    if (v.stage === 'end' && !this.celebrated) { this.celebrated = true; if (pub.reveal?.party) fireworks(); else if (priv?.outcome === 'win' || (!priv && (this.isHost || this.isTv))) confetti(); if (this.isHost) sfx('end'); }
    if (v.stage !== 'end') this.celebrated = false;
  }

  paintTimer() {
    if (!this.timerEl) return;
    const tm = this.timer;
    if (!tm) { this.timerEl.classList.add('hidden'); return; }
    // Without the host nobody can answer, so its countdown waits too (time to talk runs on).
    const waiting = !tm.paused && !tm.talk && !!this.lostAt && this.net !== 'online';
    const now = waiting ? this.hostNow() - (Date.now() - this.lostAt) : this.hostNow();
    const rem = Math.max(0, tm.paused ? tm.remaining : tm.endsAt - now) / 1000;
    const pct = tm.total ? Math.max(0, Math.min(1, (rem * 1000) / tm.total)) : 0;
    const big = tm.total >= 60000;
    const text = big ? `${Math.floor(Math.ceil(rem) / 60)}:${String(Math.ceil(rem) % 60).padStart(2, '0')}` : String(Math.ceil(rem));
    this.timerEl.classList.remove('hidden');
    if (!this.timerEl.firstChild) this.timerEl.append(h('div', { class: 'cd-ring' }, h('span', {})), h('div', { class: 'cd-label' }));
    const [ring, label] = this.timerEl.children;
    ring.style.setProperty('--p', pct);
    ring.classList.toggle('big', big);
    ring.firstChild.textContent = text;
    label.textContent = waiting ? T('⏸ 等主持重新連線', '⏸ Waiting for the host') : tm.label ? L(tm.label) : '';
  }

  /** The question on this phone, and where in the game it was asked. */
  askKey(v, p = v.priv?.panel) { return p ? JSON.stringify([v.gid, v.pub?.round, v.pub?.phase, p]) : null; }

  /**
   * Send an answer and remember it: on a shaky network it can get lost on the way, and the panel locks
   * itself when it is tapped. resend() sends it again after a reconnect if the question is still open.
   */
  answer(p, a, data) {
    const ok = this.send?.(a, data);
    if (data?.stroke || data?.undo || data?.clear) return; // a drawing: the picture shows what arrived
    const key = this.askKey(this.view, p);
    const at = Date.now();
    if (ok === false) {
      if (this.unsent?.key !== key) this.unsent = { key, at, list: [] };
      this.unsent.list.push([a, data]);
      kit.toast(T('📡 連線中斷了，重新連線後會自動送出。', '📡 No connection. Your answer goes out as soon as it is back.'));
      return;
    }
    if (p.again) return; // the panel stays open for more: sending twice would count twice
    this.unsent = { key, at, list: [[a, data]] };
    if (['reaction', 'draw'].includes(p.kind)) return; // one try only, or open all the time
    // The host heard us but kept the question open (it did not take the answer): let the player try again.
    setTimeout(() => {
      if (this.unsent?.at !== at || this.askKey(this.view) !== key || this.net === 'offline') return;
      if (this.client && this.client.lastHeard < at + 1000) return;
      note('unlock');
      this.unlockPanel();
    }, 5000);
  }

  /** Paint the action panel afresh, with its buttons working again. */
  unlockPanel() {
    const s = this.sections.get('panel');
    if (!s || s.el.contains(document.activeElement) && document.activeElement.matches('input:enabled, textarea:enabled')) return;
    s.json = '';
    this.show(this.view);
  }

  /** First view after a reconnect: if the question we answered is still there, the answer never arrived. */
  resend(v) {
    if (!this.resync) return;
    this.resync = false;
    const u = this.unsent;
    this.unsent = null;
    if (!u || this.askKey(v) !== u.key) return;
    note('resend');
    this.unlockPanel();
    if (Date.now() - u.at < 60000) for (const [a, data] of u.list) this.send?.(a, data);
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
    this.showPanel('.room-panel.my-turn');
  }

  /** Scroll back up to a result that is hidden behind the header, or down to one below the screen. */
  showResult(sels) {
    requestAnimationFrame(() => {
      const el = sels.map((s) => this.body.querySelector(s)).find(Boolean); // the first that is there, wherever it is on the page
      if (!el) return;
      const r = el.getBoundingClientRect();
      const head = Math.ceil(document.querySelector('.room-play .play-top')?.getBoundingClientRect().bottom || 0);
      el.style.scrollMarginTop = `${head + 12}px`;
      if (r.top < head || r.top > window.innerHeight - 80) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  /**
   * The keyboard opened (or the phone was turned): it covers half the screen, so bring the field and its
   * button above it. Phones move the field by themselves, but leave the button behind the keyboard.
   */
  fitField() {
    const vv = window.visualViewport;
    const height = vv?.height || window.innerHeight;
    const covered = Math.round(window.innerHeight - height * (vv?.scale || 1));
    document.body.style.paddingBottom = covered > 80 ? `${covered}px` : ''; // room to scroll up what is behind the keyboard
    const turned = this.width !== window.innerWidth;
    this.width = window.innerWidth;
    const field = document.activeElement;
    if (!this.body.contains(field) || !field.matches('input[type="text"], textarea')) {
      if (turned && this.turnKey) this.showPanel('.room-panel.my-turn');
      return;
    }
    const top = Math.ceil(document.querySelector('.room-play .play-top')?.getBoundingClientRect().bottom || 0) + 8;
    const bottom = (vv?.offsetTop || 0) + height - 12;
    const f = field.getBoundingClientRect();
    const btn = field.closest('.panel')?.querySelector('.btn.primary')?.getBoundingClientRect();
    const end = btn && btn.bottom - f.top <= bottom - top ? btn.bottom : f.bottom; // a long form: at least the field
    if (end > bottom) window.scrollBy(0, end - bottom);
    else if (f.top < top) window.scrollBy(0, f.top - top);
  }

  /** Scroll the action panel into view, clear of the sticky header. */
  showPanel(sel) {
    requestAnimationFrame(() => {
      const el = this.body.querySelector(sel);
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
        return h('div', { class: 'panel room-panel' }, h('div', { class: 'panel-text' }, this.isHost ? T('這部裝置只做主持，沒有身份。', 'This device only narrates and has no role.') : T('這一局你沒有參加，可以在旁邊觀看。下一局會自動加入。如果你本來在這一局，只是換了手機或者瀏覽器，請房主在玩家列按你原來的名字，把位置交給這部手機。', 'You are not in this game; you can watch. You will join the next one. If you were playing and switched phone or browser, ask the host to tap your old name in the player strip and hand your seat to this phone.')));
      }
      if (night) {
        return h('div', { class: 'panel room-panel night-idle' },
          h('div', { class: 'ni-moon' }, '🌙'),
          h('div', { class: 'panel-title' }, T('請閉上眼睛', 'Close your eyes')),
          h('div', { class: 'panel-text' }, T('叫到你的時候，這裡會出現你的行動。', 'When you are called, your action shows up here.')));
      }
      return null;
    }
    const send = (a, data) => this.answer(p, a, data);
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
        p.title ? head(p.title) : h('div', { class: 'panel-title' }, '🪪 ', T('你的身份', 'Your role')),
        h('div', { class: 'panel-text' }, p.text ? L(p.text) : T('用手遮住螢幕，按一下下面的卡查看。記住之後按「我記住了」。', 'Shield the screen and tap the card to look. Then tap the button below.')),
        this.holdCard(card),
        h('button', { class: 'btn big primary', onclick: (e) => { e.currentTarget.disabled = true; send(p.id); } }, L(p.button)));
    }
    if (p.kind === 'buttons') {
      return h('div', { class: cls }, head(p.title), ...text(p.text),
        h('div', { class: 'btn-col' }, p.buttons.map((b) => h('button', {
          class: `btn big ${b.style || ''} ${b.c ? 'party-card' : ''}`, style: b.c ? { '--c1': b.c[0], '--c2': b.c[1], '--c3': b.c[2] || b.c[0] } : null,
          onclick: (e) => { e.currentTarget.closest('.btn-col').querySelectorAll('button').forEach((x) => { x.disabled = true; }); send(p.id, { choice: b.id }); },
        }, b.c ? [h('b', {}, L(b.label)), b.sub ? h('small', {}, L(b.sub)) : null] : L(b.label)))),
        p.card ? this.holdCard(v.priv.card) : null); // the speaker can look at their card again
    }
    const extra = renderExtraPanel(p, { send, hostNow: () => this.hostNow(), canvas: this.canvas, cls, head, text, kit });
    if (extra) return extra;
    if (p.kind === 'pick') {
      let picked = [];
      const cells = new Map();
      const confirmBtn = p.confirm ? h('button', { class: 'btn big primary', disabled: true, onclick: () => submit() }, L(p.confirm)) : null;
      // Several to pick (a team of 5 out of 10): the button counts them.
      const count = () => {
        const g0 = p.items.find((x) => x.id === picked[0])?.group;
        const rule = g0 ? p.rules.find((r) => r.group === g0) : p.rules.length === 1 ? p.rules[0] : null;
        if (confirmBtn) confirmBtn.textContent = rule?.count > 1 ? `${L(p.confirm)} ${picked.length}/${rule.count}` : L(p.confirm);
      };
      count();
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
        count();
        const ok = !!checkPick(p, picked) && picked.length > 0;
        if (confirmBtn) confirmBtn.disabled = !ok;
        else if (ok) setTimeout(submit, 250); // no confirm step: act as soon as the pick is complete
      };
      const groups = [...new Set(p.items.map((i) => i.group))];
      return h('div', { class: cls }, head(p.title), ...text(p.text),
        groups.map((gid) => {
          const items = p.items.filter((i) => i.group === gid);
          // Players stand in the same order as in the name strip (seats are dealt anew every game).
          if (gid === 'p') { const at = (i) => v.players.findIndex((x) => `p${x.seat}` === i.id); items.sort((a, b) => at(a) - at(b)); }
          const cols = p.cols?.[gid] || (gid === 'c' ? 3 : null);
          return h('div', { class: `grid ${cols === 3 ? 'three' : ''} ${p.layout === 'words' ? 'words' : ''} ${gid === 'p' ? 'names' : ''}`, style: cols && cols !== 3 ? { gridTemplateColumns: `repeat(${cols}, 1fr)` } : null }, items.map((it) => {
            const c = h('button', { class: `cell ${gid === 'c' ? 'center-card' : ''} ${it.tone ? `tone-${it.tone}` : ''} ${it.gift ? 'gift-cell' : ''}`, style: it.gift ? paper(it.gift) : null, disabled: !!it.disabled, onclick: () => toggleItem(it) },
              it.gift ? [giftBox(it.gift, { open: it.open }), h('span', { class: 'gift-who' }, L(it.label)), h('span', { class: 'cell-sub' }, L(it.sub))]
                : gid === 'p' ? [h('span', { class: `cell-main small-name ${nameWidth(it.label) > 6 ? 'long' : ''}` }, it.label)]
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
    // A tap shows it for a few seconds, longer when there is more to read.
    const readTime = () => Math.min(20000, Math.max(6000, nameWidth(slot.textContent) * 90));
    const show = () => { if (!open) slot.replaceChildren(renderRoleCard(card)); open = true; hint.textContent = T('🙈 再按一下收起', '🙈 Tap again to hide'); };
    const hide = () => { clearTimeout(timer); open = false; slot.replaceChildren(back()); hint.textContent = T('👆 按一下卡片查看（只有你看到）', '👆 Tap the card to look (only you can see it)'); };
    hide();
    const up = () => {
      if (!downAt) return;
      const held = Date.now() - downAt;
      downAt = 0;
      if (held > 450 || wasOpen) { hide(); return; } // held down, or a tap on an open card
      clearTimeout(timer);
      timer = setTimeout(hide, readTime());
    };
    return h('div', {
      class: 'hold hold-card', role: 'button', tabindex: 0, 'aria-label': T('按一下查看身份', 'Tap to see your role'),
      oncontextmenu: (e) => e.preventDefault(),
      onpointerdown: (e) => { e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ } wasOpen = open; downAt = Date.now(); show(); },
      onpointerup: up, onpointercancel: () => { downAt = 0; hide(); },
      onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (open) hide(); else { show(); timer = setTimeout(hide, readTime()); } } },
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

  renderControls(paused, finish, finishing) {
    const host = this.host;
    return h('footer', { class: `controls ${finish ? 'five' : ''}` },
      h('button', { class: 'ctl', onclick: () => host.repeat() }, h('span', { class: 'ctl-ico' }, '↺'), h('span', {}, T('重複', 'Repeat'))),
      h('button', { class: 'ctl main', onclick: () => (paused ? this.resumeTap() : host.pause()) }, h('span', { class: 'ctl-ico' }, paused ? '▶' : '⏸'), h('span', {}, paused ? T('繼續', 'Resume') : T('暫停', 'Pause'))),
      h('button', { class: 'ctl', onclick: () => host.skip() }, h('span', { class: 'ctl-ico' }, '⏭'), h('span', {}, T('跳過', 'Skip'))),
      finish ? h('button', { class: `ctl ${finishing ? 'on' : ''}`, disabled: finishing, onclick: () => host.finish() }, h('span', { class: 'ctl-ico' }, finish.icon), h('span', {}, L(finishing ? finish.done : finish.label))) : null,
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
      p.online || !host.unseated().some((x) => host.online(x.pid)) ? null
        : h('p', { class: 'muted small' }, T('如果這位玩家換了手機或者瀏覽器重新加入，按下面的名字，讓新手機接手這個位置。', 'If this player rejoined on another phone or browser, tap their new name below to give that phone this seat.')),
      h('div', { class: 'btn-col' },
        // Came back on another phone or browser: hand this seat to that phone.
        p.online ? null : host.unseated().filter((x) => host.online(x.pid)).map((x) => h('button', { class: 'btn big primary', onclick: () => {
          if (host.giveSeat(pid, x.pid)) kit.toast(T(`${x.name} 的手機已接手 ${p.name} 的位置`, `${x.name}'s phone now plays as ${p.name}`));
          dlg.close();
        } }, '📲 ', T(`交給「${x.name}」的手機接手`, `Hand this seat to ${x.name}'s phone`))),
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

Object.assign(RoomScreen.prototype, lobbyMethods, resultMethods);
