/** The strings of a song's tuning: press one to hear it and tune by ear. */

import { readSong, GUITAR } from './notation.js';
import { buildTape } from '../engine/tape.js';
import { SoundEngine } from '../engine/sound/engine.js';

const RINGS = 2.6; // seconds

export function initPegs() {
  const pegs = [...document.querySelectorAll('.peg')];
  if (!pegs.length) return null;
  const engine = new SoundEngine(); // opens with the first press
  engine.setSong(buildTape(readSong({ parts: [{ name: 'Strings', ...GUITAR, bars: ['1'] }] })));
  const timers = new Map();

  pegs.forEach((peg, i) => {
    peg.addEventListener('click', async () => {
      clearTimeout(timers.get(peg));
      peg.classList.add('sounds');
      await engine.open();
      await engine.supply(['plucks']);
      engine.touch({ track: 0, midi: Number(peg.dataset.midi), lane: pegs.length - i, velocity: 0.85, seconds: RINGS });
      timers.set(peg, setTimeout(() => peg.classList.remove('sounds'), RINGS * 1000));
    });
  });
  return engine;
}
