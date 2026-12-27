// Room games played by random bots on the host runtime (no network, no DOM).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { RoomRuntime, checkPick, ABORT } from '../js/room/runtime.js';
import onuw, { onuwPersonal } from '../js/room/games/onuw.js';
import cheese, { cheesePersonal } from '../js/room/games/cheese.js';
import { tally } from '../js/room/games/common.js';

const rand = (a) => a[Math.floor(Math.random() * a.length)];

/** Every text object reachable from a value must have both languages and no broken values. */
function checkTexts(value, where) {
  const seen = new Set();
  const walk = (v, path) => {
    if (v == null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if ('zh' in v || 'en' in v) {
      assert.ok(typeof v.zh === 'string' && typeof v.en === 'string' && v.zh && v.en, `${where}${path}: ${JSON.stringify(v)}`);
      assert.doesNotMatch(v.zh + v.en, /undefined|NaN|\[object|null/, `${where}${path}: ${JSON.stringify(v)}`);
      assert.doesNotMatch(v.zh, /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個/, `${where}${path} Cantonese: ${v.zh}`);
      return;
    }
    for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(value, '');
}

/** Bots answer whatever panel they see, after a short random delay. */
function play(game, n, setup, { scale = 0.0004, idle = 0.15 } = {}) {
  const names = ['阿明', '小美', 'Ken', '阿玲', '大雄', 'Joyce', 'Sam', '阿珍', 'Leo', 'Mia'];
  const seats = Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: names[i] }));
  const g = new RoomRuntime({ seats, scale });
  const handled = new WeakSet();
  const actions = [];
  g.onChange = () => {
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!p || handled.has(p)) continue;
      handled.add(p);
      // Sometimes a player does nothing (but steps with no time limit need everyone).
      if (Math.random() < idle && !(p.kind === 'card' || p.id === 'hour')) continue;
      setTimeout(() => {
        if (g.priv.get(s).panel !== p) return;
        if (p.kind === 'card' && p.id) { g.action(s, p.id); actions.push([s, p.id]); }
        if (p.kind === 'buttons') { const b = rand(p.buttons); g.action(s, p.id, { choice: b.id }); actions.push([s, p.id, b.id]); }
        if (p.kind === 'pick') {
          let picked = [];
          if (!(p.none && Math.random() < 0.2)) {
            const rule = rand(p.rules);
            const pool = p.items.filter((i) => i.group === rule.group).map((i) => i.id);
            picked = pool.sort(() => Math.random() - 0.5).slice(0, rule.count);
          }
          assert.ok(checkPick(p, picked) || !picked.length, `bot made a bad pick ${picked}`);
          g.action(s, p.id, { picked });
          actions.push([s, p.id, picked]);
        }
      }, Math.random() * 3);
    }
  };
  return { g, actions, done: game.run(g, setup) };
}

async function finish(play, ms = 20000) {
  let timer;
  const t = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('room game did not finish')), ms); });
  try { await Promise.race([play.done, t]); } finally { clearTimeout(timer); }
}

test('room: one night plays to the end with every player count', async () => {
  for (let n = onuw.min; n <= onuw.max; n++) {
    for (let round = 0; round < 3; round++) {
      const setup = { roles: onuw.defaults(n), opts: { nightSec: 15, talk: 5 } };
      assert.deepEqual(onuw.check(setup, n).errors, [], `n=${n}`);
      const p = play(onuw, n, setup);
      await finish(p);
      const { g } = p;
      assert.ok(g.pub.reveal, 'reveal shown');
      assert.equal(g.pub.reveal.rows.length, n);
      for (const s of g.range()) assert.ok(['win', 'lose'].includes(g.priv.get(s).outcome), `outcome for ${s}`);
      checkTexts(g.pub, `onuw n=${n} pub`);
      for (const s of g.range()) checkTexts(g.priv.get(s), `onuw n=${n} seat ${s}`);
      // Cards are only swapped, never lost.
      const deck = onuw.deck(setup).sort();
      const shown = [...g.pub.reveal.rows.map((r) => r.main.en), ...g.pub.reveal.center.map((c) => c.en)];
      assert.equal(shown.length, deck.length);
    }
  }
});

