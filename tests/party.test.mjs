// Party-night features: room word pack, role rotation, awards, computer players,
// dropping and removing players, the big screen, and resuming after a reload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomHost, cleanWords, rotateSeats } from '../js/room/host.js';
import { RoomRuntime, actionable } from '../js/room/runtime.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { withPack, packWords, packPairs } from '../js/room/games/common.js';
import { addGame, computeAwards, awardLine } from '../js/room/awards.js';
import { botAnswer, botTurns } from '../js/room/bots.js';
import { pinFromText } from '../js/qrscan.js';
import { setRandom, seededRandom } from '../js/util.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('room words are trimmed, de-duplicated and capped', () => {
  const out = cleanWords(['  火鍋 ', '火鍋', 'Cola', 'cola', '', null, 'x'.repeat(60), ...Array.from({ length: 400 }, (_, i) => `w${i}`)]);
  assert.equal(out[0], '火鍋');
  assert.equal(out.filter((w) => w.toLowerCase() === 'cola').length, 1);
  assert.equal(out[2].length, 40);
  assert.equal(out.length, 300);
});

test('word pack helpers: single words, pairs and how they mix with the built-in list', () => {
  const setup = { custom: ['蘋果', '可樂/雪碧', '貓，狗'] };
  assert.deepEqual(packWords(setup).map((w) => w[0]), ['蘋果', '可樂', '雪碧', '貓', '狗']);
  assert.deepEqual(packPairs(setup).map((p) => p[0]), [['可樂', '雪碧'], ['貓', '狗']]);
  const base = ['a', 'b'];
  assert.deepEqual(withPack(base, ['x'], 'builtin'), base);
  assert.deepEqual(withPack(base, ['x'], 'mix'), ['a', 'b', 'x']);
  assert.deepEqual(withPack(base, ['x', 'y'], 'custom', 2), ['x', 'y']);
  assert.deepEqual(withPack(base, ['x'], 'custom', 2), ['a', 'b', 'x'], 'too few room words: fall back to mixing');
});

test('every word game offers the room word list option', () => {
  for (const id of ['undercover', 'insider', 'werewords', 'just-one', 'codenames', 'draw-guess', 'charades']) {
    const e = ROOM_GAMES[id];
    if (!e) continue;
    assert.ok(e.options.some((o) => o.pack), `${id} has no word list option`);
  }
});

test('role rotation gives the bad-guy seat to someone who was not the bad guy last time', () => {
  const players = ['A', 'B', 'C', 'D', 'E'].map((pid) => ({ pid, name: pid }));
  const cards = [{ team: 'evil', title: { zh: '狼' } }, ...Array.from({ length: 4 }, () => ({ team: 'good', title: { zh: '村民' } }))];
  for (let i = 0; i < 50; i++) {
    const order = rotateSeats(players, cards, (pid) => (pid === 'A' ? 4 : pid === 'B' ? 1 : 0));
    assert.deepEqual([...order].map((p) => p.pid).sort(), ['A', 'B', 'C', 'D', 'E'], 'everyone keeps exactly one seat');
    assert.ok(!['A', 'B'].includes(order[0].pid), 'last game\'s villain does not get the evil card again');
  }
});

test('awards: winners, villains and ties', () => {
  const t = (games) => { const x = { games: 0, wins: 0, pts: 0 }; for (const g of games) addGame(x, g); return x; };
  const list = [
    { name: 'Ann', ...t([{ win: true, team: 'evil', role: { title: { zh: '狼人', en: 'Werewolf' }, emoji: '🐺' } }, { win: true, team: 'good', role: { title: { zh: '預言家', en: 'Seer' }, emoji: '🔮' } }]) },
    { name: 'Bo', ...t([{ win: false, team: 'good', role: { title: { zh: '村民', en: 'Villager' }, emoji: '🧑' } }, { win: true, team: 'evil', role: { title: { zh: '狼人', en: 'Werewolf' }, emoji: '🐺' } }]) },
    { name: 'Cy', ...t([{ win: false, team: 'good' }, { win: false, team: 'good' }]) },
  ];
  const { awards } = computeAwards(list);
  const byId = Object.fromEntries(awards.map((a) => [a.id, a]));
  assert.deepEqual(byId.wins.names, ['Ann']);
  assert.ok(byId.evil.names.includes('Ann') && byId.evil.names.includes('Bo'));
  assert.match(awardLine(byId.wins).zh, /Ann/);
  // Everyone equal: no award for that.
  const tie = computeAwards([{ name: 'X', ...t([{ win: true }]) }, { name: 'Y', ...t([{ win: true }]) }]);
  assert.ok(!tie.awards.some((a) => a.id === 'wins'));
});

