import { test } from 'node:test';
import assert from 'node:assert/strict';
import { botAnswer, botMind } from '../js/room/bots.js';
import { pickPanel, buttonsPanel } from '../js/room/runtime.js';
import { tx } from '../js/util.js';

const NAMES = ['阿星', '小晴', '阿樂', 'Kiki', '小雲', '阿謙'];
const players = NAMES.map((name, i) => ({ name, seat: i + 1 }));
const view = (seat, card, notes = []) => ({ seat, players, priv: { card, notes } });
const items = (seats) => seats.map((s) => ({ id: `p${s}`, label: NAMES[s - 1], sub: String(s), group: 'p' }));
const votePanel = (me) => pickPanel({ id: 'vote', title: tx('🗳️ 投票', '🗳️ Vote'), items: items([1, 2, 3, 4, 5, 6].filter((s) => s !== me)), rules: [{ group: 'p', count: 1 }] });
const seatPicked = (a) => Number(a.picked[0].slice(1));
const runs = (k, f) => Array.from({ length: k }, f);

const wolf = { team: 'evil', title: tx('狼人', 'Werewolf'), body: [tx('每晚殺人。', 'Kill at night.'), tx('你的同伴：小晴', 'Your partners: 小晴')] };
const seer = { team: 'good', title: tx('預言家', 'Seer'), body: [tx('每晚查驗一人。', 'Check one player each night.')] };

test('bots read their own card and notes: partners, suspects, people to trust', () => {
  assert.equal(botMind(view(1, wolf)).lean.get(2), 1, 'a wolf knows the partner');
  const merlin = { team: 'good', body: [tx('你知道壞人。', 'You know the evil.'), tx('壞人：阿樂、Kiki', 'Evil: 阿樂, Kiki')] };
  const m = botMind(view(1, merlin));
  assert.equal(m.lean.get(3), -1);
  assert.equal(m.lean.get(4), -1);
  assert.equal(m.lean.get(2), undefined);
  const percival = { team: 'good', body: [tx('梅林是：阿樂、Kiki（其中一個是莫甘娜）', 'Merlin is: 阿樂, Kiki')] };
  assert.equal(botMind(view(1, percival)).lean.get(3), 0.5, 'Percival trusts the Merlin candidates');
  const s = botMind(view(1, seer, [tx('第 1 晚：阿樂 是壞人 👎', 'Night 1: 阿樂 is evil 👎'), tx('第 2 晚：Kiki 是好人 👍', 'Night 2: Kiki is good 👍')]));
  assert.equal(s.lean.get(3), -1);
  assert.equal(s.lean.get(4), 0.6);
  assert.equal(botMind(view(1, seer)).lean.size, 0, 'nothing known: nothing assumed');
});

test('an evil bot never votes for or kills its partner', () => {
  for (const a of runs(300, () => botAnswer(votePanel(1), 0, view(1, wolf)))) assert.notEqual(seatPicked(a), 2);
  const kill = pickPanel({ id: 'n', title: tx('🐺 今晚殺誰？', '🐺 Kill whom?'), items: items([2, 3, 4, 5, 6]), rules: [{ group: 'p', count: 1 }] });
  for (const a of runs(300, () => botAnswer(kill, 0, view(1, wolf)))) assert.notEqual(seatPicked(a), 2);
});

test('a good bot votes for the player its check showed to be evil, and not for a cleared one', () => {
  const v = view(1, seer, [tx('第 1 晚：阿樂 是壞人 👎', 'Night 1: 阿樂 is evil 👎'), tx('第 2 晚：Kiki 是好人 👍', '')]);
  const picks = runs(200, () => seatPicked(botAnswer(votePanel(1), 0, v)));
  assert.ok(picks.every((s) => s === 3));
  // The seer checks someone not known yet.
  const check = pickPanel({ id: 'n', title: tx('🔮 查驗誰？', '🔮 Check whom?'), items: items([2, 3, 4, 5, 6]), rules: [{ group: 'p', count: 1 }] });
  assert.ok(runs(200, () => seatPicked(botAnswer(check, 0, v))).every((s) => ![3, 4].includes(s)));
});

