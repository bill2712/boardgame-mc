// Regressions from the full game review: each test plays a room game on the host runtime with
// simple bots and checks one rule that was wrong before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime, checkPick } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { rotation, norm, discuss } from '../js/room/games/common.js';
import { setRandom, seededRandom } from '../js/util.js';

const NAMES = ['阿明', '小美', 'Ken', '阿玲', '大雄', 'Joyce', 'Sam', '阿珍', 'Leo', 'Mia'];
const rand = (a) => a[Math.floor(Math.random() * a.length)];

/** A bot's answer to a panel (or null). */
function answer(p) {
  switch (p.kind) {
    case 'card': return p.id ? {} : null;
    case 'buttons': return { choice: rand(p.buttons).id };
    case 'pick': {
      const rule = rand(p.rules);
      const pool = p.items.filter((i) => i.group === rule.group && !i.disabled).map((i) => i.id);
      if (pool.length < rule.count) return p.none ? { picked: [] } : null;
      const picked = pool.sort(() => Math.random() - 0.5).slice(0, rule.count);
      return checkPick(p, picked) ? { picked } : null;
    }
    case 'input': return p.numeric ? { value: p.minValue ?? 1 } : { value: rand(['貓', 'Apple']) };
    case 'form': return { values: p.fields.map(() => rand(['線索甲', 'clueb'])), choice: p.choice ? rand(p.choice.options).id : null };
    default: return null;
  }
}

/**
 * Play a room game with bots. respond(g, seat, panel) may answer a panel itself (return true);
 * otherwise a bot answers. Returns the runtime and every line the narrator said.
 */
async function play(id, n, { roles = {}, opts = {}, seed = 1, respond = () => false, setup: patch } = {}) {
  const engine = ROOM_GAMES[id];
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: NAMES[i] })), scale: 0.0004 });
  const setup = { roles: { ...engine.defaults(n), ...roles }, opts: { ...Object.fromEntries(engine.options.map((o) => [o.id, o.default])), ...opts } };
  patch?.(setup);
  const said = [];
  const say = g.say.bind(g);
  g.say = (text, o) => { if (text) said.push(text.zh); return say(text, o); };
  const seen = new WeakSet();
  let last = Date.now();
  g.onChange = () => {
    last = Date.now();
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || seen.has(p)) continue;
      seen.add(p);
      setTimeout(() => {
        if (g.priv.get(s).panel !== p) return;
        if (respond(g, s, p)) return;
        const a = answer(p);
        if (a) g.action(s, p.id, a);
      }, 1);
    }
  };
  const dog = setInterval(() => { if (Date.now() - last > 120 && !g.pub.timer) { last = Date.now(); g.skip(); } }, 40);
  try {
    await engine.run(g, setup);
  } finally {
    clearInterval(dog);
    setRandom(null);
  }
  return { g, said };
}

test('rotation skips players who left the game', () => {
  const left = new Set([2, 4]);
  const next = rotation([1, 2, 3, 4, 5], { isGone: (s) => left.has(s) });
  const turns = Array.from({ length: 12 }, () => next());
  assert.ok(turns.every((s) => !left.has(s)), turns.join());
  assert.deepEqual(new Set(turns), new Set([1, 3, 5]));
});

test('werewolf: the witch step runs every night while the witch is in the game', async () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { said } = await play('werewolf', 7, { seed, roles: { witch: 1 }, opts: { speak: 0, talk: 1 } });
    const nights = said.filter((x) => x.startsWith('天黑請閉眼')).length;
    const witch = said.filter((x) => x === '女巫請看手機。').length;
    assert.ok(nights > 0);
    assert.equal(witch, nights, `seed ${seed}: ${nights} nights but the witch was called ${witch} times`);
  }
});

