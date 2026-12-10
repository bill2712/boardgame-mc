import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listPresets, savePreset, deletePreset, cleanName } from '../js/presets.js';

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('presets: save, replace by name, list newest first, delete, per game', () => {
  const st = memStore();
  const a = savePreset('game:werewolf', '  我們的 8 人  版本 ', { n: 8, roles: { wolf: 3 }, opts: {} }, st);
  assert.equal(a.name, '我們的 8 人 版本');
  savePreset('game:werewolf', '6 人', { n: 6, roles: { wolf: 2 }, opts: {} }, st);
  savePreset('game:avalon', '7 人', { n: 7, roles: {}, opts: {} }, st);
  assert.deepEqual(listPresets('game:werewolf', st).map((p) => p.name), ['6 人', '我們的 8 人 版本']);
  savePreset('game:werewolf', '我們的 8 人 版本', { n: 8, roles: { wolf: 2 }, opts: {} }, st);
  const list = listPresets('game:werewolf', st);
  assert.equal(list.length, 2, 'the same name replaces the old one');
  assert.equal(list[0].setup.roles.wolf, 2);
  assert.equal(deletePreset('game:werewolf', list[0].id, st), true);
  assert.equal(deletePreset('game:werewolf', 'nope', st), false);
  assert.deepEqual(listPresets('game:werewolf', st).map((p) => p.name), ['6 人']);
  assert.equal(listPresets('game:avalon', st).length, 1, 'other games are untouched');
});

test('presets: the saved setup is a copy; empty names and broken storage are handled', () => {
  const st = memStore();
  const setup = { n: 5, roles: { wolf: 1 }, opts: {} };
  savePreset('room:werewolf', 'x', setup, st);
  setup.roles.wolf = 4;
  assert.equal(listPresets('room:werewolf', st)[0].setup.roles.wolf, 1);
  assert.equal(savePreset('room:werewolf', '   ', setup, st), null);
  assert.equal(cleanName('a'.repeat(50)).length, 30);
  st.setItem('bgmc-presets', '[1,2]');
  assert.deepEqual(listPresets('room:werewolf', st), []);
  st.setItem('bgmc-presets', '{oops');
  assert.deepEqual(listPresets('room:werewolf', st), []);
  assert.ok(savePreset('room:werewolf', 'y', setup, st), 'saving over a broken value works');
  for (let i = 0; i < 20; i++) savePreset('room:werewolf', `p${i}`, setup, st);
  assert.equal(listPresets('room:werewolf', st).length, 12, 'at most 12 per game');
});
