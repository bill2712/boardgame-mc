// The end of a game: the reveal, result and awards pictures, and the host's next-game buttons.

import { h } from '../util.js';
import { L, N } from '../i18n.js';
import { settings } from '../settings.js';
import { unlockWith, resetVoiceMemory } from '../speech.js';
import { shareCard } from '../shareimg.js';
import { T, kit } from './shared.js';
import { giftBox, paper } from './widgets.js';

/** Mixed into RoomScreen (see screen.js). */
export const resultMethods = {
  renderReveal(r, outcome) {
    return h('div', { class: 'room-reveal' },
      outcome ? h('div', { class: `outcome ${r.party ? 'party-end' : outcome}` }, outcome === 'win' && r.party ? T('🌟 你是派對之星！', '🌟 You are the star of the party!') : outcome === 'win' ? T('🎉 你贏了！', '🎉 You win!') : r.party ? T('🎁 禮物帶回家！', '🎁 Enjoy your gift!') : outcome === 'draw' ? T('🤝 平手', '🤝 A tie') : T('😢 你輸了', '😢 You lose')) : null,
      h('div', { class: `winner-line win-${r.team || 'none'}` }, L(r.winner)),
      h('div', { class: 'reveal-list' }, r.rows.map((row) => h('div', { class: `reveal team-${row.team} ${row.dead ? 'dead' : ''} ${row.top ? 'voted' : ''} ${row.gift ? 'rv-gift' : ''} ${row.star ? 'rv-star' : ''}`, style: row.gift ? paper(row.gift) : null },
        row.gift ? giftBox(row.gift, { open: true }) : null,
        h('div', { class: 'rv-head' }, h('b', {}, row.name), row.star ? ' 🌟' : '', row.dead ? ' 💀' : '', row.top ? ' 👉' : '', row.votes != null ? h('span', { class: 'rv-votes' }, `🗳️ ${row.votes}`) : null),
        h('div', {}, row.from ? h('span', { class: 'muted' }, `${L(row.from)} → `) : null, L(row.main)),
        row.sub ? h('div', { class: 'muted small' }, typeof row.sub === 'string' ? row.sub : L(row.sub)) : null,
        row.votedFor === undefined ? null : h('div', { class: 'muted small' }, row.votedFor ? T(`投給 ${row.votedFor}`, `Voted for ${row.votedFor}`) : T('沒有投票', 'Did not vote'))))),
      r.center ? h('div', { class: 'center-row' }, h('span', { class: 'muted small' }, T('中間：', 'Center: ')), r.center.map((c) => h('span', { class: 'center-chip' }, L(c)))) : null,
      r.log?.length ? h('details', { class: 'night-log' }, h('summary', {}, r.logTitle ? L(r.logTitle) : ['🌙 ', T('昨晚發生了什麼', 'What happened last night')]), h('ol', {}, r.log.map((x) => h('li', {}, L(x))))) : null,
      this.isTv ? null : this.shareButton(T('分享結果圖片', 'Share the result'), () => this.revealCard(r), 'result'));
  },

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
  },

  cardFoot() {
    return `${new Date().toLocaleDateString(settings.uiLang === 'en' ? 'en-GB' : 'zh-HK')} · ${T('桌遊主持人', 'Board Game MC')} · bill2712.github.io/boardgame-mc`;
  },

  revealCard(r) {
    return {
      game: L(this.meta.name), title: T('遊戲結果', 'Game result'), winner: L(r.winner), team: r.team || 'none', party: !!r.party,
      rows: r.rows.map((row) => ({
        name: row.name, tone: row.team, dead: row.dead,
        main: `${row.from ? `${L(row.from)} → ` : ''}${L(row.main)}`,
        sub: row.sub ? (typeof row.sub === 'string' ? row.sub : L(row.sub)) : null,
      })),
      foot: this.cardFoot(),
    };
  },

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
  },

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
      h('button', { class: 'btn big switch-game', onclick: () => this.pickGame() }, '🔀 ', T('換另一個遊戲（房間不變）', 'Play another game (same room)')),
      h('button', { class: 'btn big', onclick: () => host.toLobby() }, '⚙️ ', T('返回大廳（改設定／人數）', 'Back to the lobby (change settings)')));
  },
};
