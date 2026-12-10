// Computer players for the beginner demo. They answer whatever their phone asks, using only what
// their own phone shows: their card, their private notes and the question itself. Evil players
// protect their partners, vote for good players and usually sabotage missions; good players act on
// what they have learned (a check result, a list of suspects). Otherwise they choose at random.
// Pure functions (no DOM).

import { checkPick } from './runtime.js';
import { bidAbove } from './games/common.js';

const rand = (a) => a[Math.floor(Math.random() * a.length)];
const randInt = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
const WORDS = ['蘋果', '貓', '海灘', '火鍋', '月亮', '咖啡', '音樂', '公園', '藍色', '朋友'];
const SENTENCES = ['我小時候養過一隻鸚鵡', '我去過日本十次', '我會彈結他', '我怕黑', '我從來沒有坐過飛機', '我最喜歡吃榴槤'];


const flat = (x) => (x == null ? '' : typeof x === 'string' || typeof x === 'number' ? String(x) : Array.isArray(x) ? x.map(flat).join(' ') : `${x.zh ?? ''} ${x.en ?? ''}`);
const EVIL = /狼人|壞人|殺手|間諜|法西斯|希特拉|內鬼|小偷|werewolf|wolf|evil|mafia|spy|fascist|hitler|insider|thief|minion/i;
const NOT_EVIL = /不是(狼人|壞人|殺手)|好人|平民|村民|自由派|is good|not (a |the )?(werewolf|wolf|evil|mafia)|villager|liberal|innocent/i;

/** Seats whose names appear in the text; longer names first, so "Ken" is not found inside "Kenny". */
function mentioned(text, nameOf) {
  let rest = text;
  const out = [];
  for (const [seat, nm] of [...nameOf].sort((a, b) => b[1].length - a[1].length)) {
    if (!rest.includes(nm)) continue;
    out.push(seat);
    rest = rest.split(nm).join('\u0000');
  }
  return out;
}

/**
 * Public clues over a game, kept by each computer player: in mission games the members of a
 * failed mission become suspects and the members of a successful one a little more trusted.
 */
export function remember(mem, v) {
  mem ||= { results: null, team: null, lean: new Map() };
  const tr = [].concat(v?.pub?.board || []).find((b) => b?.kind === 'tracks');
  if (!tr) return mem;
  const nameOf = new Map((v.players || []).filter((p) => p.seat && p.name).map((p) => [p.seat, p.name]));
  const teamLine = (tr.sub || []).map(flat).find((t) => /隊員|Team:/.test(t));
  if (teamLine) mem.team = mentioned(teamLine, nameOf);
  const res = (tr.tracks?.[0]?.slots || []).map((x) => x?.state).filter((x) => x === 'good' || x === 'evil');
  if (mem.results && res.length > mem.results.length && mem.team?.length) {
    const failed = res.at(-1) === 'evil';
    for (const seat of mem.team) mem.lean.set(seat, Math.max(-1, Math.min(1, (mem.lean.get(seat) || 0) + (failed ? -0.6 : 0.25))));
  }
  mem.results = res;
  return mem;
}

/** Who this computer player trusts and suspects, from its own phone only: seat → -1 (suspect) … +1 (friend). */
export function botMind(v, mem = null) {
  const me = v?.seat || null;
  const card = v?.priv?.card;
  const evil = card?.team === 'evil';
  const people = (v?.players || []).filter((p) => p.seat && p.seat !== me && p.name);
  const nameOf = new Map(people.map((p) => [p.seat, p.name]));
  const lean = new Map();
  const read = (line, fromCard) => {
    const text = flat(line);
    if (!text.trim()) return;
    for (const seat of mentioned(text, nameOf)) {
      // An evil card lists the partners. A good card names either the evil ones (Merlin) or
      // people to trust (Percival). Notes are check results: evil or good.
      const v2 = fromCard && evil ? 1 : NOT_EVIL.test(text) ? 0.6 : EVIL.test(text) ? -1 : fromCard ? 0.5 : 0;
      if (v2) lean.set(seat, v2);
    }
  };
  for (const line of [].concat(card?.body || [])) read(line, true);
  for (const line of v?.priv?.notes || []) read(line, false);
  // Good players also go by what everyone saw (what they know for sure comes first).
  if (!evil && mem) for (const [seat, l] of mem.lean) if (seat !== me && !lean.has(seat)) lean.set(seat, l);
  return { me, team: card?.team || null, evil, lean, nameOf };
}

