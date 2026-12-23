// Deception: Murder in Hong Kong in a room, with digital Means / Clue cards and scene tiles.
// The Forensic Scientist marks scene tiles on their phone; everyone sees every player's cards.

import { tx, shuffle, random } from '../../util.js';
import { pickPanel, buttonsPanel, infoPanel, checkPick } from '../runtime.js';
import { engine, lookAtCards, takeTurns, collect, vote, tally, playerItems, seatOf, randomStart, teamOutcomes } from './common.js';

export const MEANS = [
  ['毒藥', 'Poison'], ['繩子', 'Rope'], ['菜刀', 'Kitchen knife'], ['手槍', 'Pistol'], ['鐵鎚', 'Hammer'], ['枕頭', 'Pillow'],
  ['冰塊', 'Ice'], ['電線', 'Power cord'], ['花瓶', 'Vase'], ['高跟鞋', 'High heel'], ['安眠藥', 'Sleeping pills'], ['膠袋', 'Plastic bag'],
  ['扳手', 'Wrench'], ['煙灰缸', 'Ashtray'], ['弓箭', 'Bow and arrow'], ['毒蛇', 'Venomous snake'], ['炸彈', 'Bomb'], ['剪刀', 'Scissors'],
  ['領帶', 'Necktie'], ['獎盃', 'Trophy'], ['磚頭', 'Brick'], ['注射器', 'Syringe'], ['石頭', 'Rock'], ['雨傘', 'Umbrella'],
  ['電鋸', 'Chainsaw'], ['腳踏車', 'Bicycle'], ['熱水', 'Boiling water'], ['結他弦', 'Guitar string'], ['毛巾', 'Towel'], ['花盆', 'Flower pot'],
  ['毒菇', 'Toxic mushroom'], ['斧頭', 'Axe'], ['匕首', 'Dagger'], ['鉛筆', 'Pencil'], ['高爾夫球棍', 'Golf club'], ['玻璃碎', 'Broken glass'],
  ['滅火筒', 'Fire extinguisher'], ['炭爐', 'Charcoal stove'], ['魚絲', 'Fishing line'], ['車', 'Car'],
  ['皮帶', 'Belt'], ['燭台', 'Candlestick'], ['乾冰', 'Dry ice'], ['電熨斗', 'Clothes iron'], ['保齡球', 'Bowling ball'], ['十字弓', 'Crossbow'],
  ['蜂蜜', 'Honey'], ['電風扇', 'Electric fan'],
];
export const CLUES = [
  ['口紅', 'Lipstick'], ['手錶', 'Watch'], ['戒指', 'Ring'], ['眼鏡', 'Glasses'], ['頭髮', 'Hair'], ['指紋', 'Fingerprint'],
  ['腳印', 'Footprint'], ['煙頭', 'Cigarette butt'], ['車票', 'Ticket'], ['收據', 'Receipt'], ['手機', 'Phone'], ['鑰匙', 'Key'],
  ['日記', 'Diary'], ['照片', 'Photo'], ['報紙', 'Newspaper'], ['咖啡杯', 'Coffee cup'], ['紅酒', 'Red wine'], ['蛋糕', 'Cake'],
  ['花', 'Flowers'], ['錢包', 'Wallet'], ['名片', 'Business card'], ['信封', 'Envelope'], ['地圖', 'Map'], ['雨衣', 'Raincoat'],
  ['手套', 'Gloves'], ['帽子', 'Hat'], ['鈕扣', 'Button'], ['耳環', 'Earring'], ['香水', 'Perfume'], ['泥土', 'Mud'],
  ['沙', 'Sand'], ['羽毛', 'Feather'], ['麵包', 'Bread'], ['糖果', 'Candy'], ['筷子', 'Chopsticks'], ['八達通', 'Transit card'],
  ['口罩', 'Face mask'], ['書', 'Book'], ['藥丸', 'Pill'], ['硬幣', 'Coin'], ['郵票', 'Stamp'], ['電池', 'Battery'],
  ['蠟燭', 'Candle'], ['米', 'Rice'], ['茶葉', 'Tea leaves'], ['魚', 'Fish'], ['玩具', 'Toy'], ['撲克牌', 'Playing card'],
  ['膠紙', 'Tape'], ['鉛筆刨', 'Sharpener'], ['發票', 'Invoice'], ['相機', 'Camera'], ['口香糖', 'Chewing gum'], ['紙巾', 'Tissue'],
  ['頸巾', 'Scarf'], ['銀包', 'Purse'], ['麻雀牌', 'Mahjong tile'], ['菠蘿包', 'Pineapple bun'], ['奶茶', 'Milk tea'], ['紅色', 'Red'],
];
const CAUSE = { name: ['死因', 'Cause of death'], opts: [['窒息', 'Suffocation'], ['重傷', 'Severe injury'], ['失血', 'Loss of blood'], ['疾病', 'Illness'], ['中毒', 'Poisoning'], ['意外', 'Accident']] };
const PLACE = { name: ['案發地點', 'Location'], opts: [['住宅', 'Home'], ['公園', 'Park'], ['商場', 'Mall'], ['學校', 'School'], ['海邊', 'Seaside'], ['醫院', 'Hospital']] };
const SCENES = [
  { name: ['死者表情', "Victim's expression"], opts: [['平靜', 'Peaceful'], ['痛苦', 'Struggling'], ['害怕', 'Fearful'], ['驚訝', 'Surprised'], ['憤怒', 'Angry'], ['微笑', 'Smiling']] },
  { name: ['案發時間', 'Time of death'], opts: [['清晨', 'Dawn'], ['上午', 'Morning'], ['中午', 'Noon'], ['下午', 'Afternoon'], ['晚上', 'Evening'], ['深夜', 'Midnight']] },
  { name: ['天氣', 'Weather'], opts: [['晴天', 'Sunny'], ['下雨', 'Rainy'], ['颱風', 'Typhoon'], ['大霧', 'Foggy'], ['炎熱', 'Hot'], ['寒冷', 'Cold']] },
  { name: ['屍體狀況', 'Corpse condition'], opts: [['溫暖', 'Still warm'], ['僵硬', 'Stiff'], ['腐爛', 'Decayed'], ['完整', 'Intact'], ['扭曲', 'Twisted'], ['濕透', 'Soaked']] },
  { name: ['線索來源', 'Trace left'], opts: [['指紋', 'Fingerprints'], ['腳印', 'Footprints'], ['傷口', 'Wound'], ['血跡', 'Blood'], ['體液', 'Fluids'], ['氣味', 'Smell']] },
  { name: ['兇手性格', "Killer's personality"], opts: [['冷靜', 'Calm'], ['衝動', 'Impulsive'], ['狡猾', 'Cunning'], ['膽小', 'Timid'], ['殘忍', 'Cruel'], ['神經質', 'Nervous']] },
  { name: ['動機', 'Motive'], opts: [['金錢', 'Money'], ['感情', 'Love'], ['報仇', 'Revenge'], ['嫉妒', 'Jealousy'], ['意外', 'By accident'], ['滅口', 'Silencing']] },
  { name: ['社會關係', 'Relationship'], opts: [['家人', 'Family'], ['朋友', 'Friend'], ['同事', 'Colleague'], ['陌生人', 'Stranger'], ['情人', 'Lover'], ['鄰居', 'Neighbour']] },
  { name: ['案發環境', 'Surroundings'], opts: [['擠擁', 'Crowded'], ['安靜', 'Quiet'], ['黑暗', 'Dark'], ['骯髒', 'Dirty'], ['奢華', 'Luxurious'], ['狹窄', 'Cramped']] },
  { name: ['兇器重量', 'Weight of the means'], opts: [['很輕', 'Very light'], ['輕', 'Light'], ['中等', 'Medium'], ['重', 'Heavy'], ['很重', 'Very heavy'], ['不確定', 'Unclear']] },
];
const W = (w) => tx(w[0], w[1]);