test('scanned QR codes: invite links and plain PINs', () => {
  assert.equal(pinFromText('https://example.com/boardgame-mc/#/join/4821'), '4821');
  assert.equal(pinFromText('https://example.com/#/tv/0042'), '0042');
  assert.equal(pinFromText(' 1234 '), '1234');
  assert.equal(pinFromText('https://example.com/'), null);
  assert.equal(pinFromText('12345'), null);
});

// ---------- computer players ----------
async function botGame(engine, n, seed) {
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: `B${i + 1}` })), scale: 0.0004 });
  const seen = new WeakSet();
  let last = Date.now();
  g.onChange = () => {
    last = Date.now();
    if (engine.endless && (g.pub.round || 0) >= 2 && !g.wantsFinish) setTimeout(() => g.finish(), 0);
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!actionable(p) || seen.has(p)) continue;
      seen.add(p);
      for (let i = 0; i < botTurns(p); i++) {
        setTimeout(() => {
          if (g.priv.get(s).panel !== p) return;
          // What the computer player's own phone shows: its seat, the players and its private view.
          const view = { seat: s, players: g.range().map((x) => ({ seat: x, name: g.name(x) })), priv: g.priv.get(s) };
          const a = botAnswer(p, i, view);
          if (a) g.action(s, p.id, a);
        }, 1 + i * 2 + Math.random() * 3);
      }
    }
  };
  // Like the tutorial's Skip button: nudge phases that wait for something bots do not do.
  const dog = setInterval(() => { if (Date.now() - last > 150 && !g.pub.timer) { last = Date.now(); g.skip(); } }, 50);
  const setup = { roles: engine.defaults(n), opts: Object.fromEntries(engine.options.map((o) => [o.id, o.default])), custom: [] };
  try {
    await Promise.race([engine.run(g, setup), sleep(20000).then(() => { throw new Error('timed out'); })]);
  } finally {
    clearInterval(dog);
    g.abort();
    setRandom(null);
  }
  return g;
}

for (const [id, engine] of Object.entries(ROOM_GAMES)) {
  test(`computer players can finish ${id}`, async () => {
    const n = Math.min(engine.max, Math.max(engine.min, engine.roles.length ? 5 : 4));
    const g = await botGame(engine, n, 1234 + id.length);
    assert.ok(g.pub.reveal || g.result !== undefined || engine.endless, `${id} ended without a result`);
  });
}

// ---------- the host with a pretend network ----------
class FakeNet {
  constructor(events) { this.events = events; this.online = new Set(); this.inbox = new Map(); }
  async open() {}
  isOnline(pid) { return this.online.has(pid); }
  send(pid, msg) { if (!this.online.has(pid)) return false; (this.inbox.get(pid) || this.inbox.set(pid, []).get(pid)).push(msg); return true; }
  drop(pid) { this.online.delete(pid); }
  close() {}
  last(pid, t = 'view') { return (this.inbox.get(pid) || []).filter((m) => m.t === t).at(-1); }
}

