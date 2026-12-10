// End-of-night awards from the room's running totals. Pure functions (no DOM), so they run in tests.

import { tx } from '../util.js';

/** Add one finished game to a player's totals. team: the team on their card (or null). */
export function addGame(t, { win, pts = 0, team = null, role = null }) {
  t.games = (t.games || 0) + 1;
  if (win) t.wins = (t.wins || 0) + 1;
  t.pts = (t.pts || 0) + pts;
  if (team === 'evil' || team === 'good' || team === 'neutral') t[team] = (t[team] || 0) + 1;
  t.last = team || null;
  if (role?.title) {
    const key = role.title.zh;
    t.roles ||= {};
    const r = t.roles[key] || (t.roles[key] = { t: role.title, e: role.emoji || '', n: 0 });
    r.n++;
  }
  return t;
}

/** The role a player got most often, or null. */
export function favouriteRole(t) {
  const list = Object.values(t.roles || {});
  if (!list.length) return null;
  return list.sort((a, b) => b.n - a.n)[0];
}

const rate = (r) => (r.games ? r.wins / r.games : 0);

/**
 * list: [{ name, games, wins, pts, evil, good, roles }].
 * Returns { awards: [{ id, emoji, title, names, detail }], rows: [...] } — awards nobody earned are left out.
 */
export function computeAwards(list) {
  const players = list.filter((r) => r.games > 0);
  const awards = [];
  const best = (id, emoji, title, value, detail, { min = 1, low = false, filter = () => true } = {}) => {
    const pool = players.filter(filter);
    if (!pool.length) return;
    const vals = pool.map(value);
    const top = low ? Math.min(...vals) : Math.max(...vals);
    if (!low && top < min) return;
    const names = pool.filter((r) => value(r) === top).map((r) => r.name);
    if (names.length === pool.length && pool.length > 1) return; // everyone tied: no award
    awards.push({ id, emoji, title, names, detail: detail(top) });
  };
  best('wins', '🏆', tx('常勝將軍', 'Champion'), (r) => r.wins || 0, (v) => tx(`贏了 ${v} 局`, `${v} win${v === 1 ? '' : 's'}`));
  best('rate', '🎯', tx('勝率之王', 'Best win rate'), (r) => Math.round(rate(r) * 100), (v) => tx(`勝率 ${v}%`, `${v}% wins`), { min: 1, filter: (r) => r.games >= 2 });
  best('pts', '💯', tx('得分王', 'Top scorer'), (r) => r.pts || 0, (v) => tx(`共 ${v} 分`, `${v} points`));
  best('evil', '😈', tx('最佳反派', 'Best villain'), (r) => r.evil || 0, (v) => tx(`做了 ${v} 次壞人`, `Bad guy ${v} time${v === 1 ? '' : 's'}`));
  best('good', '😇', tx('正義化身', 'Hero of justice'), (r) => r.good || 0, (v) => tx(`做了 ${v} 次好人`, `Good guy ${v} time${v === 1 ? '' : 's'}`));
  best('roles', '🎭', tx('百變演員', 'Master of disguise'), (r) => Object.keys(r.roles || {}).length, (v) => tx(`玩過 ${v} 種角色`, `${v} different roles`), { min: 2 });
  best('games', '🎮', tx('全勤獎', 'Never missed a game'), (r) => r.games, (v) => tx(`玩了 ${v} 局`, `${v} games`), { min: 2 });
  best('unlucky', '🍀', tx('下次一定贏', 'Better luck next time'), (r) => Math.round(rate(r) * 100), () => tx('今晚運氣差一點', 'Luck was not on their side'), { low: true, filter: (r) => r.games >= 2 });
  const rows = [...players].sort((a, b) => (b.wins || 0) - (a.wins || 0) || (b.pts || 0) - (a.pts || 0) || a.games - b.games)
    .map((r) => ({ name: r.name, games: r.games, wins: r.wins || 0, pts: r.pts || 0, rate: Math.round(rate(r) * 100), fav: favouriteRole(r) }));
  return { awards, rows };
}

/** One line for the narrator per award. */
export function awardLine(a) {
  const who = a.names.join('、');
  return tx(`${a.title.zh}：${who}，${a.detail.zh}！`, `${a.title.en}: ${a.names.join(' and ')}, ${a.detail.en}!`);
}
