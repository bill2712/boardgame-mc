import avalon from './avalon.js';
import cheeseThief from './cheese-thief.js';
import werewolf from './werewolf.js';
import oneNight from './one-night.js';
import undercover from './undercover.js';
import secretHitler from './secret-hitler.js';
import insider from './insider.js';
import spyfall from './spyfall.js';
import werewords from './werewords.js';
import chameleon from './chameleon.js';
import deception from './deception.js';
import codenames from './codenames.js';
import fakeArtist from './fake-artist.js';
import charades from './charades.js';
import timer from './timer.js';
import resistance from './resistance.js';
import mafia from './mafia.js';
import wavelength from './wavelength.js';
import justOne from './just-one.js';
import fishbowl from './fishbowl.js';
import picker from './picker.js';
import { ROOM_ONLY_GAMES } from './room-only.js';
import { CONTENT } from '../content.js';

const LIST = [
  cheeseThief, avalon, werewolf, oneNight, undercover, spyfall, codenames, werewords,
  mafia, resistance, wavelength, justOne, chameleon, deception, secretHitler, insider,
  fakeArtist, fishbowl, charades, ...ROOM_ONLY_GAMES, picker, timer,
];

// Merge display content (category, colours, tips, FAQ) into each game.
export const GAMES = LIST.map((g) => Object.assign(g, CONTENT[g.id] || {}, { category: g.category || CONTENT[g.id]?.category }));
export const gameById = (id) => GAMES.find((g) => g.id === id);

/** Build a fresh setup for a game and player count, keeping option values when given. */
/** Is n inside the game's best player range ("6–8", "6+")? */
export function bestFor(g, n) {
  const r = /^(\d+)\s*[–-]\s*(\d+)$/.exec(g.best || '');
  if (r) return n >= +r[1] && n <= +r[2];
  const up = /^(\d+)\+$/.exec(g.best || '');
  return up ? n >= +up[1] : false;
}

export function makeSetup(game, n, prevOpts) {
  const opts = {};
  for (const o of game.options) opts[o.id] = validOption(o, prevOpts?.[o.id]) ? prevOpts[o.id] : o.default;
  return { n, roles: { ...game.defaults(n).roles }, opts };
}

/**
 * What was changed on the game's page, in a form a room can use (RoomHost.applyPreset): only what differs
 * from the defaults, as the two have their own. Null when nothing was changed. A card that is a switch in
 * the room (the Fall Mouse) also goes out as an option.
 */
export function changedSetup(game, setup) {
  const base = makeSetup(game, setup.n);
  const opts = {};
  for (const o of game.options) if (setup.opts[o.id] !== o.default) opts[o.id] = setup.opts[o.id];
  const own = game.roles.filter((r) => !r.fixed && !r.auto);
  const changed = own.filter((r) => (setup.roles[r.id] || 0) !== (base.roles[r.id] || 0));
  if (!changed.length && !Object.keys(opts).length) return null;
  const switches = Object.fromEntries(changed.map((r) => [r.id, !!setup.roles[r.id]]));
  return { opts: { ...switches, ...opts }, roles: changed.length ? Object.fromEntries(own.map((r) => [r.id, setup.roles[r.id] || 0])) : null };
}

/** The same cards with another number of players, if somebody chose them and they still fit; otherwise the usual ones. */
export function resizeSetup(game, setup, n) {
  const next = makeSetup(game, n, setup.opts);
  if (!changedSetup(game, { ...setup, opts: makeSetup(game, setup.n).opts })) return next;
  const kept = { ...next, roles: { ...next.roles, ...setup.roles } };
  return game.check(kept).errors.length ? next : kept;
}

/** A saved option value is reused only if it still fits the option (old saves can be stale). */
function validOption(o, v) {
  if (v === undefined || v === null) return false;
  if (o.type === 'toggle') return typeof v === 'boolean';
  if (o.type === 'number') return typeof v === 'number' && Number.isFinite(v) && v >= o.min && v <= o.max;
  if (o.type === 'select') return o.choices.some((c) => c.value === v);
  return false;
}

/** Restore a saved setup, dropping anything that no longer fits the game. */
export function restoreSetup(game, saved) {
  if (!saved || typeof saved.n !== 'number' || saved.n < game.players.min || saved.n > game.players.max) {
    return makeSetup(game, game.players.default);
  }
  const setup = makeSetup(game, saved.n, saved.opts);
  for (const r of game.roles) {
    const v = saved.roles?.[r.id];
    if (r.fixed || r.auto || typeof v !== 'number') continue;
    if (v >= (r.min || 0) && v <= (r.max || 1)) setup.roles[r.id] = v;
  }
  // A mix that no longer adds up falls back to the recommended roles.
  if (game.check(setup).errors.length) setup.roles = { ...game.defaults(setup.n).roles };
  return setup;
}
