// ICE (STUN/TURN) servers from the Cloudflare Worker, with caching and a STUN fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { iceServers, resetIce, STUN, TURN_URL } from '../js/room/net.js';

const answer = { iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'u', credential: 'c' }] };
const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };
const ok = (body) => async () => ({ ok: true, json: async () => body });

test('TURN: uses the Worker answer and caches it for an hour', async () => {
  resetIce();
  const store = memStore();
  let calls = 0;
  const fetchFn = async (url) => { calls++; assert.equal(url, TURN_URL); return ok(answer)(); };
  assert.deepEqual(await iceServers({ fetchFn, store, now: 1000 }), answer.iceServers);
  assert.deepEqual(await iceServers({ fetchFn, store, now: 2000 }), answer.iceServers);
  assert.equal(calls, 1, 'cached in memory');
  resetIce();
  assert.deepEqual(await iceServers({ fetchFn, store, now: 3000 }), answer.iceServers);
  assert.equal(calls, 1, 'cached in session storage (survives a reload)');
  resetIce();
  await iceServers({ fetchFn, store, now: 1000 + 61 * 60 * 1000 });
  assert.equal(calls, 2, 'asks again after an hour');
});

test('TURN: falls back to STUN when the Worker fails, is slow or answers nonsense', async () => {
  for (const fetchFn of [
    async () => { throw new Error('offline'); },
    async () => ({ ok: false, json: async () => ({}) }),
    ok({ iceServers: [] }),
    ok({ nope: 1 }),
    () => new Promise(() => {}), // never answers
  ]) {
    resetIce();
    assert.deepEqual(await iceServers({ fetchFn, store: memStore(), timeout: 50 }), STUN);
  }
  resetIce();
});