test('missions: evil bots usually fail them, but not always; good bots back clean teams', () => {
  const mission = buttonsPanel('m', tx('🃏 秘密出卡', ''), '', [{ id: 'ok', label: '' }, { id: 'fail', label: '' }]);
  const fails = runs(400, () => botAnswer(mission, 0, view(1, wolf)).choice).filter((c) => c === 'fail').length;
  assert.ok(fails > 240 && fails < 380, `fails ${fails}/400`);
  const teamVote = (names) => buttonsPanel('v', tx('🗳️ 同意這支隊伍嗎？', ''), tx(`隊員：${names}`, ''), [{ id: 'yes', label: '' }, { id: 'no', label: '' }]);
  const merlin = { team: 'good', body: [tx('壞人：阿樂', 'Evil: 阿樂')] };
  assert.ok(runs(100, () => botAnswer(teamVote('阿星、阿樂'), 0, view(1, merlin)).choice).every((c) => c === 'no'), 'reject a team with a known evil player');
  assert.ok(runs(100, () => botAnswer(teamVote('阿星、小晴'), 0, view(1, wolf)).choice).every((c) => c === 'yes'), 'evil backs a team with a partner');
  // A team leader takes themselves and avoids the suspects.
  const lead = pickPanel({ id: 'team', title: tx('🧭 選出任務隊員', 'Pick the team'), items: items([1, 2, 3, 4, 5, 6]), rules: [{ group: 'p', count: 2 }] });
  for (const a of runs(100, () => botAnswer(lead, 0, view(1, merlin)))) {
    assert.ok(a.picked.includes('p1'));
    assert.ok(!a.picked.includes('p3'));
  }
});

test('without a view (or in a word game) bots still answer at random', () => {
  const a = botAnswer(votePanel(1), 0);
  assert.equal(a.picked.length, 1);
  const neutral = { team: 'neutral', title: '蘋果', body: [] };
  const seen = new Set(runs(200, () => seatPicked(botAnswer(votePanel(1), 0, view(1, neutral)))));
  assert.ok(seen.size >= 4, 'spread over the players');
});

test('a name inside a longer name is not mistaken for it', () => {
  const v = { seat: 1, players: [{ seat: 1, name: 'Amy' }, { seat: 2, name: 'Ken' }, { seat: 3, name: 'Kenny' }], priv: { card: { team: 'evil', body: [tx('你的同伴：Kenny', 'Your partners: Kenny')] }, notes: [] } };
  const m = botMind(v);
  assert.equal(m.lean.get(3), 1);
  assert.equal(m.lean.has(2), false);
});

test('good bots remember who was on a failed mission and leave them off their teams', async () => {
  const { remember } = await import('../js/room/bots.js');
  const board = (results, team) => ({ kind: 'tracks', tracks: [{ label: '', slots: [3, 4, 4].map((t, i) => ({ text: String(t), state: results[i] || null })) }], sub: team ? [tx(`隊員：${team}`, `Team: ${team}`)] : [] });
  const v = (results, team) => ({ seat: 1, players, pub: { board: [board(results, team)] } });
  let mem = remember(null, v([], null));
  mem = remember(mem, v([], '阿樂、Kiki、小雲'));
  mem = remember(mem, v(['evil'], null));
  assert.ok(mem.lean.get(3) < 0 && mem.lean.get(4) < 0 && mem.lean.get(5) < 0, 'the failed team is suspected');
  mem = remember(mem, v(['evil'], '小晴、阿謙'));
  mem = remember(mem, v(['evil', 'good'], null));
  assert.ok(mem.lean.get(2) > 0 && mem.lean.get(6) > 0, 'a clean mission earns a little trust');
  const good = { team: 'good', body: [] };
  const lead = pickPanel({ id: 'team', title: tx('🧭 選出任務隊員', 'Pick the team'), items: items([1, 2, 3, 4, 5, 6]), rules: [{ group: 'p', count: 3 }] });
  for (const a of runs(100, () => botAnswer(lead, 0, view(1, good), mem))) assert.deepEqual([...a.picked].sort(), ['p1', 'p2', 'p6']);
  // Evil bots know better than the public clues.
  assert.equal(botMind(view(1, wolf), mem).lean.get(3), undefined);
});
