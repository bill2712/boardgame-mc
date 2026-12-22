// Remembers what was drawn lately (words, topics, questions), so that the same ones do not come
// back game after game. A plain random pick from 40 topics repeats one of the last few quite often.

import { shuffle } from './util.js';

const KEY = 'bgmc-recent';
const MAX = 400; // per game

/** A short, stable name for a drawn item (it may be a word, a [zh, en] pair or a topic). */
function idOf(item) {
  const s = JSON.stringify(item?.name ?? item);
  let a = 5381;
  for (let i = 0; i < s.length; i++) a = (Math.imul(a, 33) ^ s.charCodeAt(i)) >>> 0;
  return a.toString(36);
}

/**
 * used: ids drawn before, oldest first. onUse(ids) is called with the new list after every draw.
 * Items never drawn come first in random order, then the ones drawn longest ago.
 */
export function makeRecent(used = [], onUse = () => {}) {
  let ids = [...used];
  const mark = (item) => {
    const id = idOf(item);
    ids = [...ids.filter((x) => x !== id), id].slice(-MAX);
    onUse(ids);
    return item;
  };
  /** next() draws from the list without repeats, and starts over when it runs out. */
  const deck = (list) => {
    let queue = [];
    return () => {
      if (!queue.length) {
        const age = new Map(ids.map((id, i) => [id, i]));
        queue = shuffle(list).map((item) => [age.get(idOf(item)) ?? -1, item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
      }
      return mark(queue.shift());
    };
  };
  return { deck, draw: (list) => deck(list)(), ids: () => ids };
}

export function loadRecent(gameId) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '{}')[gameId];
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch { return []; }
}

export function saveRecent(gameId, ids) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(KEY) || '{}'), [gameId]: ids })); } catch { /* full or private mode */ }
}

/** The memory of one game on this device (one-phone games). */
export const recentFor = (gameId) => makeRecent(loadRecent(gameId), (ids) => saveRecent(gameId, ids));