function makeHost(gameId, extra = {}, hostPid = 'h') {
  let net = null;
  const spoken = [];
  const views = [];
  const host = new RoomHost({
    engine: ROOM_GAMES[gameId], hostPid, hostName: hostPid === 'h' ? 'Host' : hostPid,
    speech: { speak: async (t) => { spoken.push(t); }, cancel() {}, narrate: (x) => x.zh, gap: () => 0, voice: () => ({ voiceLang: 'yue', rate: 2, pitch: 0.6, mood: 'horror', music: true }) },
    onView: (v) => views.push(v), scale: 0.0005, persist: false,
    makeNet: (pin, events) => (net = new FakeNet(events)),
    ...extra,
  });
  return { host, net: () => net, spoken, views };
}

async function join(host, net, pids) {
  for (const pid of pids) { net.online.add(pid); host.onMessage(pid, { t: 'hello', name: pid }); }
  await sleep(50);
}

test('host: players add words to the room pack; the game switches to mixing them in', async () => {
  const { host, net } = makeHost('undercover');
  await host.open(null);
  await join(host, net(), ['p1', 'p2', 'p3', 'p4']);
  host.onMessage('p1', { t: 'word', word: '可樂/雪碧' });
  host.onMessage('p2', { t: 'word', word: '可樂/雪碧' });
  await sleep(50);
  assert.deepEqual(host.words, ['可樂/雪碧']);
  const opt = ROOM_GAMES.undercover.options.find((o) => o.pack);
  assert.equal(host.setup.opts[opt.id], 'mix');
  const pv = net().last('p1').v;
  assert.equal(pv.words.count, 1);
  assert.equal(pv.words.list, null, 'players do not see the word list');
  host.close();
});

test('host: a player who leaves mid-game is skipped and the game still ends', async () => {
  const { host, net } = makeHost('undercover');
  await host.open(null);
  await join(host, net(), ['p1', 'p2', 'p3', 'p4', 'p5']);
  host.autoSkip = true;
  const run = host.startGame();
  await sleep(30);
  const seat = host.seatOf.get('p3');
  host.kick('p3');
  assert.ok(host.rt.isGone(seat));
  assert.equal(net().last('p3').v.stage, 'removed');
  // Everyone else answers whatever they are asked; the host phone too.
  const timer = setInterval(() => {
    if (!host.rt) return;
    for (const [pid, s] of host.seatOf) {
      const p = host.rt.priv.get(s)?.panel;
      if (actionable(p)) host.act(pid, p.id, botAnswer(p) || {});
    }
    if (!host.rt.pub.timer) host.skip();
  }, 20);
  await Promise.race([run, sleep(15000)]);
  clearInterval(timer);
  assert.equal(host.stage, 'end');
  assert.ok(!(seat in (host.totals.p3 || {})) && !host.totals.p3, 'no stats for someone who left');
  host.close();
});

test('host: offline players are skipped automatically after a grace period', async () => {
  const { host, net } = makeHost('undercover', { scale: 0.001 });
  await host.open(null);
  await join(host, net(), ['p1', 'p2', 'p3', 'p4']);
  host.startGame();
  await sleep(40);
  net().online.delete('p2');
  const seat = host.seatOf.get('p2');
  for (let i = 0; i < 40 && !host.rt.absent(seat); i++) {
    if (!actionable(host.rt.priv.get(seat).panel)) { await sleep(25); continue; }
    host.watchOffline();
    await sleep(25);
  }
  assert.ok(host.rt.absent(seat) || !actionable(host.rt.priv.get(seat).panel));
  assert.ok(host.offlineFor('p2') >= 0);
  host.close();
});

