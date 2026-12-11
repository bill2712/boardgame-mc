// "My stats": this phone's long-term record over every room game it played, and the
// leaderboards of the nights it hosted. Read from history.js; nothing is sent anywhere.

import { h, tx } from './util.js';
import { L } from './i18n.js';
import { settings } from './settings.js';
import { gameById } from './games/index.js';
import { loadPlays, loadNights, summarize, clearHistory } from './history.js';

const T = (zh, en) => L(tx(zh, en));
const RECENT = 15;
const pct = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
const dateText = (t) => {
  try { return new Date(t).toLocaleDateString(settings.uiLang === 'en' ? 'en-GB' : 'zh-HK', { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; }
};
const gameLabel = (id) => {
  const g = gameById(id);
  return g ? `${g.emoji} ${L(g.name)}` : id;
};
const RESULT = {
  win: () => ['🏆', T('勝', 'Won')],
  lose: () => ['✖️', T('負', 'Lost')],
  draw: () => ['🤝', T('和', 'Draw')],
};
const TEAM = { good: () => T('好人陣營', 'Good team'), evil: () => T('壞人陣營', 'Evil team') };

const tile = (value, label) => h('div', { class: 'stat-tile' }, h('b', {}, value), h('span', {}, label));

function playRow(p) {
  const [icon, word] = RESULT[p.outcome]?.() || ['•', T('完成', 'Played')];
  return h('li', { class: `stat-row play-row ${p.outcome || ''}` },
    h('span', { class: 'stat-icon', title: word }, icon),
    h('span', { class: 'stat-main' },
      h('b', {}, gameLabel(p.game)),
      h('small', { class: 'muted' }, [dateText(p.t), p.role ? `${p.role.emoji || ''} ${L(p.role.title)}`.trim() : null, p.pts ? T(`${p.pts} 分`, `${p.pts} pts`) : null, p.n ? T(`${p.n} 人`, `${p.n} players`) : null].filter(Boolean).join(' · '))),
    h('span', { class: 'stat-end' }, word));
}

function nightCard(n) {
  const top = [...n.board].sort((a, b) => b.wins - a.wins || b.pts - a.pts).slice(0, 3);
  return h('li', { class: 'stat-row night-row' },
    h('span', { class: 'stat-icon' }, '🌙'),
    h('span', { class: 'stat-main' },
      h('b', {}, dateText(n.t), ' · ', n.games.map(gameLabel).join('、')),
      h('small', { class: 'muted' }, top.map((p, i) => `${['🥇', '🥈', '🥉'][i]} ${p.name} ${T(`${p.wins} 勝`, `${p.wins} W`)}${p.pts ? T(` ${p.pts} 分`, ` ${p.pts} pts`) : ''}`).join('　'))),
    h('span', { class: 'stat-end' }, T(`${n.board.length} 人`, `${n.board.length} players`)));
}

/** The page body; repaint() redraws it after clearing. */
export function statsPage({ roomHref = '#/room' } = {}) {
  const main = h('main', { class: 'wrap stats-page' });
  let showAll = false;
  const paint = () => {
    const plays = loadPlays();
    const nights = loadNights().sort((a, b) => b.t - a.t);
    const s = summarize(plays);
    const title = h('h1', { class: 'page-title' }, '📊 ', T('我的戰績', 'My stats'));
    if (!plays.length && !nights.length) {
      main.replaceChildren(title, h('section', { class: 'panel stats-empty' },
        h('p', {}, T('這部手機還沒有紀錄。用「手機房間」玩完一局，你的身份和結果會自動記在這裡。', 'No records on this phone yet. Finish a game in a phone room and your role and result are kept here.')),
        h('p', { class: 'muted small' }, T('紀錄只存在這部手機，不會上傳。', 'Records stay on this phone and are never uploaded.')),
        h('a', { class: 'btn primary big', href: roomHref }, '📱 ', T('開一個房間', 'Open a room'))));
      return;
    }
    const recent = [...plays].sort((a, b) => b.t - a.t);
    const shown = showAll ? recent : recent.slice(0, RECENT);
    const fav = s.favRole;
    main.replaceChildren(...[ // replaceChildren would print a null as the text "null"
      title,
      h('p', { class: 'muted small' }, T('紀錄只存在這部手機，不會上傳。勝率只計算有勝負的遊戲。', 'Records stay on this phone. The win rate counts only games with a winner.')),
      h('div', { class: 'stat-tiles' },
        tile(String(s.plays), T('局', 'games')),
        tile(pct(s.rate), T(`勝率（${s.wins}/${s.decided}）`, `win rate (${s.wins}/${s.decided})`)),
        tile(String(s.best), T('最長連勝', 'best streak')),
        s.pts ? tile(String(s.pts), T('總分', 'points')) : tile(String(nights.length), T('主持的晚上', 'nights hosted'))),
      fav || s.teams.good || s.teams.evil ? h('section', { class: 'panel' },
        fav ? h('div', { class: 'fav-role' },
          h('span', { class: 'fav-emoji' }, fav.role.emoji || '🎭'),
          h('span', {}, h('small', { class: 'muted' }, T('最常拿到的身份', 'Most common role')), h('b', {}, L(fav.role.title)),
            h('small', {}, T(`${fav.count} 次 · 勝 ${fav.wins} 次`, `${fav.count} times · won ${fav.wins}`)))) : null,
        s.roles.length > 1 ? h('div', { class: 'role-chips' }, s.roles.slice(0, 8).map((r) => h('span', { class: 'chip' }, `${r.role.emoji || ''} ${L(r.role.title)} ×${r.count}`))) : null,
        ['good', 'evil'].filter((k) => s.teams[k]).map((k) => h('div', { class: 'team-line' },
          h('span', {}, TEAM[k]()), h('span', { class: 'muted' }, T(`${s.teams[k].wins}/${s.teams[k].plays} 勝 · ${pct(s.teams[k].wins / s.teams[k].plays)}`, `${s.teams[k].wins}/${s.teams[k].plays} won · ${pct(s.teams[k].wins / s.teams[k].plays)}`))))) : null,
      s.byGame.length ? h('section', {},
        h('h2', { class: 'section-title' }, '🎮 ', T('每款遊戲', 'By game')),
        h('ul', { class: 'stat-list' }, s.byGame.map((g) => h('li', { class: 'stat-row' },
          h('span', { class: 'stat-main' }, h('b', {}, gameLabel(g.game)),
            h('small', { class: 'muted' }, [T(`${g.plays} 局`, `${g.plays} games`), g.decided ? T(`勝 ${g.wins} 局`, `${g.wins} won`) : null, g.pts ? T(`${g.pts} 分`, `${g.pts} pts`) : null].filter(Boolean).join(' · '))),
          h('span', { class: 'stat-end' }, g.decided ? pct(g.wins / g.decided) : '–'))))) : null,
      plays.length ? h('section', {},
        h('h2', { class: 'section-title' }, '🕘 ', showAll ? T(`全部紀錄（${plays.length}）`, `All records (${plays.length})`) : T('最近的遊戲', 'Recent games')),
        h('ul', { class: 'stat-list plays' }, shown.map(playRow)),
        recent.length > RECENT ? h('button', { class: 'btn all-records', onclick: () => { showAll = !showAll; paint(); } },
          showAll ? T('只看最近的', 'Show recent only') : T(`全部紀錄（${plays.length}）`, `All records (${plays.length})`)) : null) : null,
      nights.length ? h('section', {},
        h('h2', { class: 'section-title' }, '🌙 ', T('主持過的晚上', 'Nights you hosted')),
        h('ul', { class: 'stat-list nights' }, nights.map(nightCard))) : null,
      h('div', { class: 'btn-row stats-foot' },
        h('a', { class: 'btn', href: roomHref }, '📱 ', T('手機房間', 'Phone rooms')),
        h('button', { class: 'btn clear-stats', onclick: () => {
          if (!confirm(T('確定清除這部手機的所有戰績？', 'Clear every record on this phone?'))) return;
          clearHistory();
          paint();
        } }, '🗑 ', T('清除紀錄', 'Clear records'))),
    ].filter(Boolean));
  };
  paint();
  return main;
}
