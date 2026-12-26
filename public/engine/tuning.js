/**
 * Names for tunings: "Eb standard", "Drop D", and the notes of the strings,
 * spelled the way guitarists write them.
 */

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

const pitchClass = (midi) => ((midi % 12) + 12) % 12;

/** Steps between neighbouring strings, from the highest string down. */
const steps = (strings) => strings.slice(1).map((pitch, i) => strings[i] - pitch).join(' ');

const STANDARD = new Set(['5 4 5 5 5', '5 4 5 5 5 5', '5 4 5 5 5 5 5', '5 5 5', '5 5 5 5', '5 5 5 5 5']);
const DROPPED = new Set(['5 4 5 5 7', '5 4 5 5 5 7', '5 4 5 5 5 5 7', '5 5 7', '5 5 5 7']);
/** Whether this tuning reads better in flats (E♭ standard and its neighbours). */
function inFlats(strings) {
  const lowest = pitchClass(strings[strings.length - 1]);
  return STANDARD.has(steps(strings)) ? [3, 8, 10].includes(lowest) : false;
}

/** Note names of the open strings, highest string first. */
export function stringNames(strings) {
  const names = inFlats(strings) ? FLATS : SHARPS;
  return strings.map((pitch) => names[pitchClass(pitch)]);
}

/** "Standard tuning", "E♭ standard", "Drop C♯", "Open G", or just the notes, low to high. */
export function tuningName(strings) {
  if (!strings || !strings.length) return '';
  const names = stringNames(strings);
  const low = names[names.length - 1];
  const pattern = steps(strings);
  if (STANDARD.has(pattern)) {
    const plain = (strings.length === 6 && strings[5] === 40) || (strings.length === 4 && strings[3] === 28) || (strings.length === 5 && strings[4] === 23) || (strings.length === 7 && strings[6] === 35);
    return plain ? 'Standard tuning' : `${low} standard`;
  }
  if (DROPPED.has(pattern)) return `Drop ${low}`;
  if (pattern === '3 4 5 7 5') return `Open ${names[2]}`; // D B G D G D
  if (pattern === '5 3 4 5 7') return `Open ${low}`; // D A F♯ D A D
  if (pattern === '5 2 5 5 7' && low === 'D') return 'DADGAD';
  return `${names.slice().reverse().join(' ')} tuning`;
}