test('host: a player who comes back on another phone gets their seat back', async () => {
  const { host, net } = makeHost('undercover');
  await host.open(null);
  try {
    await join(host, net(), ['p1', 'p2', 'p3', 'p4']);
    host.startGame();
    await sleep(40);
    const seat = host.seatOf.get('p2');
    const card = host.rt.priv.get(seat).card;
    net().online.delete('p2');
    // Same person, new browser: a new player id that joins mid-game without a seat.
    await join(host, net(), ['p2-new']);
    assert.equal(net().last('p2-new').v.seat, null);
    assert.deepEqual(host.unseated().map((p) => p.pid), ['p2-new']);
    assert.equal(host.giveSeat('p1', 'p2-new'), false, 'not the seat of a player who is still online');
    assert.equal(host.giveSeat('p2', 'p3'), false, 'only to a player without a seat');
    assert.ok(host.giveSeat('p2', 'p2-new'));
    await sleep(50);
    const v = net().last('p2-new').v;
    assert.equal(v.seat, seat);
    assert.deepEqual(v.priv.card, card, 'the new phone sees the old phone\'s card');
    assert.equal(host.players.filter((p) => p.name === 'p2').length, 1, 'keeps the old name, no extra player');
    assert.ok(!host.players.some((p) => p.pid === 'p2'));
    assert.equal(host.seatOf.has('p2'), false);
    assert.equal(host.snapshot().game.seats.find(([, s]) => s === seat)[0], 'p2-new', 'saved for a reload');
    assert.equal(host.giveSeat('p2', 'p2-new'), false);
  } finally { host.close(); }
});

test('host: the big screen gets the public view and reads the narration', async () => {
  const { host, net, spoken } = makeHost('undercover');
  await host.open(null);
  await join(host, net(), ['p1', 'p2', 'p3']);
  net().online.add('tv-1');
  host.onMessage('tv-1', { t: 'hello', tv: true });
  host.setFlag('tvVoice', true);
  await sleep(50);
  const tv = net().last('tv-1').v;
  assert.equal(tv.tv, true);
  assert.equal(tv.music.mood, 'horror');
  assert.ok(!tv.players.some((p) => p.me));
  host.startGame();
  await sleep(60);
  const say = net().last('tv-1', 'say');
  assert.ok(say && say.text, 'the TV was asked to speak');
  assert.equal(say.pitch, 0.6);
  assert.equal(spoken.length, 0, 'the host phone stays quiet while the TV narrates');
  const played = host.rt.priv;
  assert.ok(played, 'game running');
  assert.equal(net().last('tv-1').v.priv, null, 'no secrets on the big screen');
  host.onMessage('tv-1', { t: 'said', id: say.id });
  host.close();
});

test('host: a reloaded host rebuilds the game from the saved log', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    const a = makeHost('undercover', { persist: true });
    await a.host.open(null);
    await join(a.host, a.net(), ['p1', 'p2', 'p3', 'p4']);
    a.host.startGame();
    await sleep(40);
    // Everyone looks at their card.
    for (const [pid, s] of a.host.seatOf) { const p = a.host.rt.priv.get(s).panel; if (p?.kind === 'card') a.host.act(pid, p.id, {}); }
    await sleep(80);
    a.host.save();
    const before = JSON.stringify([...a.host.seatOf].map(([, s]) => a.host.rt.priv.get(s).card));
    const k = a.host.rt.k;
    a.host.rt.abort();
    clearInterval(a.host.monitor);

    const { loadSavedRoom } = await import('../js/room/host.js');
    const saved = loadSavedRoom('undercover');
    assert.ok(saved?.game, 'the game was saved');
    const b = makeHost('undercover', { persist: true });
    await b.host.open(saved);
    await sleep(120);
    assert.equal(b.host.stage, 'play');
    assert.ok(b.host.rt.paused, 'waits for the host to tap resume');
    assert.ok(b.host.rt.k >= k);
    assert.equal(JSON.stringify([...b.host.seatOf].map(([, s]) => b.host.rt.priv.get(s).card)), before, 'same cards for the same people');
    assert.equal(b.views.at(-1).resumed, true);
    b.host.close();
  } finally {
    delete globalThis.localStorage;
  }
});

