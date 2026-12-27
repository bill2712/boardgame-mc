// What is ticked on a game's page must be there in the room opened from that page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, makeSetup, changedSetup, resizeSetup, gameById } from '../js/games/index.js';
import { ROOM_GAMES } from '../js/room/games/index.js';
import { RoomHost } from '../js/room/host.js';

const quiet = { speak: async () => {}, cancel() {}, narrate: (t) => t.zh, gap: () => 0, voice: () => ({}) };
class Net { constructor() { this.on = new Set(); } async open() {} isOnline(p) { return this.on.has(p); } send() {} drop() {} probe() { return Promise.resolve(false); } close() {} }

/** A room opened from the page with n players in it. */
async function room(id, pageSetup, n) {
  let ev; let net;
  const host = new RoomHost({ engine: ROOM_GAMES[id], hostPid: 'p1', hostName: 'P1', speech: quiet, onView() {}, persist: false, makeNet: (_, e) => { ev = e; net = new Net(); return net; } });
  host.pageSetup = pageSetup;
  await host.open(null);
  for (let i = 2; i <= n; i++) { net.on.add(`p${i}`); ev.onMessage(`p${i}`, { t: 'hello', name: `P${i}` }); }
  return host;
}
const both = GAMES.filter((g) => ROOM_GAMES[g.id] && !g.roomOnly);

test('page to room: nothing changed, nothing carried; the room keeps its own defaults', async () => {
  for (const g of both) assert.equal(changedSetup(g, makeSetup(g, g.players.default)), null, g.id);
});

test('page to room: the Fall Mouse ticked for ten players is in the game', async () => {
  const g = gameById('cheese-thief');
  let s = makeSetup(g, 6);
  s.roles.fall = 1;
  s = resizeSetup(g, s, 10);
  assert.equal(s.roles.fall, 1, 'still ticked after changing the number of players');
  const host = await room('cheese-thief', changedSetup(g, s), 10);
  assert.equal(host.setup.opts.fall, true);
  assert.equal(host.setup.opts.hourSec, 12, 'an untouched time keeps the default of the room');
  host.close();
});

test('page to room: every changed setting that the room also has arrives', async () => {
  let checked = 0;
  for (const g of both) {
    const e = ROOM_GAMES[g.id];
    for (const o of g.options) {
      const there = e.options.find((x) => x.id === o.id);
      const v = o.type === 'toggle' ? !o.default : o.type === 'number' ? (o.default + (o.step || 1) <= o.max ? o.default + (o.step || 1) : o.min) : o.choices.find((c) => c.value !== o.default)?.value;
      if (!there || v === undefined) continue;
      const fits = there.type === 'toggle' ? typeof v === 'boolean' : there.type === 'select' ? there.choices.some((c) => c.value === v) : typeof v === 'number' && v >= there.min && v <= there.max;
      if (!fits) continue;
      const s = makeSetup(g, g.players.default);
      s.opts[o.id] = v;
      const host = await room(g.id, changedSetup(g, s), 1);
      assert.equal(host.setup.opts[o.id], v, `${g.id} ${o.id}`);
      host.close();
      checked++;
    }
  }
  assert.ok(checked > 20, `only ${checked} settings compared`);
});

test('page to room: chosen cards are used once that many players are in', async () => {
  let checked = 0;
  for (const g of both) {
    const e = ROOM_GAMES[g.id];
    const n = g.players.default;
    if (!e.roles.length || n > e.max) continue;
    for (const r of g.roles.filter((x) => !x.fixed && !x.auto && e.roles.some((y) => y.id === x.id))) {
      const s = makeSetup(g, n);
      s.roles[r.id] = s.roles[r.id] ? 0 : 1;
      if (g.check(s).errors.length) continue;
      const want = Object.fromEntries(e.roles.map((x) => [x.id, s.roles[x.id] || 0]));
      if (e.check({ opts: Object.fromEntries(e.options.map((o) => [o.id, o.default])), roles: want }, n).errors.length) continue;
      const host = await room(g.id, changedSetup(g, s), n);
      assert.deepEqual(Object.fromEntries(e.roles.map((x) => [x.id, host.setup.roles[x.id] || 0])), want, `${g.id} ${r.id}`);
      host.close();
      checked++;
    }
  }
  assert.ok(checked > 5, `only ${checked} card changes compared`);
});

test('page: chosen cards survive another number of players, unless they no longer fit', () => {
  const g = gameById('cheese-thief');
  const s = makeSetup(g, 8);
  s.roles.fall = 1;
  assert.equal(resizeSetup(g, s, 9).roles.fall, 1);
  assert.equal(resizeSetup(g, s, 5).roles.fall, 0, 'too few players for the Fall Mouse');
  const a = gameById('avalon');
  assert.deepEqual(resizeSetup(a, makeSetup(a, 5), 10).roles, makeSetup(a, 10).roles, 'untouched cards follow the number of players');
});
