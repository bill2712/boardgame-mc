// One room, several games: switching, old versions in the room, and the problem report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RoomHost, loadSavedRoom, adoptRoom } from '../js/room/host.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { actionable } from '../js/room/runtime.js';
import { botAnswer } from '../js/room/bots.js';
import { VERSION, compareVersion, readVersion } from '../js/version.js';
import { note, noteError, events, forgetEvents, hideNames, buildReport, RoomLog } from '../js/report.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class FakeNet {
  constructor(events) { this.events = events; this.online = new Set(); this.inbox = new Map(); }
  async open() {}
  isOnline(pid) { return this.online.has(pid); }
  send(pid, msg) { if (!this.online.has(pid)) return false; (this.inbox.get(pid) || this.inbox.set(pid, []).get(pid)).push(msg); return true; }
  drop(pid) { this.online.delete(pid); }
  close() {}
  last(pid, t = 'view') { return (this.inbox.get(pid) || []).filter((m) => m.t === t).at(-1); }
}

async function room(gameId, pids, { saved = null, hostPid = 'h', ...extra } = {}) {
  let net;
  const views = [];
  const records = [];
  const host = new RoomHost({
    engine: ROOM_GAMES[gameId], hostPid, hostName: 'Host', scale: 0.0005, persist: false,
    speech: { speak: async () => {}, cancel() {}, narrate: (x) => x.zh, gap: () => 0 },
    onView: (v) => views.push(v), onRecord: (r, night) => records.push(night), makeNet: (pin, ev) => (net = new FakeNet(ev)), ...extra,
  });
  await host.open(saved);
  for (const pid of pids) { net.online.add(pid); host.onMessage(pid, { t: 'hello', name: pid, app: VERSION }); }
  await sleep(50);
  return { host, net, views, records };
}

/** Everyone answers like a computer player until the game is over. */
async function playOut(host, ms = 15000) {
  const run = host.startGame();
  const timer = setInterval(() => {
    if (!host.rt || host.stage !== 'play') return;
    if (host.engine.endless && host.rt.pub.round >= 2) host.finish();
    for (const [pid, s] of host.seatOf) {
      const p = host.rt.priv.get(s)?.panel;
      if (actionable(p)) host.act(pid, p.id, botAnswer(p) || {});
    }
    if (!host.rt.pub.timer) host.skip();
  }, 15);
  let limit;
  await Promise.race([run, new Promise((r) => { limit = setTimeout(r, ms); })]);
  clearTimeout(limit);
  clearInterval(timer);
  await sleep(50);
  assert.equal(host.stage, 'end', `${host.engine.id} finished`);
}

const EIGHT = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];

test('switch: the PIN, players, scores, words and flags stay; the game and its cards change', async () => {
  const { host, net, records } = await room('undercover', EIGHT);
  try {
    host.addWords(['火鍋/燒烤']);
    host.setFlag('rotate', false);
    await playOut(host);
    const { pin, night, backupPin } = host;
    const totals = structuredClone(host.totals);
    assert.equal(Object.keys(totals).length, 9);

    assert.equal(host.switchGame(ROOM_GAMES['cheese-thief']), true);
    await sleep(60);
    assert.deepEqual([host.pin, host.night, host.backupPin], [pin, night, backupPin]);
    assert.deepEqual(host.totals, totals);
    assert.deepEqual(host.words, ['火鍋/燒烤']);
    assert.equal(host.rotate, false);
    assert.equal(host.stage, 'lobby');
    assert.deepEqual(host.setup.roles, ROOM_GAMES['cheese-thief'].defaults(9));
    assert.equal(host.check().errors.length, 0);
    for (const pid of EIGHT) {
      const { v } = net.last(pid);
      assert.deepEqual([v.stage, v.game, v.pin, v.players.length, v.totals.length], ['lobby', 'cheese-thief', pin, 9, 9], `${pid} followed`);
    }
    // The backup phone has the new game at once: it may have to take over in the next second.
    assert.equal(JSON.parse(net.last('p1', 'backup').room).gameId, 'cheese-thief');

    await playOut(host);
    assert.equal(host.totals.p1.games, 2, 'both games count on one leaderboard');
    assert.deepEqual(records.map((r) => r.game), ['undercover', 'cheese-thief'], 'each game is recorded under its own name');
    assert.equal(records[0].id, records[1].id, 'one night');
    assert.deepEqual(host.played, { undercover: 1, 'cheese-thief': 1 });
  } finally { host.close(); }
});