test('a game where the only bad guy leaves still ends (no endless vote loop)', async () => {
  const engine = ROOM_GAMES.undercover;
  for (let seed = 1; seed <= 6; seed++) {
    setRandom(seededRandom(seed));
    const g = new RoomRuntime({ seats: Array.from({ length: 5 }, (_, i) => ({ seat: i + 1, name: `P${i + 1}` })), scale: 0.0004 });
    let removed = false;
    g.onChange = () => {
      if (!removed) {
        const bad = g.range().find((s) => g.priv.get(s).card?.team === 'evil');
        if (bad) { removed = true; setTimeout(() => g.removeSeat(bad), 0); }
      }
      for (const s of g.range()) {
        const p = g.priv.get(s).panel;
        if (actionable(p)) setTimeout(() => { if (g.priv.get(s).panel === p) g.action(s, p.id, botAnswer(p) || {}); }, 1);
      }
    };
    const setup = { roles: engine.defaults(5), opts: Object.fromEntries(engine.options.map((o) => [o.id, o.default])), custom: [] };
    await Promise.race([engine.run(g, setup), sleep(8000).then(() => { throw new Error('never ended'); })]);
    g.abort();
    setRandom(null);
    assert.ok(g.pub.reveal, 'reached the reveal');
  }
});

// ---------- Undercover tie-break ----------
async function runTieBreak(voteFor, seed = 7, n = 5) {
  const { tieBreak } = await import('../js/room/games/wordgames.js');
  setRandom(seededRandom(seed));
  const g = new RoomRuntime({ seats: Array.from({ length: n }, (_, i) => ({ seat: i + 1, name: `P${i + 1}` })), scale: 0.0004 });
  const spoke = [];
  const votes = [];
  g.onChange = () => {
    for (const s of g.range()) {
      const p = g.priv.get(s).panel;
      if (!actionable(p)) continue;
      if (p.id === 'turnDone') { spoke.push(s); setTimeout(() => g.action(s, 'turnDone', { choice: 'done' }), 1); }
      if (p.id === 'vote') {
        votes.push(p.items.map((i) => i.id));
        setTimeout(() => { if (g.priv.get(s).panel === p) g.action(s, 'vote', { picked: [`p${voteFor(s)}`] }); }, 1);
      }
    }
  };
  try {
    const out = await Promise.race([tieBreak(g, [2, 4], 1), sleep(5000).then(() => { throw new Error('stuck'); })]);
    return { out, spoke: [...new Set(spoke)], votes };
  } finally { g.abort(); setRandom(null); }
}

test('undercover tie-break: only the tied players speak, and the re-vote is between them', async () => {
  const { out, spoke, votes } = await runTieBreak((s) => (s === 4 ? 2 : 4));
  assert.deepEqual(spoke.sort(), [2, 4]);
  assert.ok(votes.length && votes.every((ids) => ids.every((id) => id === 'p2' || id === 'p4')), 'only tied players can be voted for');
  assert.equal(out, 4);
});

test('undercover tie-break: still tied after the re-vote draws one of them at random (same seed, same pick)', async () => {
  const split = (s) => (s === 2 || s === 3 ? 4 : 2); // four players: 2 and 4 get two votes each
  const a = await runTieBreak(split, 11, 4);
  const b = await runTieBreak(split, 11, 4);
  assert.ok([2, 4].includes(a.out));
  assert.equal(a.out, b.out);
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) seen.add((await runTieBreak(split, seed, 4)).out);
  assert.deepEqual([...seen].sort(), [2, 4], 'both tied players can be drawn');
});

test('Hong Kong theme: every list has enough words and the rooms offer it', async () => {
  const { themed, wordPool, HK_TOPICS } = await import('../js/games/words.js');
  const hk = themed('hk');
  assert.ok(hk.pairs.length >= 20 && hk.places.length >= 12 && hk.topics.length >= 4 && hk.actions.length >= 8);
  for (const t of HK_TOPICS) assert.equal(t.words.length, 16, t.name[0]);
  assert.ok(wordPool('hk').length >= 25, 'enough for a Codenames board');
  assert.ok(themed('all').pairs.length > hk.pairs.length, 'the normal mix includes the Hong Kong lists');
  for (const id of ['undercover', 'spyfall', 'chameleon', 'insider', 'werewords', 'just-one', 'fake-artist', 'codenames', 'charades', 'draw-guess']) {
    assert.ok(ROOM_GAMES[id].options.some((o) => o.id === 'theme'), `${id} offers the theme`);
  }
});