const R = {
  fs: { name: tx('法醫', 'Forensic Scientist'), team: 'good', emoji: '🧑‍🔬', desc: tx('知道真相，只能在場景卡上放子彈暗示。', 'Knows the truth; hints only by marking scene tiles.') },
  murderer: { name: tx('兇手', 'Murderer'), team: 'evil', emoji: '🔪', desc: tx('選擇兇器和關鍵證據，然後誤導大家。', 'Chooses the means and key evidence, then misleads.') },
  accomplice: { name: tx('幫兇', 'Accomplice'), team: 'evil', emoji: '🦹', desc: tx('知道兇手是誰，幫兇手脫罪。', 'Knows the murderer and helps them escape.') },
  witness: { name: tx('目擊者', 'Witness'), team: 'good', emoji: '👀', desc: tx('知道兇手和幫兇，但要小心不被發現。', 'Knows the murderer and accomplice but must stay hidden.') },
  investigator: { name: tx('調查員', 'Investigator'), team: 'good', emoji: '🕵️', desc: tx('根據法醫的線索破案。', 'Solves the case from the hints.') },
};

export const deception = engine({
  id: 'deception', min: 4, max: 12,
  roles: [{ id: 'accomplice', ...R.accomplice, max: 1 }, { id: 'witness', ...R.witness, max: 1 }],
  options: [
    { id: 'presentSec', label: tx('每人推理時間', 'Presentation per player'), min: 15, max: 120, step: 15, unit: 'sec', default: 30 },
  ],
  defaults: (n) => ({ accomplice: n >= 6 ? 1 : 0, witness: n >= 6 ? 1 : 0 }),
  extraCheck(s, n, errors) {
    if ((s.roles.accomplice || s.roles.witness) && n < 6) errors.push(tx('幫兇和目擊者需要 6 人或以上。', 'The Accomplice and Witness need 6+ players.'));
    if (s.roles.witness && !s.roles.accomplice) errors.push(tx('目擊者需要配合幫兇使用。', 'The Witness needs the Accomplice.'));
  },
  summary: (s, n) => tx(`${n} 位玩家 · 法醫 1 · 兇手 1${s.roles.accomplice ? ' · 幫兇 1' : ''}${s.roles.witness ? ' · 目擊者 1' : ''}`, `${n} players · Forensic Scientist · Murderer${s.roles.accomplice ? ' · Accomplice' : ''}${s.roles.witness ? ' · Witness' : ''}`),
  async run(g, setup) {
    const seats = g.range();
    const order = shuffle(seats);
    const fs = order[0];
    const murderer = order[1];
    const acc = setup.roles.accomplice ? order[2] : null;
    const wit = setup.roles.witness ? order[3] : null;
    const role = (s) => (s === fs ? 'fs' : s === murderer ? 'murderer' : s === acc ? 'accomplice' : s === wit ? 'witness' : 'investigator');
    const team = (s) => R[role(s)].team;
    const players = seats.filter((s) => s !== fs);
    const means = shuffle(MEANS);
    const clues = shuffle(CLUES);
    const hand = Object.fromEntries(players.map((s) => [s, { m: means.splice(0, 4), c: clues.splice(0, 4) }]));
    const handBoard = (mark) => ({
      kind: 'list', title: tx('每人的兇器 🔪 與證據 🔎', "Everyone's means 🔪 and clues 🔎"),
      rows: players.map((s) => ({ name: g.name(s), text: tx(`🔪 ${hand[s].m.map((w) => (mark && w === mark.m ? `【${w[0]}】` : w[0])).join('、')}\n🔎 ${hand[s].c.map((w) => (mark && w === mark.c ? `【${w[0]}】` : w[0])).join('、')}`, `🔪 ${hand[s].m.map((w) => (mark && w === mark.m ? `[${w[1]}]` : w[1])).join(', ')}\n🔎 ${hand[s].c.map((w) => (mark && w === mark.c ? `[${w[1]}]` : w[1])).join(', ')}`), tone: mark && s === murderer ? 'evil' : null })),
    });
    for (const s of seats) {
      const r = R[role(s)];
      const body = [r.desc];
      if (s === acc) body.push(tx(`兇手：${g.name(murderer)}`, `Murderer: ${g.name(murderer)}`));
      if (s === wit) body.push(tx(`壞人是 ${g.names([murderer, acc]).zh}（你不知道誰是兇手）`, `The bad guys are ${g.names([murderer, acc]).en} (you do not know which is which)`));
      if (s === murderer && acc) body.push(tx(`你的幫兇：${g.name(acc)}`, `Your accomplice: ${g.name(acc)}`));
      g.card(s, { emoji: r.emoji, title: r.name, team: r.team, body });
      if (body[1]) g.note(s, body[1]);
    }
    g.board(handBoard(null));
    g.phase(tx('查看身份', 'Your role'));
    await lookAtCards(g, tx(`${g.name(fs)} 是法醫（公開身份）。每人查看自己的身份，看完按「我記住了」。`, `${g.name(fs)} is the Forensic Scientist (public). Check your role and tap "Got it".`));

    // ---------- the murder ----------
    g.phase(tx('夜晚：兇手選擇', 'Night: the murder'), { night: true });
    const cardPick = (id, list, title) => ({ ...pickPanel({ id, title, items: list.map((w, i) => ({ id: `w${i}`, label: W(w), group: 'w' })), rules: [{ group: 'w', count: 1 }], confirm: tx('確定', 'Confirm') }), layout: 'words', cols: { w: 2 } });
    const mP = cardPick('m', hand[murderer].m, tx('🔪 選擇兇器', '🔪 Choose the means'));
    const a1 = await collect(g, { seats: [murderer], action: 'm', sec: 40, panel: () => mP, say: tx('天黑了。兇手請在手機選擇兇器和關鍵證據。', 'Night falls. Murderer, choose the means and key evidence on your phone.'), validate: (s, d) => (checkPick(mP, d.picked) ? Number(d.picked[0].slice(1)) : null) });
    const cP = cardPick('c', hand[murderer].c, tx('🔎 選擇關鍵證據', '🔎 Choose the key evidence'));
    const a2 = await collect(g, { seats: [murderer], action: 'c', sec: 40, panel: () => cP, validate: (s, d) => (checkPick(cP, d.picked) ? Number(d.picked[0].slice(1)) : null) });
    const sol = { m: hand[murderer].m[a1.get(murderer) ?? 0], c: hand[murderer].c[a2.get(murderer) ?? 0] };
    g.note(murderer, tx(`你選了：${sol.m[0]} + ${sol.c[0]}`, `You chose: ${sol.m[1]} + ${sol.c[1]}`));
    g.privBoard(fs, [{ kind: 'text', emoji: '🔪', title: tx('真相（只有你看到）', 'The truth (only you see it)'), big: tx(`${g.name(murderer)}：${sol.m[0]} + ${sol.c[0]}`, `${g.name(murderer)}: ${sol.m[1]} + ${sol.c[1]}`), small: true }, handBoard(sol)]);
    if (acc) {
      // The accomplice opens their eyes with the murderer and sees the choice too.
      const line = tx(`兇手選了：${sol.m[0]} + ${sol.c[0]}`, `The murderer chose: ${sol.m[1]} + ${sol.c[1]}`);
      g.card(acc, { emoji: R.accomplice.emoji, title: R.accomplice.name, team: 'evil', body: [R.accomplice.desc, tx(`兇手：${g.name(murderer)}`, `Murderer: ${g.name(murderer)}`), line] });
      g.note(acc, line);
      g.panel(acc, infoPanel(tx('🦹 兇手的選擇', "🦹 The murderer's choice"), [tx(`兇手：${g.name(murderer)}`, `Murderer: ${g.name(murderer)}`), line]));
      await g.say(tx('幫兇請看手機，記住兇手的選擇。', "Accomplice, check your phone and remember the murderer's choice."));
      await g.wait(6);
      g.clearPanels();
    }

    // ---------- scene tiles ----------
    const tiles = [CAUSE, PLACE, ...shuffle(SCENES).slice(0, 4)];
    const spare = shuffle(SCENES.filter((x) => !tiles.includes(x)));
    const marks = new Map();
    const sceneBoard = () => ({ kind: 'words', title: tx('法醫的場景卡（🎯 = 子彈）', 'Scene tiles (🎯 = bullet)'), cols: 2,
      items: tiles.map((t) => ({ label: tx(`${t.name[0]}：${marks.has(t) ? `🎯 ${t.opts[marks.get(t)][0]}` : '…'}`, `${t.name[1]}: ${marks.has(t) ? `🎯 ${t.opts[marks.get(t)][1]}` : '…'}`), mark: marks.has(t) })) });
    const showAll = () => g.board([sceneBoard(), handBoard(null)]);
    const fsMark = async (t, say) => {
      const p = { ...pickPanel({ id: 'tile', title: tx(`🎯 ${t.name[0]}`, `🎯 ${t.name[1]}`), text: tx(`真相：${sol.m[0]} + ${sol.c[0]}`, `Truth: ${sol.m[1]} + ${sol.c[1]}`), items: t.opts.map((o, i) => ({ id: `o${i}`, label: W(o), group: 'o' })), rules: [{ group: 'o', count: 1 }], confirm: tx('放子彈', 'Place bullet') }), layout: 'words', cols: { o: 2 } };
      const a = await collect(g, { seats: [fs], action: 'tile', sec: 60, panel: () => p, say, validate: (s, d) => (checkPick(p, d.picked) ? Number(d.picked[0].slice(1)) : null) });
      marks.set(t, a.get(fs) ?? Math.floor(random() * 6));
      showAll();
    };
    g.phase(tx('法醫給線索', 'The Forensic Scientist hints'));
    showAll();
    for (const [i, t] of tiles.entries()) await fsMark(t, i === 0 ? tx('天亮了。法醫請在手機為每張場景卡放子彈。', 'Morning. Forensic Scientist, place a bullet on each scene tile.') : null);

    // ---------- three rounds of presentations, then badges ----------
    const badge = new Set(players);
    let solved = null;
    for (let round = 1; round <= 3 && !solved && badge.size; round++) {
      g.setRound(round);
      if (round > 1) {
        g.phase(tx(`第 ${round} 輪：更換場景卡`, `Round ${round}: new scene tile`));
        const old = tiles.filter((t) => t !== CAUSE && t !== PLACE);
        const rp = pickPanel({ id: 'swap', title: tx('🔄 換走哪一張場景卡？', '🔄 Replace which tile?'), items: old.map((t, i) => ({ id: `t${i}`, label: W(t.name), group: 't' })), rules: [{ group: 't', count: 1 }], confirm: tx('換走', 'Replace') });
        const a = await collect(g, { seats: [fs], action: 'swap', sec: 45, panel: () => rp, say: tx('法醫請換走一張場景卡，放一張新的。', 'Forensic Scientist, replace one scene tile with a new one.'), validate: (s, d) => (checkPick(rp, d.picked) ? Number(d.picked[0].slice(1)) : null) });
        const gone = old[a.get(fs) ?? 0];
        const fresh = spare.pop();
        if (fresh) { tiles[tiles.indexOf(gone)] = fresh; marks.delete(gone); await fsMark(fresh, null); }
      }
      g.phase(tx(`第 ${round} 輪推理`, `Round ${round}: theories`));
      await g.say(tx(`第 ${round} 輪。每人輪流說出自己的推理。`, `Round ${round}. Everyone presents a theory in turn.`));
      await takeTurns(g, randomStart(players), setup.opts.presentSec, { label: tx('推理', 'Theory') });
      // Badge window
      const holders = players.filter((s) => badge.has(s));
      if (!holders.length) break;
      g.phase(tx('破案時間', 'Solve the case'));
      const ask = await collect(g, {
        seats: holders, action: 'try', sec: 30, label: tx('已決定', 'Decided'),
        say: tx('有徽章的人可以嘗試破案（每人只有一次機會）。', 'Badge holders may try to solve the case (one try each).'),
        panel: () => buttonsPanel('try', tx('🔎 要破案嗎？', '🔎 Solve now?'), tx('每人只有一次機會。猜錯就失去徽章。', 'One try each; a wrong guess loses your badge.'), [{ id: 'yes', label: tx('🔎 我要破案', '🔎 Solve'), style: 'primary' }, { id: 'no', label: tx('下一輪再說', 'Not yet') }]),
        validate: (s, d) => d.choice || null,
      });
      const solvers = holders.filter((s) => ask.get(s) === 'yes');
      if (!solvers.length) continue;
      const guesses = new Map();
      const sp = pickPanel({ id: 'who', title: tx('🔪 兇手是？', '🔪 Who is the murderer?'), items: playerItems(g, players), rules: [{ group: 'p', count: 1 }], confirm: tx('下一步', 'Next') });
      const who = await collect(g, { seats: solvers, action: 'who', sec: 40, panel: (s) => ({ ...sp, items: playerItems(g, players.filter((x) => x !== s)) }), say: tx(`${g.names(solvers).zh} 正在破案。`, `${g.names(solvers).en} ${solvers.length > 1 ? 'are' : 'is'} trying to solve it.`), validate: (s, d) => (d.picked?.length === 1 && players.includes(seatOf(d.picked[0])) && seatOf(d.picked[0]) !== s ? seatOf(d.picked[0]) : null) });
      const pickM = await collect(g, { seats: solvers.filter((s) => who.has(s)), action: 'gm', sec: 40, panel: (s) => cardPick('gm', hand[who.get(s)].m, tx(`🔪 ${g.name(who.get(s))} 的兇器是？`, `🔪 ${g.name(who.get(s))}'s means?`)), validate: (s, d) => (d.picked?.length === 1 ? Number(d.picked[0].slice(1)) : null) });
      const pickC = await collect(g, { seats: solvers.filter((s) => pickM.has(s)), action: 'gc', sec: 40, panel: (s) => cardPick('gc', hand[who.get(s)].c, tx(`🔎 ${g.name(who.get(s))} 的關鍵證據是？`, `🔎 ${g.name(who.get(s))}'s key evidence?`)), validate: (s, d) => (d.picked?.length === 1 ? Number(d.picked[0].slice(1)) : null) });
      for (const s of solvers) {
        badge.delete(s);
        if (!pickC.has(s)) continue;
        const t = who.get(s);
        const m = hand[t].m[pickM.get(s)];
        const c = hand[t].c[pickC.get(s)];
        guesses.set(s, { t, m, c });
        const ok = t === murderer && m === sol.m && c === sol.c;
        if (ok && !solved) solved = s;
        await g.say(tx(`${g.name(s)} 猜：${g.name(t)}，${m[0]} + ${c[0]}……${ok ? '正確！' : '錯了。'}`, `${g.name(s)} guesses ${g.name(t)}, ${m[1]} + ${c[1]}... ${ok ? 'correct!' : 'wrong.'}`));
      }
    }
    g.setRound(null);

    let winner = solved ? 'good' : 'evil';
    let witnessFound = false;
    if (solved && wit) {
      g.phase(tx('找出目擊者', 'Find the Witness'));
      const v = await vote(g, { voters: [murderer, acc].filter(Boolean), candidates: players.filter((s) => s !== murderer && s !== acc), sec: 60, title: tx('👀 誰是目擊者？', '👀 Who is the Witness?'), text: tx('案件破了！兇手和幫兇還可以找出目擊者反勝。', 'Case solved! The murderer and accomplice can still win by finding the Witness.') });
      const { top } = tally(v, seats);
      witnessFound = top.length === 1 && top[0] === wit;
      if (witnessFound) winner = 'evil';
    }
    g.setResult(winner);
    teamOutcomes(g, team, winner);
    g.board([sceneBoard(), handBoard(sol)]);
    g.privBoard(fs, null);
    g.reveal({
      rows: seats.map((s) => ({ seat: s, name: g.name(s), team: team(s), main: tx(`${R[role(s)].emoji} ${R[role(s)].name.zh}`, `${R[role(s)].emoji} ${R[role(s)].name.en}`) })),
      winner: winner === 'good' ? tx(`🎉 ${g.name(solved)} 破案！調查員勝利！`, `🎉 ${g.name(solved)} solved it! The investigators win!`)
        : witnessFound ? tx('🔪 兇手找到了目擊者，反敗為勝！', '🔪 The murderer found the Witness and wins!') : tx(`🔪 兇手 ${g.name(murderer)} 逃脫了！（${sol.m[0]} + ${sol.c[0]}）`, `🔪 The murderer ${g.name(murderer)} got away! (${sol.m[1]} + ${sol.c[1]})`),
      team: winner,
    });
    await g.say(winner === 'good' ? tx('調查員勝利！', 'The investigators win!') : tx('兇手勝利！', 'The murderer wins!'));
  },
});
