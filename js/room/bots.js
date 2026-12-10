// Computer players for the beginner demo: they answer whatever their phone asks, a bit randomly.
// Pure functions (no DOM).

import { checkPick } from './runtime.js';
import { bidAbove } from './games/common.js';

const rand = (a) => a[Math.floor(Math.random() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const WORDS = ['蘋果', '貓', '海灘', '火鍋', '月亮', '咖啡', '音樂', '公園', '藍色', '朋友'];
const SENTENCES = ['我小時候養過一隻鸚鵡', '我去過日本十次', '我會彈結他', '我怕黑', '我從來沒有坐過飛機', '我最喜歡吃榴槤'];

/** What a computer player sends for a panel, or null to do nothing. */
export function botAnswer(p, i = 0) {
  switch (p?.kind) {
    case 'card': return p.id && !p.done ? {} : null;
    case 'buttons': {
      // Prefer the main button (e.g. "Got it", "Ready to vote") most of the time.
      const main = p.buttons.filter((b) => b.style === 'primary');
      return { choice: (main.length && Math.random() < 0.7 ? rand(main) : rand(p.buttons)).id };
    }
    case 'pick': {
      const rules = p.rules.filter((r) => p.items.filter((i) => i.group === r.group && !i.disabled).length >= (r.min ?? r.count));
      if (!rules.length) return p.none ? { picked: [] } : null;
      const rule = rand(rules);
      const pool = p.items.filter((i) => i.group === rule.group && !i.disabled).map((i) => i.id).sort(() => Math.random() - 0.5);
      const picked = pool.slice(0, rule.count);
      return checkPick(p, picked) ? { picked } : p.none ? { picked: [] } : null;
    }
    case 'input': return p.numeric ? { value: randInt(1, 100) } : { value: rand(WORDS) };
    case 'slider': return { value: randInt(p.min, p.max) };
    case 'form': return { values: p.fields.map((_, i) => SENTENCES[(i + randInt(0, 5)) % SENTENCES.length]), choice: p.choice ? rand(p.choice.options).id : null };
    case 'reaction': return { ms: randInt(220, 650) };
    case 'draw': {
      if (p.buttons) return { choice: rand(p.buttons).id };
      if (p.done && i >= botTurns(p) - 1) return { done: true };
      const x = randInt(150, 850);
      const y = randInt(150, 850);
      return { stroke: { c: '#333333', w: 6, p: [x, y, x + randInt(-200, 200), y + randInt(-200, 200), x + randInt(-200, 200), y + randInt(-200, 200)] } };
    }
    case 'bid': {
      if (p.canCall && Math.random() < 0.3) return { call: true };
      for (let k = 0; k < 20; k++) {
        const b = { q: randInt(p.minQ, Math.min(p.maxQ, (p.last?.q || p.minQ) + 1)), f: randInt(2, 6) };
        if (bidAbove(b, p.last)) return b;
      }
      return p.canCall ? { call: true } : null;
    }
    default: return null;
  }
}

/** A drawing panel gets a few strokes and then "done"; everything else one answer. */
export function botTurns(p) {
  if (p?.kind === 'draw' && !p.buttons) return p.done ? 4 : 3;
  return 1;
}
