/** Four bars for the home page, written for this site. */

import { readSong, BASS, DRUMS, ELECTRIC, GUITAR } from './notation.js';

export const demoSong = () =>
  readSong({
    title: 'Six strings',
    tempo: 104,
    parts: [
      {
        name: 'Guitar',
        ...ELECTRIC,
        bars: [
          '8 6.0 | 8 6.0p | 16 5.0h | 16 5.2 | 8 4.2 | 8 4.0 | 8 5.2 | 4 6.3v',
          '8 6.0 | 8 6.0p | 16 5.0h | 16 5.2 | 8 4.2 | 8 4.5h | 8 4.4s | 4 4.2v',
          '4. 5.3 4.5 | 8 5.2 4.4 | 4 6.3 5.5 | 8 6.0p | 8 6.0p',
          '4 5.0 4.2 3.2 | 8 5.0x 4.0x | 8 5.0 4.2 | 8 2.8b | 8 2.5 | 8 3.7h | 8 3.5',
        ],
      },
      {
        name: 'Bass',
        ...BASS,
        bars: [
          '8 4.0 | 8 4.0 | 8 3.0 | 8 3.2 | 8 2.2 | 8 2.0 | 4 4.3v',
          '8 4.0 | 8 4.0 | 8 3.0 | 8 3.2 | 8 2.5h | 8 2.4 | 4 2.2v',
          '4. 3.3 | 8 3.2 | 4 4.3 | 8 4.0 | 8 4.0',
          '4 3.0 | 8 3.0x | 8 3.0 | 8 3.3 | 8 3.2 | 8 3.0 | 8 4.3',
        ],
      },
      {
        name: 'Drums',
        ...DRUMS,
        bars: [
          '8 49 36 | 8 42 | 8 42 38 | 8 42 36 | 8 42 | 8 42 36 | 8 42 38 | 8 42',
          '8 42 36 | 8 42 36 | 8 42 38 | 8 42 | 8 42 36 | 8 42 36 | 8 42 38 | 8 46',
          '8 49 36 | 8 42 | 8 42 38 | 8 42 36 | 8 42 36 | 8 42 | 8 42 38 | 8 42 36',
          '8 42 36 | 8 42 | 8 42 38 | 8 42 | 16 38 | 16 38 | 16 48 | 16 48 | 16 45 | 16 45 | 16 43 | 16 43',
        ],
      },
      // Silent in the song: the strings behind the headline are played on it.
      { name: 'Strings', ...GUITAR, bars: [] },
    ],
  });

export const STRINGS_PART = 3;
