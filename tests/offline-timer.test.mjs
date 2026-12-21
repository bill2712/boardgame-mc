// A player whose phone locks during a talking timer must not cut the timer short.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomRuntime } from '../js/room/runtime.js';
import { buttonsPanel } from '../js/room/runtime.js';
import { tx } from '../js/util.js';

const seats = [1, 2, 3, 4, 5].map((seat) => ({ seat, name: `P${seat}` }));
const btn = () => buttonsPanel('tok', tx('答', 'Answer'), null, [{ id: 'yes', label: tx('是', 'Yes') }]);

test('a talking timer runs to the end when the only player with buttons goes offline', async () => {
  const g = new RoomRuntime({ seats, scale: 0.001 });
  g.panels((s) => (s === 2 ? btn() : null));
  const t0 = Date.now();
  setTimeout(() => g.passSeat(2), 5); // the phone locked and was skipped
  await g.timer(100, { label: tx('猜詞', 'Guessing') });
  assert.ok(Date.now() - t0 >= 90, `ended after ${Date.now() - t0} ms of 100`);
});

test('a question timer still stops waiting once everyone it waits for is offline', async () => {
  const g = new RoomRuntime({ seats, scale: 0.001 });
  g.panels((s) => (s === 2 ? btn() : null));
  const t0 = Date.now();
  setTimeout(() => g.passSeat(2), 5);
  await g.timer(1000, { label: tx('作答', 'Answer'), skipAbsent: true });
  assert.ok(Date.now() - t0 < 500, `waited ${Date.now() - t0} ms`);
});

test('a talking timer ends when everyone it waits for has left the game', async () => {
  const g = new RoomRuntime({ seats, scale: 0.001 });
  g.panels((s) => (s === 2 ? btn() : null));
  const t0 = Date.now();
  setTimeout(() => g.removeSeat(2), 5);
  await g.timer(1000, { label: tx('猜詞', 'Guessing') });
  assert.ok(Date.now() - t0 < 500, `waited ${Date.now() - t0} ms`);
});
