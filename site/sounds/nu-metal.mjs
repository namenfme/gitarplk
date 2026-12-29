import { amps, chorus, delay, gate, phaser, pitch, tight, wah } from './gear.mjs';

const { acoustic, jc120, rectifier, triple } = amps;
const BRIDGE = 'Bridge humbucker';
const NECK = 'Neck humbucker';

/* Linkin Park ------------------------------------------------------- */

const LP = ['Thomann: the Linkin Park signature sound', 'https://www.thomannmusic.com/blog/gear/the-linkin-park-signature-sound-amps-guitars-secrets/'];
const hybrid = {
  album: 'Hybrid Theory',
  year: 2000,
  gear: 'Brad Delson recorded the album with a PRS CE24. His amp is a Mesa/Boogie Dual Rectifier, and a Boss NS-2 keeps it quiet between the notes. On this tour the pedals went straight into the amps.',
  sources: [LP],
};
const meteora = {
  album: 'Meteora',
  year: 2003,
  gear: 'For the first time Brad Delson mixed two amps: his Mesa/Boogie Dual Rectifier and an old Marshall Super Lead. After Hybrid Theory he had moved from the PRS CE24 to a Custom 24. A Boss NS-2 kills the noise, and there are two CS-3 compressors, a chorus and a flanger on his board.',
  sources: [LP],
};

/* System of a Down -------------------------------------------------- */

const toxicity = {
  album: 'Toxicity',
  year: 2001,
  gear: 'Daron Malakian brought more guitars than on the first album: baritone Ibanez Icemans, a Gibson SG and a Les Paul, mostly for the metal riffs. In these years his amp was a Mesa/Boogie Triple Rectifier. The strings were 10 to 52.',
  sources: [['Thomann: the System of a Down sound', 'https://www.thomannmusic.com/blog/gear/system-of-a-down-guitars-amps-the-soad-sound/']],
};

/* Korn -------------------------------------------------------------- */

const TRACKS = ['MusicRadar: Munky on Korn’s debut, track by track', 'https://www.musicradar.com/news/guitars/james-munky-shaffer-talks-korns-debut-album-track-by-track-it-blew-people-away-629737'];
const KORN_RIG = ['MusicRadar: Korn rig tour', 'https://www.musicradar.com/news/guitars/rig-tour-korn-634777'];
const korn = {
  album: 'Korn',
  year: 1994,
  gear: 'Munky and Head play Ibanez seven-strings. The odd noises are feedback or notes from the very end of the neck: the band did not use a Whammy pedal before Follow the Leader. The wobbling chorus on Munky’s board since this album is an Ibanez BC-9.',
  sources: [TRACKS, KORN_RIG],
};
const leader = {
  album: 'Follow the Leader',
  year: 1998,
  gear: 'Ibanez seven-strings into Mesa/Boogie Triple Rectifiers with the middle turned up, so that the low notes stay readable. From this album on a DigiTech XP100 Whammy and a Uni-Vibe belong to Munky’s pedals.',
  sources: [KORN_RIG, ['Line 6: Munky’s Follow the Leader tour rig', 'https://line6.com/tone-templates-diagrams/james-_munky_-shaffer--follow-the-leader-tour-rig.html']],
};

/* Limp Bizkit ------------------------------------------------------- */

const WES = ['Line 6: Wes Borland’s Significant Other tour rig', 'https://line6.com/tone-templates-diagrams/wes-borland--significant-other-tour-rig.html'];
const TOUR = 'a seven-string tuned C♯ F♯ B E G♯ C♯ C♯, a Mesa/Boogie Dual Rectifier for the heavy sounds, a Roland JC-120 for the clean ones, an MXR Phase 90 and a Boss chorus';
const dollar = { album: 'Three Dollar Bill, Y’all', year: 1997, gear: `No reliable source names the gear on this album. For the next tour Wes Borland’s rig is known: ${TOUR}.`, sources: [WES] };
const significant = { album: 'Significant Other', year: 1999, gear: `Wes Borland’s rig on the tour for this album: ${TOUR}. The recording itself is not documented.`, sources: [WES] };

