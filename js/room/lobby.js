// Lobby screens: the host and player lobby, the TV lobby, the tutorial intro and the leaderboard.

import { h, tx, isEnter } from '../util.js';
import { L, N } from '../i18n.js';
import { settings } from '../settings.js';
import { unlockWith, resetVoiceMemory } from '../speech.js';
import { unlockAudio } from '../sound.js';
import { ROOM_GAMES } from './games/index.js';
import { T, kit, askName, inviteText } from './shared.js';
import { presetCard } from '../presets.js';
import { gameById, bestFor } from '../games/index.js';

/** Mixed into RoomScreen (see screen.js). */
export const lobbyMethods = {
  /** The host's saved setups for this game; the card is kept so it does not flicker on every update. */
  renderPresets(v, n) {
    const engine = ROOM_GAMES[v.game];
    this.presetN = n;
    return this.presetSec ??= presetCard({
      scope: `room:${v.game}`,
      current: () => ({ n: this.presetN, roles: { ...this.view.setup.roles }, opts: { ...this.view.setup.opts } }),
      apply: (s) => (this.host.applyPreset(s) ? null
        : T(`已套用設定；角色組合是給 ${s.n} 人的，夠人時會自動使用。`, `Setup applied; the cards are for ${s.n} players and are used once that many have joined.`)),
      detail: (s) => (engine.roles.length && s.n ? T(`${s.n} 人`, `${s.n} players`) : ''),
      suggest: () => (engine.roles.length ? T(`${this.presetN} 人${L(gameById(v.game)?.name || '')}`, `${this.presetN}-player ${L(gameById(v.game)?.name || '')}`) : L(gameById(v.game)?.name || '')),
      toast: (m) => kit.toast(m),
    });
  },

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

    // Each part is rebuilt only when its own data changed: with ten people joining and dropping out, a word
    // somebody is typing, an open list or an unfolded box must not be wiped every few seconds.
    const players = () => h('section', { class: 'card-sec' },
      h('h3', {}, T(`玩家（${n} 人）`, `Players (${n})`)),
      h('div', { class: 'player-list' }, v.players.map((p, i) => h('div', { class: `pl ${p.online ? '' : 'off'} ${p.out ? 'out' : ''}` },
        h('span', { class: 'pl-dot', title: p.online ? T('在線', 'Online') : T('離線', 'Offline') }),
        h('span', { class: 'pl-name' }, p.name),
        p.old ? h('span', { class: 'pl-tag old' }, T('舊版本', 'Old version')) : null,
        p.isHost ? h('span', { class: 'pl-tag' }, p.out ? T('主持', 'Narrator') : T('房主', 'Host')) : null,
        p.me ? h('span', { class: 'pl-tag me' }, T('你', 'You')) : null,
        p.me ? h('button', { class: 'link-btn small', onclick: () => this.rename() }, '✏️') : null,
        host && !p.isHost ? h('button', { class: 'link-btn small', 'aria-label': T('移除', 'Remove'), onclick: () => { if (confirm(T(`把 ${p.name} 移出房間？`, `Remove ${p.name}?`))) host.removePlayer(host.players[i].pid); } }, '✕') : null))),
      v.players.some((p) => p.old && p.online) ? h('div', { class: 'msg warn old-phones' }, '🆕 ', T(`${v.players.filter((p) => p.old && p.online).map((p) => p.name).join('、')} 的手機用的是舊版本，可能會出錯。請關掉頁面，再打開一次連結。`,
        `Old version on: ${v.players.filter((p) => p.old && p.online).map((p) => p.name).join(', ')}. Close the page there and open the link again.`)) : null,
      v.handoff ? h('p', { class: 'muted small handoff-note' }, '🛟 ', v.handoff.me
        ? T('你是後備主持：如果主持的手機出事，你可以接手，遊戲會繼續。', 'You are the backup host: if the host\'s phone fails, you can take over and the game goes on.')
        : T(`後備主持：${v.handoff.name}（主持的手機出事時可以接手）`, `Backup host: ${v.handoff.name} (can take over if the host's phone fails)`)) : null,
      host ? h('div', { class: 'row' },
        h('div', { class: 'row-label' }, h('b', {}, T('我也一起玩', 'I play too')), h('div', { class: 'row-desc' }, T('關掉的話，這部手機只做主持（例如放在桌子中間的平板）。', 'Turn off to use this device only as the narrator (e.g. a tablet in the middle).'))),
        kit.toggle(v.hostPlays, (x) => host.setHostPlays(x))) : null);

    if (host) this.qr ??= h('div', { class: 'qr' });
    // Players already see the PIN in the header; only the host needs the big one to invite people.
    const pinCard = () => host && h('section', { class: 'card-sec pin-card' },
      h('div', { class: 'muted small' }, T('房間 PIN', 'Room PIN')),
      h('div', { class: 'pin-big' }, v.pin || '····'),
      [
        this.qr,
        h('div', { class: 'muted small' }, T('朋友用手機相機掃描這個 QR code，或者打開網站輸入 PIN。最簡單：按下面把連結傳到 WhatsApp 群組。', 'Friends scan this with their phone camera or enter the PIN. Easiest: send the link to your WhatsApp group below.')),
        h('div', { class: 'btn-col share-col' },
          h('button', { class: 'btn big share-btn', onclick: () => this.shareInvite() }, '📤 ', navigator.share ? T('分享邀請連結給朋友', 'Send the invite link') : T('用 WhatsApp 傳邀請', 'Invite on WhatsApp')),
          h('button', { class: 'btn small', onclick: () => this.copyLink() }, '🔗 ', T('複製連結', 'Copy link'))),
      ]);
    if (host && v.pin && this.qr.dataset.pin !== v.pin) this.paintQr(v.pin);

    const settingsSec = () => {
      if (host) return h('section', { class: 'card-sec settings-sec', tabindex: -1 },
        engine.roles.length ? [
          h('h3', {}, T('角色卡', 'Cards')),
          h('div', { class: 'role-list' }, engine.roles.map((r) => h('div', { class: `role team-${r.team} ${(v.setup.roles[r.id] || 0) > 0 ? 'active' : ''}` },
            h('div', { class: 'role-emoji' }, r.emoji),
            h('div', { class: 'row-label' }, h('b', {}, L(r.name)), h('div', { class: 'row-desc' }, L(r.desc))),
            kit.stepper(v.setup.roles[r.id] || 0, 0, r.max || 1, 1, (x) => host.setRole(r.id, x))))),
          host.presetRoles && !host.customRoles ? h('p', { class: 'muted small preset-wait' }, '⭐ ', T('儲存的角色組合不適合現在的人數，夠人時會自動使用。', 'The saved cards do not fit this many players; they are used as soon as they do.')) : null,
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
      const inPlay = engine.roles.filter((r) => v.setup.roles[r.id] > 0);
      // Players cannot change anything here, so the details stay folded away.
      return h('details', { class: 'card-sec room-rules' },
        h('summary', {}, '📋 ', T('這局的角色和設定', 'Cards and settings for this game')),
        inPlay.length ? [h('h3', {}, T('角色卡', 'Cards')), h('div', { class: 'chips wrap' }, inPlay.map((r) => h('span', { class: 'chip' }, `${r.emoji} ${L(r.name)} ×${v.setup.roles[r.id]}`)))] : null,
        h('h3', {}, T('設定', 'Settings')),
        engine.options.filter((o) => !o.showIf || o.showIf(v.setup)).map((o) => h('div', { class: 'row small' }, h('div', { class: 'row-label' }, L(o.label)),
          h('b', {}, o.type === 'toggle' ? (v.setup.opts[o.id] ? '✓' : '—')
            : o.type === 'select' ? L(o.choices.find((c) => c.value === v.setup.opts[o.id])?.label || tx('—', '—'))
              : `${v.setup.opts[o.id]} ${kit.unitLabel(o.unit)}`))));
    };

    const summary = () => h('section', { class: `card-sec summary ${res.errors.length ? 'has-errors' : ''}` },
      h('div', { class: 'summary-main' }, '📋 ', L(res.summary)),
      res.errors.map((e) => h('div', { class: 'msg error' }, '⛔ ', L(e))),
      res.warnings.map((w) => h('div', { class: 'msg warn' }, '⚠️ ', L(w))));

    const need = Math.max(0, engine.min - n); // n already leaves out a host who only narrates
    const start = () => (host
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
      : h('div', { class: 'room-wait-start' }, h('span', { class: 'spinner small' }), ' ', T('等待房主開始遊戲…', 'Waiting for the host to start…')));
    const me = v.players.find((p) => p.me);
    const joined = () => !host && h('section', { class: 'card-sec joined-card' },
      h('div', { class: 'joined-tick' }, '✅'),
      h('h2', {}, T(`${me?.name || ''}，你已經加入了！`, `You're in, ${me?.name || ''}!`)),
      h('p', {}, T('現在不用做任何事，等房主按「開始遊戲」。', 'Nothing to do yet: wait for the host to tap Start game.')),
      h('ul', { class: 'joined-steps' },
        h('li', {}, '📱 ', T('請不要關掉這個頁面。', 'Keep this page open.')),
        h('li', {}, '👂 ', T('遊戲開始後，聽主持手機的旁白。', 'Once it starts, listen to the host phone.')),
        h('li', {}, '📳 ', T('輪到你的時候，手機會震動，畫面會寫「輪到你」，照著按就可以。', 'When it is your turn, your phone buzzes and shows "Your turn". Just tap what it asks.'))));

    const roomSec = () => host && h('section', { class: 'card-sec' },
      h('h3', {}, '🛡️ ', T('房間設定', 'Room settings')),
      h('div', { class: 'row' },
        h('div', { class: 'row-label' }, h('b', {}, T('自動跳過斷線玩家', 'Skip players who drop out')),
          h('div', { class: 'row-desc' }, T('有人熄屏或斷線，遊戲照樣繼續：有倒數的步驟會行足時間，重新打開手機就可以繼續作答；沒有倒數的步驟等 15 秒，斷線超過一分鐘的人會較快跳過。你也可以在遊戲中按玩家名字，把人跳過或者移出。',
            'If a screen goes off or a phone drops out, the game carries on: a countdown runs its full time and the player can still answer when they are back. Steps with no countdown wait 15 seconds, and anyone gone for over a minute is skipped sooner. During the game you can also tap a name to skip or remove that player.'))),
        kit.toggle(v.flags.autoSkip, (x) => host.setFlag('autoSkip', x))),
      !engine.endless ? h('div', { class: 'row' },
        h('div', { class: 'row-label' }, h('b', {}, T('再玩一局時輪換身份', 'Rotate roles between games')),
          h('div', { class: 'row-desc' }, T('上一局做壞人或特別角色的玩家，下一局會拿到普通身份，人人都有機會做主角。', 'Whoever was the villain or a special role last game gets an ordinary card next, so everyone gets a turn in the spotlight.'))),
        kit.toggle(v.flags.rotate, (x) => host.setFlag('rotate', x))) : null,
      kit.moodBox());

    const gameCard = () => host && h('section', { class: 'card-sec game-now' },
      h('span', { class: 'rg-emoji' }, this.meta.emoji),
      h('div', { class: 'row-label' }, h('div', { class: 'muted small' }, T('這局玩', 'Playing')), h('b', {}, L(this.meta.name))),
      h('div', { class: 'game-now-btns' },
        h('button', { class: 'btn go-settings', onclick: () => this.showSettings() }, '⚙️ ', T('設定', 'Settings')),
        h('button', { class: 'btn switch-game', onclick: () => this.pickGame() }, '🔀 ', T('換遊戲', 'Change game'))));

    const first = !this.sections.size;
    const parts = [
      this.section('joined', me?.name, joined),
      this.section('game', v.game, gameCard),
      this.section('pin', v.pin, pinCard),
      this.section('players', [v.players, v.handoff, v.hostPlays], players),
      this.section('awards', [v.awards, v.awards && v.totals], () => this.renderAwards(v)),
      this.section('totals', v.totals, () => this.renderTotals(v.totals)),
      this.section('awardsBtn', [!!v.awards, v.totals], () => this.renderAwardsButton(v)),
      host ? this.renderPresets(v, n) : null,
      this.section('settings', [v.setup, host && [host.presetRoles, host.customRoles]], settingsSec),
      this.section('words', !!v.words, () => this.renderWords(v)),
      this.section('room', v.flags, roomSec),
      this.section('tv', [v.pin, v.tvs, v.flags.tvVoice], () => host && this.renderTvCard(v)),
      this.section('summary', res, summary),
      this.section('report', 1, () => this.reportLink()),
      this.section('start', [need, res.errors.length > 0, !!v.pin], start),
    ];
    if (first) this.body.replaceChildren(h('div', { class: 'room-lobby' }, parts));
    if (v.words) this.paintWords?.(v.words);
  },

  /** Jump past the PIN and the players to this game's cards and settings. */
  showSettings() {
    const el = this.body.querySelector('.settings-sec');
    if (!el) return;
    const head = Math.ceil(document.querySelector('.room-play .play-top')?.getBoundingClientRect().bottom || 0);
    el.style.scrollMarginTop = `${head + 12}px`; // clear of the sticky header
    el.scrollIntoView({ behavior: 'instant', block: 'start' }); // the lobby redraws often, which would stop a smooth scroll
    el.focus({ preventScroll: true });
    el.classList.remove('flash');
    void el.offsetWidth; // start the highlight again on a second tap
    el.classList.add('flash');
  },

  /** The host picks the next game for the same room: the ones that suit the group first. */
  pickGame() {
    const v = this.view;
    const n = this.host.seated().length;
    const all = Object.keys(ROOM_GAMES).map((id) => ({ id, g: gameById(id), min: ROOM_GAMES[id].min, max: ROOM_GAMES[id].max, best: bestFor(gameById(id), n) }));
    const fits = all.filter((x) => n >= x.min && n <= x.max).sort((a, b) => b.best - a.best);
    const rest = all.filter((x) => n < x.min || n > x.max);
    const dlg = h('dialog', { class: 'dialog pick-game' });
    dlg.addEventListener('close', () => { dlg.remove(); if (this.dialog === dlg) this.dialog = null; });
    const card = ({ id, g, min, max, best }) => {
      const times = v.played?.[id] || 0;
      const now = id === v.game;
      return h('button', { class: 'room-game small', 'data-game': id, disabled: now, style: { '--c1': g.colors[0], '--c2': g.colors[1] }, onclick: () => { dlg.close(); this.switchTo?.(id); } },
        h('span', { class: 'rg-emoji' }, g.emoji),
        h('span', {}, h('b', {}, L(g.name)), h('small', {}, now ? T('現在這個', 'This one') : [best ? '⭐ ' : '', `👥 ${min}–${max}`, times ? T(` · 玩過 ${times} 次`, ` · played ×${times}`) : ''])));
    };
    dlg.append(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', {}, '🔀 ', T('換遊戲', 'Change game')), h('button', { class: 'icon-btn', 'aria-label': T('關閉', 'Close'), onclick: () => dlg.close() }, '✕')),
      h('p', { class: 'muted small' }, T('房間 PIN、玩家和排行榜都會保留，大家的手機會自動跟著轉。', 'The room PIN, players and leaderboard stay; every phone follows by itself.')),
      h('h3', { class: 'dialog-sub' }, T(`適合 ${n} 人（⭐ 最好玩）`, `Fits ${n} player${n === 1 ? '' : 's'} (⭐ best)`)),
      h('div', { class: 'room-games' }, fits.map(card)),
      rest.length ? h('details', { class: 'night-log' }, h('summary', {}, T(`人數不合的遊戲（${rest.length} 個）`, `Games for other group sizes (${rest.length})`)), h('div', { class: 'room-games' }, rest.map(card))) : null));
    document.body.append(dlg);
    this.dialog = dlg;
    dlg.showModal();
  },

  /** The room word pack: the host edits the list, players can add words without seeing it. */
  renderWords(v) {
    if (!v.words) return null;
    const count = h('span', {}, String(v.words.count));
    if (this.host) {
      let shown = (v.words.list || []).join('\n'); // the list as it was last put in the box
      // Words the players add go into the box, unless the host is editing it: then they join in when it is saved.
      this.paintWords = (w) => {
        count.textContent = String(w.count);
        const now = (w.list || []).join('\n');
        if (now !== shown && area.value === shown) { area.value = now; shown = now; }
      };
      const save = () => {
        const before = new Set(shown.split('\n'));
        const added = (this.view.words?.list || []).filter((x) => !before.has(x));
        area.value = [...area.value.split('\n'), ...added].filter(Boolean).join('\n');
        shown = area.value;
        this.host.setWords(area.value.split('\n'));
        kit.toast(T('已儲存詞庫', 'Word list saved'));
      };
      const area = h('textarea', { class: 'textarea', rows: 6, spellcheck: 'false', placeholder: T('例如：\n火鍋\n珍珠奶茶\n可樂/雪碧', 'e.g.\nHot pot\nBubble tea\nCola/Lemonade') }, shown);
      return h('section', { class: 'card-sec words-sec' },
        h('h3', {}, '📝 ', T('房間詞庫（', 'Room words ('), count, T(' 個）', ')')),
        h('p', { class: 'muted small' }, T('大家一起出題！每行一個詞；「誰是臥底」這類一次要兩個詞的遊戲，一行寫兩個，用「/」分開（例如：可樂/雪碧）。玩家也可以用自己的手機加詞。在上面「詞庫」設定選擇怎樣使用。',
          'Make your own word list together! One word per line; for games that need two words at once (like Undercover) write both on one line with "/" (e.g. Cola/Lemonade). Players can add words from their phones too. Choose how to use them in the "Word list" setting above.')),
        h('details', { class: 'words-edit' },
          h('summary', {}, '👀 ', T('查看和修改（會看到所有詞）', 'View and edit (shows every word)')),
          area,
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn primary', onclick: save }, '💾 ', T('儲存', 'Save')),
            h('button', { class: 'btn', onclick: () => { if (confirm(T('清空房間詞庫？', 'Clear the room word list?'))) { area.value = ''; shown = ''; this.host.setWords([]); } } }, '🗑️ ', T('清空', 'Clear')))));
    }
    this.paintWords = (w) => { count.textContent = String(w.count); };
    const input = h('input', { class: 'text-input', type: 'text', maxlength: 40, placeholder: T('輸入一個詞，例如：火鍋', 'Type a word, e.g. Hot pot'), autocomplete: 'off' });
    const add = () => {
      const w = input.value.trim();
      if (!w) { input.focus(); return; }
      if (!this.client?.send({ t: 'word', word: w })) { kit.toast(T('📡 連線中斷了，請稍後再試。', '📡 No connection. Try again in a moment.')); return; }
      input.value = '';
      input.focus(); // ready for the next word
      kit.toast(T(`已加入「${w}」`, `Added "${w}"`));
    };
    input.addEventListener('keydown', (e) => { if (isEnter(e)) add(); });
    return h('section', { class: 'card-sec words-sec' },
      h('h3', {}, '📝 ', T('一起出題（詞庫有 ', 'Add words ('), count, T(' 個詞）', ' so far)')),
      h('p', { class: 'muted small' }, T('想到好玩的詞？加進房間詞庫，其他玩家看不到你加了什麼。', 'Got a fun word? Add it to the room list; other players will not see what you added.')),
      h('div', { class: 'qj-row' }, input, h('button', { class: 'btn primary', onclick: add }, '➕ ', T('加入', 'Add'))));
  },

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
  },

  /** "Awards" button: the end of the night, after a few games. */
  renderAwardsButton(v) {
    if (!this.host || this.demo || v.awards || !v.totals?.length || !v.totals.some((r) => r.games >= 1)) return null;
    return h('div', { class: 'btn-col awards-btn' }, h('button', { class: 'btn big gold', onclick: () => { unlockAudio(); this.host.announceAwards(); } }, '🏅 ', T('今晚頒獎典禮', "Tonight's awards")));
  },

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
  },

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
  },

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
  },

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
  },

  joinUrl() { return `${location.href.split('#')[0]}#/join/${this.view.pin}`; },

  async shareInvite() {
    const url = this.joinUrl();
    const text = inviteText(this.meta, this.view.pin, url);
    if (navigator.share) {
      try { await navigator.share({ title: L(this.meta.name), text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  },

  async copyLink() {
    try { await navigator.clipboard.writeText(this.joinUrl()); kit.toast(T('已複製連結', 'Link copied')); } catch { prompt('', this.joinUrl()); }
  },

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
  },

  rename() {
    const me = this.view.players.find((p) => p.me);
    const name = askName(me?.name);
    if (!name) return;
    if (this.host) this.host.setHostName(name);
    else if (this.client) {
      this.client.hello.name = name; // a reconnect says hello again: it must not bring the old name back
      this.client.send({ t: 'name', name });
    }
  },
};
