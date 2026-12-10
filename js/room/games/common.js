// Steps shared by the room games: look at your card, discuss, vote on your phone.

import { tx } from '../../util.js';
import { pickPanel, infoPanel, buttonsPanel, checkPick } from '../runtime.js';

export const playerItems = (g, seats) => seats.map((s) => ({ id: `p${s}`, label: g.name(s), sub: String(s), group: 'p' }));
export const seatOf = (id) => Number(String(id).slice(1));

/** Everyone looks at their card on their own phone and taps "Got it". */
export async function lookAtCards(g, text) {
  const ready = new Set();
  const label = tx('已記住身份', 'Ready');
  g.panels(() => ({ kind: 'card', id: 'ready', button: tx('✅ 我記住了', '✅ Got it') }));
  g.progress({ done: 0, total: g.n, label });
  g.handle((seat, a) => {
    if (a !== 'ready' || ready.has(seat)) return;
    ready.add(seat);
    g.panel(seat, { kind: 'card', done: true, text: tx('等待其他玩家…', 'Waiting for the others…') });
    g.progress({ done: ready.size, total: g.n, label });
  });
  await g.say(text);
  await g.waitFor(() => ready.size >= g.n);
  g.handle(null);
  g.progress(null);
  g.clearPanels();
}

/** Discussion with a shared countdown. Ends early when everyone taps "Ready to vote". */
export async function discuss(g, sec, intro) {
  const ready = new Set();
  const label = tx('準備投票', 'Ready to vote');
  const btn = () => buttonsPanel('readyVote', tx('☀️ 討論時間', '☀️ Discussion'),
    tx('大家討論完，所有人都按「準備投票」就會提早投票。', 'When everyone taps "Ready to vote", voting starts early.'),
    [{ id: 'yes', label: tx('🗳️ 準備投票', '🗳️ Ready to vote'), style: 'primary' }]);
  g.panels(btn);
  g.progress({ done: 0, total: g.n, label });
  g.handle((seat, a) => {
    if (a !== 'readyVote') return;
    if (ready.has(seat)) {
      ready.delete(seat);
      g.panel(seat, btn());
    } else {
      ready.add(seat);
      g.panel(seat, { ...buttonsPanel('readyVote', tx('🗳️ 已準備投票', '🗳️ Ready to vote'),
        tx('等待其他玩家。想再討論可以取消。', 'Waiting for the others. Tap to cancel if you want more time.'),
        [{ id: 'no', label: tx('↩️ 取消', '↩️ Cancel') }]), tone: 'done' });
    }
    g.progress({ done: ready.size, total: g.n, label });
  });
  await g.say(intro);
  await g.timer(sec, { label: tx('討論', 'Discussion'), until: () => ready.size >= g.n, warn: true });
  g.handle(null);
  g.progress(null);
  g.clearPanels();
}

/**
 * Secret vote on every phone. Returns Map seat -> voted seat (missing = no vote).
 * Players vote for someone other than themselves.
 */
export async function vote(g, { sec = 45, text, title = tx('🗳️ 投票', '🗳️ Vote') }) {
  const votes = new Map();
  const label = tx('已投票', 'Voted');
  const panelFor = (s) => pickPanel({
    id: 'vote', title,
    text: tx('選一位玩家，然後按確認。確認後不可以更改。', 'Pick a player, then confirm. You cannot change it afterwards.'),
    items: playerItems(g, g.range().filter((x) => x !== s)),
    rules: [{ group: 'p', count: 1 }],
    confirm: tx('確認投票', 'Confirm vote'),
  });
  g.panels(panelFor);
  g.progress({ done: 0, total: g.n, label });
  g.handle((seat, a, data) => {
    if (a !== 'vote' || votes.has(seat)) return;
    if (checkPick(panelFor(seat), data.picked) !== 'p') return;
    const target = seatOf(data.picked[0]);
    votes.set(seat, target);
    g.panel(seat, infoPanel(tx('🗳️ 已投票', '🗳️ Vote cast'), tx(`你投給了 ${g.name(target)}。等待其他玩家…`, `You voted for ${g.name(target)}. Waiting for the others…`), 'done'));
    g.progress({ done: votes.size, total: g.n, label });
  });
  await g.say(text);
  await g.timer(sec, { label: tx('投票', 'Vote'), until: () => votes.size >= g.n });
  g.handle(null);
  g.progress(null);
  g.clearPanels();
  return votes;
}

/** Votes received per seat, and the seats tied for the most (empty if nobody voted). */
export function tally(votes, seats) {
  const count = Object.fromEntries(seats.map((s) => [s, 0]));
  for (const t of votes.values()) if (t in count) count[t]++;
  const max = Math.max(0, ...Object.values(count));
  const top = max ? seats.filter((s) => count[s] === max) : [];
  return { count, max, top };
}
