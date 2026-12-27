// Every game that can be played as a phone room, by game id.

import cheese from './cheese.js';
import onuw from './onuw.js';
import { spyfall, undercover, chameleon, insider, werewords } from './wordgames.js';
import { justOne, fakeArtist, codenames, wavelength } from './wordplay.js';
import { resistance, avalon, secretHitler } from './teams.js';
import { werewolf, mafia } from './night.js';
import { deception } from './deception.js';
import { charades, fishbowl, picker, timer } from './party.js';
import { blanks, mindMeld, estimate, storyChain } from './fresh.js';
import { pictureChain, oddQuestion, minority, squads } from './crowd.js';
import { phonyExperts } from './experts.js';
import { giftSwap } from './gifts.js';
import { mostLikely, herd, reaction, lowest, drawGuess, rps, liarsDice, truthDare, twoTruths, wouldYouRather, numberBomb } from './endless.js';

const LIST = [
  cheese, onuw, avalon, werewolf, undercover, spyfall, codenames, werewords, mafia, resistance,
  wavelength, justOne, chameleon, deception, secretHitler, insider, fakeArtist, fishbowl, charades,
  drawGuess, mostLikely, herd, wouldYouRather, twoTruths, truthDare, reaction, lowest, rps, liarsDice, numberBomb,
  blanks, mindMeld, estimate, storyChain, pictureChain, oddQuestion, minority, squads, phonyExperts, giftSwap,
  picker, timer,
];

export const ROOM_GAMES = Object.fromEntries(LIST.map((e) => [e.id, e]));
/** Games that exist only as phone rooms (no single-device mode). */
export const ROOM_ONLY = ['draw-guess', 'most-likely', 'herd', 'would-rather', 'two-truths', 'truth-dare', 'reaction', 'lowest', 'rps', 'liars-dice', 'number-bomb', 'blanks', 'mind-meld', 'estimate', 'story-chain', 'picture-chain', 'odd-question', 'minority', 'squads', 'phony-experts', 'gift-swap'];
