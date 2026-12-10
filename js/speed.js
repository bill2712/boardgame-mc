// Narration speed: speech rate plus shorter pauses between lines.
import { h } from './util.js';
import { settings, saveSettings } from './settings.js';

export const SPEEDS = [0.8, 1, 1.5, 2, 3, 4];

export const speedLabel = (v = settings.rate) => `${Number.isInteger(v) ? v : v.toFixed(1)}×`;

/** Silent gaps between spoken lines shrink with faster narration (never grow). */
export const gapScale = () => 1 / Math.max(1, settings.rate || 1);

export function setSpeed(v) {
  settings.rate = v;
  saveSettings();
  document.querySelectorAll('.speed-btn').forEach((b) => { b.textContent = `🗣️ ${speedLabel(v)}`; });
}

/** Small button for the play screen: tap to cycle 1× → 1.5× → 2× → 3× → 4×. */
export function speedButton(title) {
  return h('button', {
    type: 'button', class: 'icon-btn small speed-btn', 'aria-label': title, title,
    onclick: () => {
      const i = SPEEDS.indexOf(settings.rate);
      const next = SPEEDS[(i < 0 ? SPEEDS.indexOf(1) : i) + 1] ?? 1;
      setSpeed(next === 0.8 ? 1 : next);
    },
  }, `🗣️ ${speedLabel()}`);
}

// Older versions saved any rate from 0.6 to 1.5: snap it to the nearest choice.
if (!SPEEDS.includes(settings.rate)) {
  settings.rate = SPEEDS.reduce((a, b) => (Math.abs(b - (settings.rate || 1)) < Math.abs(a - (settings.rate || 1)) ? b : a), 1);
}