test('room: cheese thief plays to the end with every player count', async () => {
  for (let n = cheese.min; n <= cheese.max; n++) {
    for (const fall of [false, true]) {
      for (let round = 0; round < 3; round++) {
        const setup = { roles: {}, opts: { hourSec: 12, talk: 3, fall } };
        const p = play(cheese, n, setup);
        await finish(p);
        const { g } = p;
        assert.ok(g.pub.reveal, 'reveal shown');
        assert.ok(['good', 'evil', 'neutral'].includes(g.result));
        const thieves = g.pub.reveal.rows.filter((r) => r.main.en.includes('Cheese Thief'));
        assert.equal(thieves.length, 1, 'exactly one thief');
        const mice = g.pub.reveal.rows.filter((r) => r.main.en.includes('Fall Mouse'));
        assert.equal(mice.length, fall && n >= 6 ? 1 : 0, `Fall Mouse n=${n} ticked=${fall}`);
        const told = /Fall Mouse is in this game/;
        assert.equal(told.test(cheese.check(setup, n).summary.en), mice.length === 1, 'the lobby says whether it is in');
        if (mice[0]?.main.en.includes('(Follower)')) assert.match(JSON.stringify(g.priv.get(mice[0].seat).card), /still the Fall Mouse/);
        const followers = g.pub.reveal.rows.filter((r) => r.main.en.includes('(Follower)')).length;
        if (n >= 6) assert.equal(followers, n === 6 ? 1 : n <= 9 ? 2 : 3, `followers n=${n}`);
        if (n === 4) assert.equal(followers, 0);
        // The thief's own note says they stole the cheese.
        const thiefSeat = thieves[0].seat;
        assert.ok(g.priv.get(thiefSeat).notes.some((x) => x.en.includes('stole the cheese')), 'thief stole');
        checkTexts(g.pub, `cheese n=${n} pub`);
        for (const s of g.range()) checkTexts(g.priv.get(s), `cheese n=${n} seat ${s}`);
      }
    }
  }
});

test('room: cheese thief tells every witness and every player whether they became a Follower', async () => {
  const titles = (g) => {
    const seen = new Map(g.range().map((s) => [s, []]));
    const prev = g.onChange;
    g.onChange = () => {
      prev();
      for (const s of g.range()) {
        const t = g.priv.get(s).panel?.title?.en;
        const list = seen.get(s);
        if (t && list[list.length - 1] !== t) list.push(t);
      }
    };
    return seen;
  };
  const followersOf = (g) => g.pub.reveal.rows.filter((r) => r.main.en.includes('(Follower)')).map((r) => r.seat);
  // 5 players with real (random) dice: play until several players see the steal, once with the thief picking and once timing out.
  for (const idle of [0, 1]) {
    let multi = 0;
    for (let round = 0; round < 80 && multi < 2; round++) {
      const p = play(cheese, 5, { roles: {}, opts: { hourSec: 12, talk: 3, fall: false, spread: false } }, { idle });
      const seen = titles(p.g);
      await finish(p);
      const fs = followersOf(p.g);
      for (const f of fs) assert.ok(seen.get(f).includes('🤝 You are now a Follower!'), `the Follower is told: ${seen.get(f)}`);
      const waited = p.g.range().filter((s) => seen.get(s).includes('⏳ The thief is picking a Follower'));
      if (!waited.length) continue;
      multi++;
      assert.equal(fs.length, 1, 'one Follower is picked');
      for (const s of waited) {
        const last = seen.get(s).filter((t) => /Follower!|not picked/.test(t));
        assert.equal(last.length, 1, `seat ${s} learns the result: ${seen.get(s)}`);
        assert.equal(last[0], fs.includes(s) ? '🤝 You are now a Follower!' : '😴 You were not picked');
      }
    }
    assert.ok(multi > 0, 'saw a steal with several witnesses');
  }
  // 6–8 players, or 5 with different hours: every phone answers at the same time, so the Followers know they were picked.
  for (let n = 5; n <= 8; n++) {
    const p = play(cheese, n, { roles: {}, opts: { hourSec: 12, talk: 3, fall: false } });
    const seen = titles(p.g);
    await finish(p);
    const fs = followersOf(p.g);
    const thief = p.g.pub.reveal.rows.find((r) => r.main.en.includes('Cheese Thief')).seat;
    for (const s of p.g.range()) {
      const want = fs.includes(s) ? '🤝 You were picked as a Follower!' : s === thief ? '🤝 Your Followers' : '😴 You were not picked';
      assert.ok(seen.get(s).includes(want), `n=${n} seat ${s} sees "${want}": ${seen.get(s)}`);
    }
  }
});