test('werewolf: the witch always learns what happened tonight', async () => {
  const told = []; // [panel id, its text]
  for (let seed = 1; seed <= 4; seed++) {
    // The wolves go for the witch, who may not save themselves: the hardest case to explain.
    await play('werewolf', 8, { seed, roles: { witch: 1 }, opts: { speak: 0, talk: 1, selfSave: false },
      respond: (g, s, p) => {
        const witch = g.range().find((x) => g.priv.get(x).card?.title?.zh === '女巫');
        if (p.title?.zh?.includes('今晚殺誰') && p.items.some((i) => i.id === `p${witch}`)) { g.action(s, p.id, { picked: [`p${witch}`] }); return true; }
        if (p.id === 'save' || p.id === 'poison' || /女巫/.test(p.title?.zh || '')) told.push([p.id, [].concat(p.text ?? p.lines ?? []).map((x) => x?.zh).join('')]);
        return false;
      } });
  }
  assert.ok(told.length > 0);
  told.forEach(([id, text], i) => {
    // A poison panel right after the healing question may skip the news: the witch just read it.
    if (id === 'poison' && !text && told[i - 1]?.[0] === 'save') return;
    assert.match(text, /今晚/, `witch panel ${id} without the night's news: ${text}`);
  });
});

test('werewords: each werewolf sees the others on the card', async () => {
  const { g } = await play('werewords', 8, { seed: 2 });
  const wolves = g.range().filter((s) => g.priv.get(s).card?.title?.zh === '狼人');
  assert.equal(wolves.length, 2);
  for (const w of wolves) {
    const body = g.priv.get(w).card.body.map((x) => x?.zh || '').join('');
    const other = wolves.find((x) => x !== w);
    assert.ok(body.includes(`其他狼人：${g.name(other)}`), body);
  }
});

test('werewords: "Correct!" asks the mayor to confirm first', async () => {
  let asked = false;
  let confirmed = false;
  await play('werewords', 5, { seed: 4, respond: (g, s, p) => {
    if (p.id !== 'tok') return false;
    const ids = p.buttons.map((b) => b.id);
    if (ids.includes('correct') && !asked) { asked = true; g.action(s, 'tok', { choice: 'correct' }); return true; }
    if (ids.includes('sure')) { confirmed = true; g.action(s, 'tok', { choice: 'sure' }); return true; }
    return true; // leave the other answer buttons alone
  } });
  assert.ok(asked && confirmed, 'the confirm step appeared');
});

test('deception: the accomplice learns the means and key evidence', async () => {
  const { g } = await play('deception', 6, { seed: 5, roles: { accomplice: 1, witness: 1 } });
  const acc = g.range().find((s) => g.priv.get(s).card?.title?.zh === '幫兇');
  assert.ok(acc);
  const body = g.priv.get(acc).card.body.map((x) => x?.zh || '').join('｜');
  assert.match(body, /兇手選了：.+ \+ .+/, body);
  assert.doesNotMatch(body, /幫兇：/, 'the accomplice is not told they are the accomplice twice');
});

test('one night: a lone Mason is not told about a second Mason card that does not exist', async () => {
  let checked = 0;
  for (let seed = 1; seed <= 20 && checked < 2; seed++) {
    const lines = [];
    await play('one-night', 5, { seed, roles: { mason: 1 }, respond: (g, s, p) => { if (p.title?.zh === '🤝 守夜人') lines.push(...p.lines.map((x) => x.zh)); return false; } });
    if (!lines.length) continue; // the Mason card was in the center this time
    checked++;
    assert.ok(lines.some((x) => x.includes('只有你一位守夜人')), lines.join());
    assert.ok(!lines.some((x) => x.includes('另一張在中間')), lines.join());
  }
  assert.ok(checked > 0, 'a player held the Mason card at least once');
});

