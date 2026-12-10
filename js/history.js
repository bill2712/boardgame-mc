// Long-term records kept on this phone: every room game it played (its own result) and
// every night it hosted (the room leaderboard). Nothing leaves the phone.

const PLAYS = 'bgmc-plays';
const NIGHTS = 'bgmc-nights';
const MAX_PLAYS = 1000;
const MAX_NIGHTS = 60;

const local = () => { try { return globalThis.localStorage || null; } catch { return null; } };
function read(store, key) {
  try {
    const v = JSON.parse(store?.getItem(key) || '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
  } catch { return []; }
}
function write(store, key, list) {
  try { store?.setItem(key, JSON.stringify(list)); return true; } catch { return false; } // full or private mode
}
const num = (x) => (Number.isFinite(x) ? x : 0);

/**
 * One game this phone played: { id, game, outcome: 'win'|'lose'|'draw'|null, team, role: {title, emoji}, pts, n }.
 * The same game (id) is only counted once, however often the end screen is shown.
 */
export function addPlay(e, store = local()) {
  if (!e?.id || typeof e.game !== 'string') return false;
  const list = read(store, PLAYS);
  if (list.some((p) => p.id === e.id)) return false;
  list.push({
    id: String(e.id), t: e.t || Date.now(), game: e.game,
    outcome: ['win', 'lose', 'draw'].includes(e.outcome) ? e.outcome : null,
    team: e.team || null, role: e.role?.title ? { title: e.role.title, emoji: e.role.emoji || '' } : null,
    pts: num(e.pts), n: num(e.n),
  });
  write(store, PLAYS, list.slice(-MAX_PLAYS));
  return true;
}

export const loadPlays = (store = local()) => read(store, PLAYS).filter((p) => typeof p.game === 'string');

/** The room leaderboard of a night this phone hosted, kept up to date after every game. */
export function saveNight({ id, game, board }, store = local()) {
  if (!id || !Array.isArray(board) || !board.length) return false;
  const list = read(store, NIGHTS);
  const old = list.find((x) => x.id === id);
  const games = new Set([...(old?.games || []), game].filter(Boolean));
  const night = { id, t: old?.t || Date.now(), end: Date.now(), games: [...games], board: board.map(({ name, games: g, wins, pts }) => ({ name, games: num(g), wins: num(wins), pts: num(pts) })) };
  const rest = list.filter((x) => x.id !== id);
  write(store, NIGHTS, [...rest, night].slice(-MAX_NIGHTS));
  return true;
}

export const loadNights = (store = local()) => read(store, NIGHTS).filter((x) => Array.isArray(x.board));

export function clearHistory(store = local()) {
  try { store?.removeItem(PLAYS); store?.removeItem(NIGHTS); } catch { /* ignore */ }
}

const roleKey = (r) => (r?.title && typeof r.title === 'object' ? r.title.zh || r.title.en : r?.title) || '';

/** Totals for the stats page. Win rate counts only games with a winner (draws and party games aside). */
export function summarize(plays) {
  const sorted = [...plays].sort((a, b) => a.t - b.t);
  const decided = sorted.filter((p) => p.outcome === 'win' || p.outcome === 'lose');
  const wins = decided.filter((p) => p.outcome === 'win').length;
  const byGame = new Map();
  const roles = new Map();
  const teams = {};
  for (const p of sorted) {
    const g = byGame.get(p.game) || { game: p.game, plays: 0, wins: 0, decided: 0, pts: 0, last: 0 };
    g.plays += 1; g.pts += num(p.pts); g.last = Math.max(g.last, p.t || 0);
    if (p.outcome === 'win' || p.outcome === 'lose') g.decided += 1;
    if (p.outcome === 'win') g.wins += 1;
    byGame.set(p.game, g);
    const k = roleKey(p.role);
    if (k) {
      const r = roles.get(k) || { role: p.role, count: 0, wins: 0 };
      r.count += 1; if (p.outcome === 'win') r.wins += 1;
      roles.set(k, r);
    }
    if (p.team && (p.outcome === 'win' || p.outcome === 'lose')) {
      const t = teams[p.team] || (teams[p.team] = { plays: 0, wins: 0 });
      t.plays += 1; if (p.outcome === 'win') t.wins += 1;
    }
  }
  let streak = 0;
  let best = 0;
  let run = 0;
  for (const p of decided) { run = p.outcome === 'win' ? run + 1 : 0; best = Math.max(best, run); }
  streak = run;
  const roleList = [...roles.values()].sort((a, b) => b.count - a.count || b.wins - a.wins);
  return {
    plays: sorted.length, decided: decided.length, wins,
    rate: decided.length ? wins / decided.length : null,
    pts: sorted.reduce((s, p) => s + num(p.pts), 0),
    byGame: [...byGame.values()].sort((a, b) => b.plays - a.plays || b.last - a.last),
    roles: roleList, favRole: roleList[0] || null, teams, streak, best,
  };
}