export default [
  {
    artist: 'Linkin Park',
    songs: [
      {
        title: 'One Step Closer',
        record: hybrid,
        tab: 312,
        parts: 'electric bass drums synth',
        tuning: 'C# G# C# F# A# D#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: rectifier, set: '7 6 4 7 6 0', pedals: [gate(6)], tip: 'Mute hard, let go for the high notes. If you can record, play the part twice, left and right.' },
          { name: 'Chorus', pickup: BRIDGE, amp: rectifier, set: '7 6 5 6.5 6 0', pedals: [gate(4)], tip: 'Full chords. A little more middle keeps them in front of the vocals.' },
        ],
      },
      {
        title: 'Somewhere I Belong',
        record: meteora,
        tab: 84408,
        parts: 'electric acoustic bass drums keys synth',
        tuning: 'A# D# G# C# F# A#',
        tuningNote: 'Mike Shinoda’s guitar in the tab has the B string at F, not at F♯.',
        sounds: [
          { name: 'Heavy part', pickup: BRIDGE, amp: rectifier, set: '7 5 5 6.5 6 0', pedals: [tight, gate(5)], tip: 'So low that heavy strings are a must. Turn the bass down until you hear the note and not only the rumble.' },
          { name: 'Intro sample', pickup: 'Steel-string acoustic', amp: acoustic, set: '3 5 7 4', pedals: [chorus(2, 3, 'Boss CE-5')], tip: 'Pick it plainly, then reverse the recording in your phone or computer to get the sucking sound.' },
        ],
      },
      {
        title: 'Lying from You',
        record: meteora,
        tab: 11928,
        parts: 'electric bass drums synth',
        tuning: 'C# G# C# F# A# D#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 6 5 6.5 6 0', pedals: [gate(6)], tip: 'The guitar enters like another sample: in at once, out at once. Trust the gate.' }],
      },
      {
        title: 'Faint',
        record: meteora,
        tab: 502,
        parts: 'electric bass drums synth',
        tuning: 'C# G# C# F# A# D#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 6 5 7 6 0', pedals: [gate(5)], tip: 'Fast and light. Use small strokes from the wrist and a little less gain than feels natural.' }],
      },
      {
        title: 'Figure.09',
        record: meteora,
        tab: 11442,
        parts: 'electric bass drums synth',
        tuning: 'C# G# C# F# A# D#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 6 4.5 7 6 0', pedals: [gate(6)], tip: 'Dead stops between the chords. Lift the fretting hand and mute with both.' }],
      },
    ],
  },
  {
    artist: 'System of a Down',
    songs: [
      {
        title: 'Prison Song',
        record: toxicity,
        tab: 18824,
        parts: 'electric acoustic bass drums',
        tuning: 'C G C F A D',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: triple, set: '7 6 5 6.5 6 0', pedals: [gate(7)], tip: 'The silences are the riff. Count them out loud before you add the distortion.' }],
      },
      {
        title: 'Needles',
        record: toxicity,
        tab: 19180,
        parts: 'electric acoustic bass drums keys',
        tuning: 'C G C F A D',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: triple, set: '7 6 5 6.5 6 0', pedals: [gate(5)], tip: 'Drop C puts the chords under one finger, so your hand is free for the quick jumps.' }],
      },
      {
        title: 'Deer Dance',
        record: toxicity,
        tab: 63703,
        parts: 'electric bass drums synth',
        tuning: 'C G C F A D',
        sounds: [
          { name: 'Heavy part', pickup: BRIDGE, amp: triple, set: '7 6 5 6.5 6 0', pedals: [gate(5)], tip: 'Swing it like a dance. The accents matter more than the speed.' },
          { name: 'Quiet verse', pickup: NECK, amp: triple, set: '2 5 5 6 5 2', tip: 'Clean and dry, light picking, ready to jump back.' },
        ],
      },
      {
        title: 'Forest',
        record: toxicity,
        tab: 18625,
        tuning: 'C G C F A D',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: triple, set: '7 6 5.5 6.5 6 1', tip: 'Strum it wide open. This one lives from big chords, not from palm mutes.' }],
      },
      {
        title: 'ATWA',
        record: toxicity,
        tab: 85995,
        parts: 'electric acoustic bass drums',
        tuning: 'C G C F A D',
        sounds: [
          { name: 'Quiet verse', pickup: NECK, amp: triple, set: '2 5 5 5.5 5 3', pedals: [chorus(2, 3, 'Any chorus')], tip: 'Pick the chords slowly and let the low C ring under them.' },
          { name: 'Chorus', pickup: BRIDGE, amp: triple, set: '7 6 5 6.5 6 1', tip: 'It comes suddenly and with full force. Switch the pickup and the channel together.' },
          { name: 'Solo', pickup: BRIDGE, amp: triple, set: '7 5 6 6 6 3', pedals: [delay(380, 3, 3)], tip: 'A short singing melody. Keep the vibrato even.' },
        ],
      },
    ],
  },
  {
    artist: 'Korn',
    songs: [
      {
        title: 'Ball Tongue',
        record: korn,
        tab: 29436,
        tuning: 'A D G C F A D',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: triple, set: '7 7 6 6 5 0', pedals: [gate(4)], tip: 'Let the low string slap back a little. A clean, tidy riff is wrong here.' },
          { name: 'High noises', pickup: BRIDGE, amp: triple, set: '7 4 6 7 7 3', pedals: [chorus(7, 9, 'Ibanez BC-9')], tip: 'Two dissonant notes at the end of the neck through a chorus that wobbles far too much.' },
        ],
      },
      {
        title: 'Got the Life',
        record: leader,
        tab: 347,
        parts: 'electric bass drums synth',
        tuning: 'A D G C F A D',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: triple, set: '7 6 7 6 5 0', pedals: [gate(5)], tip: 'It is a disco beat. Play tight sixteenths and leave the first beat to the kick drum.' },
          { name: 'Verse noises', pickup: BRIDGE, amp: triple, set: '6 4 6 7 6 3', pedals: [pitch('One octave up, in short stabs', 'DigiTech XP100'), phaser(4, 'Uni-Vibe')], tip: 'Few notes, a lot of movement. One guitar makes the noise, the other one holds the rhythm.' },
        ],
      },
      {
        title: 'Reclaim My Place',
        record: leader,
        tab: 40911,
        tuning: 'A D G C F A D',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: triple, set: '7 6 7 6 5 0', pedals: [gate(5)], tip: 'Middle up, not down: that is what makes the low A readable.' },
          { name: 'Clean part', pickup: NECK, amp: triple, set: '2 5 6 6 5 3', pedals: [chorus(5, 6, 'Ibanez BC-9')], tip: 'Quiet, out of tune on purpose, and always moving.' },
        ],
      },
    ],
  },
  {
    artist: 'Limp Bizkit',
    songs: [
      {
        title: 'Pollution',
        record: dollar,
        tab: 493,
        parts: 'electric bass drums synth',
        tuning: 'C# F# B E G# C#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: rectifier, set: '7 6 4.5 7 6 0', pedals: [gate(5)], tip: 'Jump with the drums. Short notes, big accents.' },
          { name: 'Clean part', pickup: NECK, amp: jc120, set: '2 4 5 6 5 3', pedals: [phaser(3)], tip: 'Tap or pick lightly and let the phaser turn slowly.' },
        ],
      },
      {
        title: 'Just Like This',
        record: significant,
        tab: 11693,
        parts: 'electric bass drums synth',
        tuning: 'C# F# B E G# C#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 6 5 7 6 0', pedals: [gate(5)], tip: 'Funk with a heavy amp. The ghost notes between the chords are the groove, so do not mute them away.' }],
      },
      {
        title: 'Nobody Like You',
        record: significant,
        tab: 11479,
        tuning: 'C# F# B E G# C# E',
        tuningNote: 'The clean guitar in the tab has six strings: C♯ F♯ B E G♯ C♯.',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: rectifier, set: '7.5 6 5 6.5 6 0', pedals: [gate(5)], tip: 'Dark and slow. Hold back the tempo and hit the low string like a drum.' },
          { name: 'Clean part', pickup: NECK, amp: jc120, set: '2 4 5 6 5 5', pedals: [chorus(3, 5, 'Boss CE-300'), delay(400, 3, 3)], tip: 'Thin and cold: more treble than you would choose on your own.' },
        ],
      },
    ],
  },
  {
    artist: 'Snot',
    songs: [
      {
        title: 'The Box',
        record: { album: 'Get Some', year: 1997 },
        tab: 689527,
        tuning: 'C# G# C# F# A# D#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 6 5.5 6.5 6 0', pedals: [gate(4)], tip: 'Punk speed with a funk right hand. Keep the gain at 7 and the picking loose.' }],
      },
      {
        title: 'Stoopid',
        record: { album: 'Get Some', year: 1997 },
        tab: 674431,
        tuning: 'C# G# C# F# A# D#',
        sounds: [
          { name: 'Clean funk part', pickup: 'Both pickups', amp: jc120, set: '3 4 5 7 6 1', pedals: [wah('In time with the hi-hat, for the fills')], tip: 'Sixteenth notes, mostly muted. Dry and bright.' },
          { name: 'Heavy part', pickup: BRIDGE, amp: rectifier, set: '7 6 5.5 6.5 6 0', pedals: [gate(4)], tip: 'The same groove, only bigger. Do not speed up when the distortion comes in.' },
        ],
      },
    ],
  },
  {
    artist: 'Primer 55',
    songs: [
      {
        title: 'Supa Freak Love',
        record: { album: 'Introduction to Mayhem', year: 2000 },
        tab: 572918,
        tuning: 'C# G# C# F# A# D#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7.5 6 4.5 7 6 0', pedals: [gate(5)], tip: 'Bounce on the low string and leave holes for the voice.' }],
      },
    ],
  },
  {
    artist: 'Design19',
    songs: [
      {
        title: 'Stairs',
        tab: 1639715,
        parts: 'electric bass drums keys',
        tuning: 'C# G# C# F# A# D#',
        sounds: [
          { name: 'Heavy part', pickup: BRIDGE, amp: rectifier, set: '7 6 5 6.5 6 0', pedals: [gate(4)], tip: 'Two guitars play this. With one, take the lower part and add a bit more middle.' },
          { name: 'Quiet part', pickup: NECK, amp: jc120, set: '2 5 5 6 5 4', pedals: [chorus(2, 4, 'Boss CE-2')], tip: 'Clean, slow and wide.' },
        ],
      },
    ],
  },
];
