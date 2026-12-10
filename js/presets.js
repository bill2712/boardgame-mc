// Saved setups ("our 8-player Werewolf"): named player counts, cards and options, per game,
// kept on this phone. One-phone games use the scope "game:<id>", phone rooms "room:<id>".

import { h, tx } from './util.js';
import { L } from './i18n.js';

const KEY = 'bgmc-presets';
const MAX = 12;
const MAX_NAME = 30;

const local = () => { try { return globalThis.localStorage || null; } catch { return null; } };
function readAll(store) {
  try {
    const v = JSON.parse(store?.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function writeAll(store, all) {
  try { store?.setItem(KEY, JSON.stringify(all)); return true; } catch { return false; }
}

export const cleanName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** This game's saved setups, newest first. */
export function listPresets(scope, store = local()) {
  const list = readAll(store)[scope];
  return Array.isArray(list) ? list.filter((p) => p && typeof p.name === 'string' && p.setup && typeof p.setup === 'object') : [];
}

/** Save the setup under a name; the same name replaces the old one. Returns the preset, or null. */
export function savePreset(scope, name, setup, store = local()) {
  const nm = cleanName(name);
  if (!nm || !setup) return null;
  const all = readAll(store);
  const p = { id: Math.random().toString(36).slice(2, 10), name: nm, setup: structuredClone(setup), t: Date.now() };
  all[scope] = [p, ...listPresets(scope, store).filter((x) => x.name !== nm)].slice(0, MAX);
  return writeAll(store, all) ? p : null;
}

export function deletePreset(scope, id, store = local()) {
  const all = readAll(store);
  const list = listPresets(scope, store);
  const rest = list.filter((x) => x.id !== id);
  if (rest.length === list.length) return false;
  if (rest.length) all[scope] = rest; else delete all[scope];
  return writeAll(store, all);
}

const T = (zh, en) => L(tx(zh, en));

/**
 * The "My setups" card: tap a setup to use it, ✕ to delete it, + to save the current one.
 * current() → the setup to save; apply(setup, preset) uses one (and may return the message to show);
 * detail(setup) → a short label;
 * suggest() → a default name.
 */
export function presetCard({ scope, current, apply, detail = () => '', suggest = () => '', toast = () => {} }) {
  const sec = h('section', { class: 'card-sec presets-sec' });
  const paint = () => {
    const list = listPresets(scope);
    sec.replaceChildren(
      h('h3', {}, '⭐ ', T('我的設定', 'My setups')),
      list.length
        ? h('div', { class: 'preset-list' }, list.map((p) => h('div', { class: 'preset' },
          h('button', { class: 'preset-use', onclick: () => { toast(apply(structuredClone(p.setup), p) || T(`已套用「${p.name}」`, `Using "${p.name}"`)); } },
            h('b', {}, p.name), detail(p.setup) ? h('small', {}, detail(p.setup)) : null),
          h('button', { class: 'preset-del', 'aria-label': T(`刪除「${p.name}」`, `Delete "${p.name}"`), onclick: () => {
            if (!confirm(T(`刪除「${p.name}」？`, `Delete "${p.name}"?`))) return;
            deletePreset(scope, p.id);
            paint();
          } }, '✕'))))
        : h('p', { class: 'muted small' }, T('把常用的人數、角色和設定存起來，下次一按就套用。', 'Save the player count, cards and options you use most, and apply them with one tap next time.')),
      h('button', { class: 'btn small preset-save', onclick: () => {
        const name = cleanName(prompt(T('這個設定叫甚麼名字？', 'Name this setup:'), suggest()));
        if (!name) return;
        if (listPresets(scope).some((x) => x.name === name) && !confirm(T(`取代原有的「${name}」？`, `Replace "${name}"?`))) return;
        if (savePreset(scope, name, current())) { toast(T(`已儲存「${name}」`, `Saved "${name}"`)); paint(); }
        else toast(T('儲存不到（手機空間不足或私密瀏覽）。', 'Could not save (storage full or private browsing).'));
      } }, '＋ ', T('儲存目前設定', 'Save this setup')));
  };
  paint();
  return sec;
}
