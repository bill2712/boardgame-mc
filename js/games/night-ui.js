// Small UI pieces shared by the night-phase games.
import { tx } from '../util.js';

/**
 * A row of steps for the night, with the current one highlighted, so everyone
 * can see from across the table where the narration is.
 * steps: [{ id, icon, label }], current: id or null, done: Set of ids already past.
 */
export function nightTrack(ctx, steps, current) {
  const { h, L } = ctx;
  const at = steps.findIndex((s) => s.id === current);
  return h('div', { class: 'night-track', role: 'list' }, steps.map((s, i) => h('div', {
    class: `nt-step ${i < at ? 'past' : ''} ${i === at ? 'now' : ''}`, role: 'listitem',
  }, h('span', { class: 'nt-icon' }, s.icon), h('span', { class: 'nt-label' }, L(s.label)))));
}

/**
 * Pick one or more seats (e.g. everyone tied for the most votes).
 * Resolves with an array of seat numbers; `none` adds a button that resolves with [].
 */
export async function pickSeats(ctx, { title, text, seats, max = seats.length, none, confirmLabel }) {
  const { h, L } = ctx;
  const res = await ctx.widget((done) => {
    const chosen = new Set();
    const ok = h('button', { class: 'btn big primary', disabled: true, onclick: () => done([...chosen].sort((a, b) => a - b)) },
      L(confirmLabel || tx('確定', 'Confirm')));
    const cells = seats.map((n) => {
      const b = h('button', {
        class: 'cell',
        onclick: () => {
          if (chosen.has(n)) chosen.delete(n);
          else {
            if (chosen.size >= max) {
              if (max !== 1) return;
              chosen.clear();
              cells.forEach((c) => c.classList.remove('sel'));
            }
            chosen.add(n);
          }
          b.classList.toggle('sel', chosen.has(n));
          ok.disabled = chosen.size === 0;
        },
      }, h('span', { class: 'cell-main' }, String(n)), ctx.name(n) ? h('span', { class: 'cell-name' }, ctx.name(n)) : null);
      return b;
    });
    return h('div', { class: 'panel' },
      title ? h('div', { class: 'panel-title' }, L(title)) : null,
      text ? h('div', { class: 'panel-text' }, L(text)) : null,
      h('div', { class: 'grid' }, cells),
      none ? h('button', { class: 'btn', onclick: () => done([]) }, L(none)) : null,
      ok);
  });
  // Anything that is not a list of seats (e.g. a test double) counts as one seat or none.
  if (Array.isArray(res)) return res;
  return seats.includes(res) ? [res] : [];
}