const seatOfItem = (it) => (it.group === 'p' && /^p\d+$/.test(it.id) ? Number(it.id.slice(1)) : null);
const FRIENDLY = /隊|任務|保護|守護|救|team|mission|protect|guard|save|heal|nominate|提名/i;
const CHECK = /查驗|調查|查看|check|investigate|inspect/i;

/** Players for a pick: friendly picks (a team, someone to protect) or hostile ones (a vote, a kill). */
function smartPick(p, mind, rule) {
  const pool = p.items.filter((it) => it.group === rule.group && !it.disabled);
  if (!mind || rule.group !== 'p' || !pool.every((it) => seatOfItem(it) != null)) return null;
  const ask = `${flat(p.title)} ${flat(p.text)} ${p.id}`;
  const friendly = FRIENDLY.test(ask) && !/投票|vote|殺|kill|毒|poison|淘汰/i.test(ask);
  const check = CHECK.test(ask);
  const score = (it) => {
    const s = seatOfItem(it);
    const l = mind.lean.get(s) ?? 0;
    let x = Math.random();
    if (s === mind.me) x += friendly ? 3 : -5;
    else if (check) x += l === 0 ? 2 : -2; // look at someone not known yet
    else if (mind.evil) x += friendly ? (l > 0 ? 2 : 0) : (l > 0 ? -6 : 0.5);
    else x += friendly ? l * (l < 0 ? 4 : 2) : -l * 4;
    return x;
  };
  return pool.map((it) => [score(it), it.id]).sort((a, b) => b[0] - a[0]).slice(0, rule.count).map(([, id]) => id);
}

/** Buttons with a side: evil players sabotage and back teams with a partner; good players reject suspects. */
function smartButton(p, mind) {
  if (!mind?.team || mind.team === 'neutral') return null;
  const ids = p.buttons.map((b) => b.id);
  if (ids.includes('fail') && mind.evil) return Math.random() < 0.75 ? 'fail' : ids.find((x) => x !== 'fail');
  if (p.id === 'v' && ids.includes('yes') && ids.includes('no')) {
    const ask = `${flat(p.title)} ${flat(p.text)}`;
    const named = mentioned(ask, mind.nameOf);
    if (!named.length) return null;
    const leans = named.map((s) => mind.lean.get(s) ?? 0);
    if (mind.evil) return leans.some((l) => l > 0) || Math.random() < 0.3 ? 'yes' : 'no';
    if (leans.some((l) => l < -0.3)) return 'no';
    return Math.random() < 0.8 ? 'yes' : 'no';
  }
  return null;
}

/** What a computer player sends for a panel, or null to do nothing. v is its own view (optional). */
export function botAnswer(p, i = 0, v = null, mem = null) {
  const mind = v ? botMind(v, mem) : null;
  switch (p?.kind) {
    case 'card': return p.id && !p.done ? {} : null;
    case 'buttons': {
      // Prefer the main button (e.g. "Got it", "Ready to vote") most of the time.
      const main = p.buttons.filter((b) => b.style === 'primary');
      const smart = smartButton(p, mind);
      if (smart) return { choice: smart };
      return { choice: (main.length && Math.random() < 0.7 ? rand(main) : rand(p.buttons)).id };
    }
    case 'pick': {
      const rules = p.rules.filter((r) => p.items.filter((i) => i.group === r.group && !i.disabled).length >= (r.min ?? r.count));
      if (!rules.length) return p.none ? { picked: [] } : null;
      const rule = rand(rules);
      const smart = smartPick(p, mind, rule);
      if (smart && checkPick(p, smart)) return { picked: smart };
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