for (const id of ['undercover', 'spyfall', 'codenames', 'chameleon']) {
  test(`computer players can finish ${id} with the Hong Kong theme`, async () => {
    const engine = ROOM_GAMES[id];
    const orig = engine.options.find((o) => o.id === 'theme');
    const saved = orig.default;
    orig.default = 'hk';
    try {
      const g = await botGame(engine, 5, 99);
      assert.ok(g.pub.reveal || g.result !== undefined);
    } finally { orig.default = saved; }
  });
}

test('result picture: long text wraps to the width, Chinese or English', async () => {
  const { wrap } = await import('../js/shareimg.js');
  const measure = (s) => [...s].length * 10; // 10px per character
  const zh = wrap(measure, '所有臥底已經出局，平民勝利！大家都很厲害', 100);
  assert.ok(zh.every((l) => measure(l) <= 100) && zh.join('') === '所有臥底已經出局，平民勝利！大家都很厲害');
  const en = wrap(measure, 'The civilians win because every undercover player is out', 120);
  assert.ok(en.every((l) => measure(l) <= 120), en.join('|'));
  assert.equal(en.join(' '), 'The civilians win because every undercover player is out');
  assert.deepEqual(wrap(measure, 'a\nb', 100), ['a', 'b']);
});

// ---------- a backup phone takes over from a lost host ----------
test('host: the first player online keeps a copy of the room and knows the backup PIN', async () => {
  const a = makeHost('undercover');
  await a.host.open(null);
  const net = a.net();
  await join(a.host, net, ['p1', 'p2', 'p3', 'p4']);
  a.host.save();
  await sleep(60);
  assert.ok(/^\d{4}$/.test(a.host.backupPin) && a.host.backupPin !== a.host.pin);
  const copy = JSON.parse(net.last('p1', 'backup').room);
  assert.equal(copy.backupPin, a.host.backupPin);
  assert.equal(copy.hostPid, 'h');
  assert.equal(copy.players.length, 5);
  assert.equal(net.last('p2', 'backup'), undefined, 'only the backup gets the copy');
  const v1 = net.last('p1').v;
  const v2 = net.last('p2').v;
  assert.deepEqual(v1.handoff, { pin: a.host.backupPin, name: 'p1', me: true });
  assert.deepEqual(v2.handoff, { pin: a.host.backupPin, name: 'p1', me: false });
  // The backup drops: the next one online takes the copy.
  net.drop('p1');
  net.events.onLeave('p1');
  await sleep(1200);
  assert.ok(net.last('p2', 'backup'), 'p2 is the backup now');
  assert.equal(net.last('p2').v.handoff.me, true);
  a.host.close();
});

