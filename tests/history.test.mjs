import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addPlay, loadPlays, saveNight, loadNights, clearHistory, summarize } from '../js/history.js';

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const role = (zh, emoji) => ({ title: { zh, en: zh }, emoji });

test('history: each game is counted once, however often the end screen shows', () => {
  const st = memStore();
  assert.equal(addPlay({ id: 'g1', game: 'werewolf', outcome: 'win', team: 'good', role: role('預言家', '🔮'), pts: 0, n: 8 }, st), true);
  assert.equal(addPlay({ id: 'g1', game: 'werewolf', outcome: 'win' }, st), false, 'the same game again');
  assert.equal(addPlay({ game: 'werewolf' }, st), false, 'no id');
  assert.equal(addPlay({ id: 'g2', game: 'undercover', outcome: 'banana' }, st), true);
  const plays = loadPlays(st);
  assert.equal(plays.length, 2);
  assert.equal(plays[1].outcome, null, 'unknown outcomes are kept as "played"');
  clearHistory(st);
  assert.deepEqual(loadPlays(st), []);
});

test('history: a broken or foreign value in storage reads as empty', () => {
  const st = memStore();
  st.setItem('bgmc-plays', '{not json');
  assert.deepEqual(loadPlays(st), []);
  st.setItem('bgmc-plays', JSON.stringify({ a: 1 }));
  assert.deepEqual(loadPlays(st), []);
  assert.equal(addPlay({ id: 'x', game: 'rps', outcome: 'lose' }, st), true);
  assert.equal(loadPlays(st).length, 1);
  assert.deepEqual(loadPlays(null), [], 'no storage at all');
  assert.equal(addPlay({ id: 'y', game: 'rps' }, null), true);
});

test('history: totals, win rate over decided games, streaks, roles and teams', () => {
  const plays = [
    { id: 1, t: 1, game: 'werewolf', outcome: 'win', team: 'good', role: role('預言家', '🔮') },
    { id: 2, t: 2, game: 'werewolf', outcome: 'win', team: 'evil', role: role('狼人', '🐺') },
    { id: 3, t: 3, game: 'werewolf', outcome: 'lose', team: 'evil', role: role('狼人', '🐺') },
    { id: 4, t: 4, game: 'draw-guess', outcome: 'draw', pts: 12 },
    { id: 5, t: 5, game: 'avalon', outcome: 'win', team: 'good', role: role('梅林', '🧙') },
    { id: 6, t: 6, game: 'avalon', outcome: 'win', team: 'good', role: role('狼人', '🐺') },
    { id: 7, t: 7, game: 'timer', outcome: null },
  ];
  const s = summarize(plays);
  assert.equal(s.plays, 7);
  assert.equal(s.decided, 5);
  assert.equal(s.wins, 4);
  assert.equal(s.rate, 0.8);
  assert.equal(s.pts, 12);
  assert.equal(s.best, 2);
  assert.equal(s.streak, 2);
  assert.equal(s.favRole.role.emoji, '🐺');
  assert.equal(s.favRole.count, 3);
  assert.deepEqual(s.teams.good, { plays: 3, wins: 3 });
  assert.deepEqual(s.teams.evil, { plays: 2, wins: 1 });
  assert.deepEqual(s.byGame.map((g) => g.game), ['werewolf', 'avalon', 'timer', 'draw-guess'], 'most played first, then most recent');
  assert.equal(s.byGame[0].wins, 2);
  assert.equal(summarize([]).rate, null);
});

test('history: a hosted night is kept up to date, one entry per room', () => {
  const st = memStore();
  assert.equal(saveNight({ id: 'n1', game: 'werewolf', board: [] }, st), false, 'nothing played yet');
  saveNight({ id: 'n1', game: 'werewolf', board: [{ name: 'A', games: 1, wins: 1, pts: 0 }] }, st);
  saveNight({ id: 'n1', game: 'werewolf', board: [{ name: 'A', games: 2, wins: 1, pts: 0 }, { name: 'B', games: 2, wins: 1, pts: 3 }] }, st);
  saveNight({ id: 'n2', game: 'avalon', board: [{ name: 'C', games: 1, wins: 0, pts: 0 }] }, st);
  const nights = loadNights(st);
  assert.equal(nights.length, 2);
  assert.equal(nights[0].board.length, 2);
  assert.deepEqual(nights[0].games, ['werewolf']);
});