test('switch: not during a game, not to the same game, not to nothing', async () => {
  const { host } = await room('undercover', ['p1', 'p2', 'p3', 'p4']);
  try {
    assert.equal(host.switchGame(ROOM_GAMES.undercover), false);
    assert.equal(host.switchGame(undefined), false);
    const starting = host.startGame();
    assert.equal(host.switchGame(ROOM_GAMES.spyfall), false, 'while the game is starting');
    await sleep(40);
    assert.equal(host.stage, 'play');
    assert.equal(host.switchGame(ROOM_GAMES.spyfall), false, 'while it runs');
    assert.equal(host.engine.id, 'undercover');
    host.toLobby();
    await starting;
    assert.equal(host.switchGame(ROOM_GAMES.spyfall), true);
  } finally { host.close(); }
});

test('switch: coming back to a game brings its settings back, without touching the other game', async () => {
  const { host } = await room('werewolf', EIGHT);
  try {
    host.setOption('nightSec', 45);
    host.setRole('guard', 0);
    const mine = structuredClone(host.setup);
    host.switchGame(ROOM_GAMES.undercover);
    assert.equal('nightSec' in host.setup.opts, false);
    assert.equal(host.customRoles, false);
    host.switchGame(ROOM_GAMES.werewolf);
    assert.deepEqual(host.setup.opts, mine.opts);
    if (host.engine.check(mine, 9).errors.length === 0) assert.deepEqual(host.setup.roles, mine.roles);
  } finally { host.close(); }
});

test('switch: every room game opens in a 9-player room, or says why it cannot start', async () => {
  const { host, net } = await room('undercover', EIGHT);
  try {
    for (const engine of Object.values(ROOM_GAMES)) {
      host.switchGame(engine);
      await sleep(35);
      const { v } = net.last('p3');
      assert.equal(v.game, engine.id);
      const fits = engine.min <= 9 && engine.max >= 9;
      assert.equal(v.check.errors.length === 0, fits, `${engine.id}: ${JSON.stringify(v.check.errors)}`);
    }
  } finally { host.close(); }
});

test('switch, then the host reloads or the backup takes over: the new game, with everybody and the scores', async () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    const a = await room('undercover', EIGHT, { persist: true });
    await playOut(a.host);
    a.host.switchGame(ROOM_GAMES['cheese-thief']);
    a.host.startGame();
    await sleep(60);
    a.host.save();
    const cards = JSON.stringify([...a.host.seatOf].map(([pid, s]) => [pid, a.host.rt.priv.get(s).card]));
    a.host.rt.abort();
    clearInterval(a.host.monitor);
    const backup = a.net.last('p1', 'backup').room;

    assert.equal(loadSavedRoom('undercover'), null, 'the old game does not come back');
    const b = await room('cheese-thief', EIGHT, { persist: true, saved: loadSavedRoom('cheese-thief') });
    await sleep(80);
    assert.equal(b.host.pin, a.host.pin);
    assert.equal(b.host.stage, 'play');
    assert.equal(JSON.stringify([...b.host.seatOf].map(([pid, s]) => [pid, b.host.rt.priv.get(s).card])), cards, 'same cards');
    assert.equal(b.host.totals.p2.games, 1);
    assert.deepEqual(b.host.played, { undercover: 1 });
    b.host.close();

    // The host's phone dies instead: the backup phone opens its copy.
    const id = adoptRoom(backup);
    assert.equal(id, 'cheese-thief');
    const c = await room(id, EIGHT.slice(1), { persist: true, hostPid: 'p1', saved: loadSavedRoom(id) });
    await sleep(80);
    assert.equal(c.host.pin, a.host.backupPin);
    assert.equal(c.host.totals.p2.games, 1);
    c.host.toLobby();
    assert.equal(c.host.switchGame(ROOM_GAMES.undercover), true, 'the new host can switch too');
    await sleep(50);
    assert.equal(c.net.last('p4').v.game, 'undercover');
    c.host.close();
  } finally { delete globalThis.localStorage; }
});

test('switch: a player whose screen is off meanwhile gets the new game when they are back', async () => {
  const { host, net } = await room('undercover', EIGHT);
  try {
    net.online.delete('p5');
    host.switchGame(ROOM_GAMES['cheese-thief']);
    await sleep(60);
    assert.equal(net.last('p5').v.game, 'undercover');
    net.online.add('p5');
    host.onMessage('p5', { t: 'hello', name: 'p5', app: VERSION });
    await sleep(60);
    assert.equal(net.last('p5').v.game, 'cheese-thief');
    assert.equal(host.players.length, 9);
  } finally { host.close(); }
});