test('room: one night personal results follow the winner', () => {
  assert.equal(onuwPersonal('seer', 'wolfDied', false), true);
  assert.equal(onuwPersonal('werewolf', 'wolfDied', true), false);
  assert.equal(onuwPersonal('tanner', 'wolfAndTanner', true), true);
  assert.equal(onuwPersonal('tanner', 'wolfDied', false), false);
  assert.equal(onuwPersonal('minion', 'wolvesLive', false), true);
  assert.equal(onuwPersonal('villager', 'tanner', false), false);
  assert.equal(onuwPersonal('tanner', 'noWolvesNoDeath', false), false);
  assert.equal(onuwPersonal('minion', 'minion', false), true);
  assert.equal(cheesePersonal('sleepy', false, 'good'), true);
  assert.equal(cheesePersonal('sleepy', true, 'good'), false);
  assert.equal(cheesePersonal('sleepy', true, 'evil'), true);
  assert.equal(cheesePersonal('fall', false, 'neutral'), true);
  assert.equal(cheesePersonal('thief', false, 'neutral'), false);
});

test('room: vote tally', () => {
  const v = new Map([[1, 2], [2, 3], [3, 2], [4, 3]]);
  assert.deepEqual(tally(v, [1, 2, 3, 4]).top, [2, 3]);
  assert.equal(tally(v, [1, 2, 3, 4]).max, 2);
  assert.deepEqual(tally(new Map(), [1, 2, 3]).top, []);
});

test('room: pick rules reject bad selections', () => {
  const p = { kind: 'pick', items: [{ id: 'p1', group: 'p' }, { id: 'p2', group: 'p' }, { id: 'c0', group: 'c' }, { id: 'c1', group: 'c' }], rules: [{ group: 'p', count: 1 }, { group: 'c', count: 2 }], none: null };
  assert.equal(checkPick(p, ['p1']), 'p');
  assert.equal(checkPick(p, ['c0', 'c1']), 'c');
  assert.equal(checkPick(p, ['c0']), null);
  assert.equal(checkPick(p, ['p1', 'p2']), null);
  assert.equal(checkPick(p, ['p1', 'c0']), null);
  assert.equal(checkPick(p, ['p9']), null);
  assert.equal(checkPick(p, []), null);
  assert.equal(checkPick({ ...p, none: { zh: '不', en: 'No' } }, []), 'none');
});

test('room: pause stops the clock and abort ends the game', async () => {
  const g = new RoomRuntime({ seats: [{ seat: 1, name: 'A' }], scale: 0.01 });
  const t0 = Date.now();
  const run = g.timer(10); // 100 ms
  setTimeout(() => g.pause(), 20);
  setTimeout(() => g.resume(), 220);
  await run;
  assert.ok(Date.now() - t0 >= 280, 'paused time is not counted');
  const r2 = g.timer(1000).catch((e) => e);
  setTimeout(() => g.abort(), 10);
  assert.equal(await r2, ABORT);
});

test('room source files are standard written Chinese', () => {
  const dir = new URL('../js/room/', import.meta.url);
  const files = ['net.js', 'runtime.js', 'host.js', 'ui.js', 'games/common.js', 'games/onuw.js', 'games/cheese.js'];
  for (const f of files) {
    let src;
    try { src = readFileSync(new URL(f, dir), 'utf8'); } catch { continue; }
    const zh = [...src.matchAll(/tx\(\s*(['`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]).join('\n');
    assert.doesNotMatch(zh, /[唔冇嘅咗揀睇嚟佢喺啲嘢俾畀晒攞]|而家|邊個|望開/, `${f} has Cantonese`);
  }
  assert.ok(readdirSync(new URL('games/', dir)).length >= 3);
});