test('codenames: a clue that is a word on the board is refused', async () => {
  let tried = 0;
  let refused = 0;
  await play('codenames', 4, { seed: 7, respond: (g, s, p) => {
    if (p.id !== 'clue') return false;
    assert.ok(p.forbid?.length > 0, 'the phone gets the board words to check');
    if (tried < 2) {
      tried++;
      g.action(s, 'clue', { values: [p.forbid[0]], choice: '1' });
      if (g.priv.get(s).panel === p) refused++;
    }
    g.action(s, 'clue', { values: ['zzzz'], choice: '1' });
    return true;
  } });
  assert.ok(tried > 0);
  assert.equal(refused, tried);
  assert.equal(norm('Cat!'), norm('cat'));
});

test('number bomb: the phone is told the allowed range', async () => {
  let ranges = 0;
  await play('number-bomb', 3, { seed: 8, respond: (g, s, p) => {
    if (p.id !== 'n') return false;
    assert.ok(Number.isInteger(p.minValue) && Number.isInteger(p.maxValue) && p.minValue <= p.maxValue, JSON.stringify(p));
    assert.equal(p.max, 4, 'max is still the length of the text box');
    ranges++;
    if (ranges > 3) g.finish();
    return false;
  } });
  assert.ok(ranges > 0);
});

// PeerJS refuses a JSON message of 16300 bytes or more. A long game's backup copy went over
// that, the error left every connection half dead, and phones froze one after another.
test('big messages go out in parts under the PeerJS limit and join back', async () => {
  const { toParts, Joiner } = await import('../js/room/net.js');
  const small = { t: 'act', a: 'g', data: { value: '蘋果' } };
  assert.deepEqual(toParts(small), [small]);
  const log = Array.from({ length: 3000 }, (_, i) => ({ s: i % 7, a: 'g', d: { value: `猜測${i}🐺"\\\n` } }));
  const big = { t: 'backup', room: JSON.stringify({ game: { log } }) };
  const parts = toParts(big);
  assert.ok(parts.length > 1);
  const enc = new TextEncoder();
  for (const p of parts) assert.ok(enc.encode(JSON.stringify(p)).length < 16300, 'each part fits in one message');
  // Parts arrive in order on a reliable channel; also ignore junk and a second message in between.
  const j = new Joiner();
  const other = toParts({ t: 'view', v: { text: '你'.repeat(9000) } });
  let out = [];
  for (const p of [...parts.slice(0, 2), ...other, { t: 'part', id: 'x', i: 5, n: 2, s: '' }, ...parts.slice(2)]) {
    const m = j.take(JSON.parse(JSON.stringify(p))); // through the wire as JSON
    if (m) out.push(m);
  }
  assert.equal(out.length, 2);
  assert.deepEqual(out[1], big);
  assert.equal(out[0].v.text.length, 9000);
  // A part repeated or out of range never yields a message.
  const j2 = new Joiner();
  assert.equal(j2.take({ ...parts[0] }), null);
  assert.equal(j2.take({ ...parts[0] }), null);
  assert.equal(j2.take({ t: 'part', id: 'y', i: 0, n: 100000, s: '{}' }), null);
});

test('codenames: two teammates confirming at the same moment use one guess, not two', async () => {
  let tried = 0;
  const open = (g) => [].concat(g.pub.board).find((b) => b?.kind === 'words').items.filter((i) => i.tone).length;
  await play('codenames', 10, { seed: 3, respond: (g, s, p) => {
    if (p.kind !== 'pick') return false;
    const mate = g.range().find((x) => x !== s && g.priv.get(x).panel?.id === p.id && g.priv.get(x).panel?.kind === 'pick');
    const free = p.items.filter((i) => !i.disabled).map((i) => i.id);
    if (!mate || free.length < 2) return false;
    const before = open(g);
    g.action(s, p.id, { picked: [free[0]] });
    g.action(mate, p.id, { picked: [free[1]] });
    assert.equal(open(g) - before, 1);
    tried++;
    return true;
  } });
  assert.ok(tried > 0);
});