// ---------- versions ----------
test('version: the number matches the offline cache, and can be read from the file', () => {
  assert.match(readFileSync('sw.js', 'utf8'), new RegExp(`CACHE = 'bgmc-v${VERSION}'`));
  assert.equal(readVersion(readFileSync('js/version.js', 'utf8')), VERSION);
  assert.equal(compareVersion(VERSION), null);
  assert.equal(compareVersion(VERSION + 1), 'old');
  assert.equal(compareVersion(undefined), 'theirs', 'versions before 23 did not say');
});

test('version: the host sees whose phone is old, and when it is the old one itself', async () => {
  const { host, net, views } = await room('undercover', ['p1', 'p2']);
  try {
    net.online.add('p3');
    host.onMessage('p3', { t: 'hello', name: 'p3', v: 1 }); // a phone from before versions were sent
    await sleep(50);
    assert.deepEqual(views.at(-1).players.map((p) => p.old), [false, false, false, true]);
    assert.equal(views.at(-1).behind, false);
    assert.ok(net.last('p1').v.players.every((p) => !p.old), 'only the host is told');
    assert.equal(net.last('p1').v.app, VERSION);
    host.onMessage('p3', { t: 'hello', name: 'p3', app: VERSION + 1 });
    await sleep(50);
    assert.equal(views.at(-1).players[3].old, false);
    assert.equal(views.at(-1).behind, true);
  } finally { host.close(); }
});

// ---------- the problem report ----------
test('report: names are replaced, also when one name is part of another or a number', () => {
  assert.equal(hideNames('阿明 和 阿明2 出局', ['阿明', '阿明2']), 'P1 和 P2 出局');
  assert.equal(hideNames('10 of 10', ['10', '1']), 'P1 of P1');
  assert.equal(hideNames('狼人', ['人']), '狼人', 'a one-letter name does not spoil other words');
  assert.equal(hideNames('人', ['人']), 'P1');
});

test('report: a whole game gives a useful log with no names, and no roles while it runs', async () => {
  forgetEvents();
  const names = ['阿明先生', '小美小姐', 'Kenneth', 'Rosalind', 'Bartholo'];
  const { host, views } = await room('cheese-thief', names);
  const log = new RoomLog('host');
  const seen = views.length;
  try {
    for (const v of views) log.see(v);
    const feed = setInterval(() => { while (views.length > n) log.see(views[n++]); }, 5);
    let n = seen;
    const run = host.startGame();
    await sleep(60);
    const mid = buildReport({ room: { view: views.at(-1), net: 'online', host: true, log } });
    const both = (t) => [t.zh, t.en];
    for (const s of host.rt.range()) for (const t of both(host.rt.priv.get(s).card.title)) assert.ok(!mid.includes(t), `no role in the middle of a game: ${t}`);
    assert.match(mid, new RegExp(`v${VERSION}`));
    assert.match(mid, /game: cheese-thief · play · host · online/);
    assert.match(mid, /players 6: P1\(host\)\(me\)/);
    assert.match(mid, /setup: \S+=/);
    host.toLobby();
    await run;
    await playOut(host);
    await sleep(30);
    clearInterval(feed);
    const end = buildReport({ room: { view: views.at(-1), net: 'online', host: true, log } });
    for (const x of names) assert.ok(!end.includes(x), `${x} is not in the report`);
    assert.match(end, /P\d: .*(芝士大盜|Cheese Thief)/, 'who had what is in it once the game is over');
    assert.match(end, /🏁/);
    assert.ok(!end.includes(host.pin), 'no room PIN');
    assert.ok(end.length < 12000, `short enough to paste: ${end.length}`);
  } finally { host.close(); }
});

test('report: errors keep file and line but no web address; repeats are counted; the list stays short', () => {
  forgetEvents();
  const e = new Error('boom');
  e.stack = 'Error: boom\n    at run (https://example.com/app/js/room/host.js?x=1:12:34)\n    at https://example.com/app/js/app.js:5:6';
  noteError(e, 'werewolf');
  assert.equal(events().at(-1).m, '❌ werewolf: boom @ run (host.js:12:34) < app.js:5:6');
  note('same'); note('same'); note('same');
  assert.equal(events().at(-1).x, 3);
  for (let i = 0; i < 500; i++) note(`e${i}`);
  assert.ok(events().length <= 160);
  forgetEvents();
});