test('host: the backup phone takes over mid-game, on the backup PIN, with the same cards', async () => {
  const a = makeHost('undercover');
  await a.host.open(null);
  const net = a.net();
  await join(a.host, net, ['p1', 'p2', 'p3', 'p4']);
  a.host.startGame();
  await sleep(40);
  for (const [pid, s] of a.host.seatOf) { const p = a.host.rt.priv.get(s).panel; if (p?.kind === 'card') a.host.act(pid, p.id, {}); }
  await sleep(80);
  a.host.save();
  await sleep(20);
  const cards = new Map([...a.host.seatOf].map(([pid, s]) => [pid, JSON.stringify(a.host.rt.priv.get(s).card)]));
  const room = JSON.parse(net.last('p1', 'backup').room);
  const k = room.game.k; // where the copy was taken
  // The host's phone dies.
  a.host.rt.abort();
  clearInterval(a.host.monitor);

  // What adoptRoom() saves on the backup phone.
  const saved = { ...room, pin: room.backupPin, backupPin: null, t: Date.now() };
  const b = makeHost('undercover', {}, 'p1');
  await b.host.open(saved);
  await sleep(150);
  assert.equal(b.host.pin, room.backupPin, 'reopened on the backup PIN');
  assert.ok(b.host.backupPin && b.host.backupPin !== b.host.pin, 'and picked a new backup PIN');
  assert.equal(b.host.stage, 'play');
  assert.ok(b.host.rt.paused, 'waits for the new host to tap resume');
  assert.ok(b.host.rt.k >= k);
  for (const [pid, s] of b.host.seatOf) assert.equal(JSON.stringify(b.host.rt.priv.get(s).card), cards.get(pid), `${pid} keeps their card`);
  assert.equal(b.views.at(-1).tookOverFrom, 'Host');
  assert.ok(b.views.at(-1).priv, 'the new host still has their own seat');
  assert.ok(b.host.players.some((p) => p.pid === 'h'), 'the old host keeps their seat (skipped while away)');
  // The others reconnect to the new PIN and carry on.
  const nb = b.net();
  await join(b.host, nb, ['p2', 'p3', 'p4']);
  assert.equal(nb.last('p2').v.stage, 'play');
  assert.equal(nb.last('p2').v.seat, a.host.seatOf.get('p2'));
  b.host.resume();
  await sleep(50);
  assert.equal(b.host.rt.paused, false);
  b.host.close();
});

test('host: a narrator-only host who is lost is dropped from the list after a takeover', async () => {
  const a = makeHost('undercover');
  await a.host.open(null);
  a.host.setHostPlays(false);
  await join(a.host, a.net(), ['p1', 'p2', 'p3', 'p4']);
  a.host.save();
  await sleep(30);
  const room = JSON.parse(a.net().last('p1', 'backup').room);
  a.host.close();
  const b = makeHost('undercover', {}, 'p1');
  await b.host.open({ ...room, pin: room.backupPin, backupPin: null, t: Date.now() });
  assert.deepEqual(b.host.players.map((p) => p.pid), ['p1', 'p2', 'p3', 'p4']);
  assert.equal(b.host.hostPlays, true);
  assert.equal(b.host.stage, 'lobby');
  b.host.close();
});

test('host: a saved setup sets the options, and its cards wait until enough players have joined', async () => {
  const { host, net } = makeHost('werewolf');
  await host.open(null);
  await join(host, net(), ['p1', 'p2', 'p3', 'p4', 'p5']);
  const roles = { wolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, idiot: 0 };
  const engine = ROOM_GAMES.werewolf;
  assert.ok(engine.check({ roles, opts: host.setup.opts }, 6).errors.length > 0, 'too many cards for 6');
  assert.equal(engine.check({ roles, opts: host.setup.opts }, 10).errors.length, 0, 'fine for 10');

  const fits = host.applyPreset({ n: 10, roles, opts: { nightSec: 45, selfSave: true, win: 'not-a-choice', bogus: 1 } });
  assert.equal(fits, false);
  assert.equal(host.setup.opts.nightSec, 45);
  assert.equal(host.setup.opts.selfSave, true);
  assert.equal(host.setup.opts.win, 'side', 'a value that no longer fits is left alone');
  assert.equal('bogus' in host.setup.opts, false);
  assert.deepEqual(host.setup.roles, engine.defaults(6), 'the default cards for now');

  await join(host, net(), ['p6', 'p7', 'p8', 'p9']);
  assert.deepEqual(host.setup.roles, roles, 'the saved cards once there are enough players');
  assert.equal(host.check().errors.length, 0);

  // Editing a card by hand forgets the saved cards.
  host.setRole('wolf', 2);
  assert.equal(host.presetRoles, null);
  assert.equal(host.applyPreset({ roles: { wolf: 99, seer: 1 } }), false, 'no wolves: does not fit');
  assert.equal(host.presetRoles.wolf, 0, 'a count out of range becomes 0');
  assert.equal(host.check().errors.length, 0, 'the room keeps cards that work');
  host.close();
});