test('just one: only the clue givers who judged in time count', async () => {
  const { said } = await play('just-one', 10, { seed: 4, opts: { cards: 5 }, respond: (g, s, p) => {
    if (p.id === 'guess') { g.action(s, p.id, { value: 'zzz' }); return true; }
    if (p.id !== 'judge') return false;
    if (s <= 2) g.action(s, p.id, { choice: 'yes' }); // everyone else is too slow
    return true;
  } });
  assert.ok(said.includes('答對了！'), said.join(' / '));
  assert.ok(!said.some((x) => x.startsWith('答錯了')));
});

test('avalon: who voted what stays on the board after the vote', async () => {
  let kept = 0;
  await play('avalon', 10, { seed: 5, respond: (g, s, p) => {
    if (p.id === 'm' && [].concat(g.pub.board)[0]?.sub?.some((x) => x.zh?.startsWith('上次投票'))) kept++;
    if (p.kind === 'buttons' && p.title?.zh?.includes('同意這支隊伍')) { g.action(s, p.id, { choice: s <= 7 ? 'yes' : 'no' }); return true; } // a mission always starts
    return false;
  } });
  assert.ok(kept > 0);
});

test('discussion: early voting does not wait for a player who left', async () => {
  const g = new RoomRuntime({ seats: [1, 2, 3].map((seat) => ({ seat, name: NAMES[seat] })), scale: 1, gap: () => 0 });
  const t0 = Date.now();
  const done = discuss(g, 60, { zh: '討論', en: 'Discuss' });
  setTimeout(() => { g.removeSeat(3); g.action(1, 'readyVote', {}); g.action(2, 'readyVote', {}); }, 50);
  await done;
  assert.ok(Date.now() - t0 < 5000);
});

test('truth or dare: a player who left is never picked', async () => {
  const picked = [];
  await play('truth-dare', 4, { seed: 6, respond: (g, s, p) => {
    if (p.id === 'c') { if (g.gone.size) picked.push(s); else g.removeSeat(4); }
    if ((g.pub.round || 0) >= 12) g.finish();
    return false;
  } });
  assert.ok(picked.length > 5);
  assert.ok(!picked.includes(4), picked.join());
});

test('estimation: a year is written without a comma, other big numbers with one', async () => {
  const seen = { year: 0, big: 0 };
  const zh = (x) => (typeof x === 'string' ? x : x?.zh);
  let watched = false;
  await play('estimate', 3, { seed: 7, respond: (g) => {
    if (!watched) {
      watched = true;
      const board = g.board.bind(g);
      g.board = (b) => {
        if (Array.isArray(b) && b[1]?.kind === 'list') {
          if (/哪一年/.test(zh(b[0].title))) { assert.match(zh(b[0].big), /^\d+$/); seen.year++; } else if (/\d,\d/.test(zh(b[0].big))) seen.big++;
        }
        return board(b);
      };
    }
    if ((g.pub.round || 0) >= 40) g.finish();
    return false;
  } });
  assert.ok(seen.year > 0 && seen.big > 0, JSON.stringify(seen));
});

test('wavelength: the reveal lists every guess, closest first, with its points', async () => {
  let checked = 0;
  let k = 0;
  const { g } = await play('wavelength', 10, { seed: 8, respond: (g, s, p) => {
    if (p.id === 'clue') { if ((g.pub.round || 0) >= 3) g.finish(); return false; }
    if (p.id !== 'guess') return false;
    g.action(s, 'guess', { value: (k++ * 17) % 101 });
    return true;
  } });
  const b = [].concat(g.pub.board).find((x) => x.kind === 'dial');
  if (b?.guesses) {
    const off = b.guesses.map((x) => Math.abs(x.value - b.target));
    assert.deepEqual(off, [...off].sort((a, c) => a - c));
    assert.equal(b.guesses.length, 9);
    assert.ok(b.guesses.every((x) => x.name === NAMES[x.seat - 1] && Number.isInteger(x.pts)));
    checked++;
  }
  assert.ok(checked > 0);
});
