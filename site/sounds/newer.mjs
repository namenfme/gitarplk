import { amps, chorus, delay, distortion, fuzz, gate, overdrive, phaser, reverb, tight, wah } from './gear.mjs';

const { ac30, acoustic, hiwatt, jc120, rectifier, twin } = amps;
const BRIDGE = 'Bridge humbucker';
const NECK = 'Neck pickup';
const BOTH = 'Both pickups';
const ACOUSTIC = 'Steel-string acoustic';

const rat = (gain, tone, level) => distortion(gain, tone, level, 'ProCo RAT');

/* Superheaven ------------------------------------------------------- */

const JAR_GEAR = ['Equipboard: Taylor Madison (a list kept by fans)', 'https://equipboard.com/taylor-madison'];
const JAKE = ['Equipboard: Jake Clarke (a list kept by fans)', 'https://equipboard.com/pros/jake-clarke'];
const jar = {
  album: 'Jar',
  year: 2013,
  gear: 'Taylor Madison says in a video of the label that the album was made with a Hiwatt Custom 100, and that an old “op-amp” Big Muff is on the record.',
  sources: [JAR_GEAR],
};
const chrome = {
  album: 'Ours Is Chrome',
  year: 2015,
  gear: 'The gear of this album is not documented. Before it, Jar was made with a Hiwatt Custom 100 and a Big Muff. Later Taylor Madison kept a modified RAT for the rhythm, and Jake Clarke’s main guitar became a 1972-style Telecaster Thinline.',
  sources: [JAR_GEAR, JAKE],
};
const opAmp = (sustain, tone, volume) => fuzz(sustain, tone, volume, 'Op-amp Big Muff');

/* Fleshwater -------------------------------------------------------- */

const loved = {
  album: 'We’re Not Here to Be Loved',
  year: 2022,
  gear: 'The recording is not documented. On stage Anthony DiDio plays a Stratocaster with a Seymour Duncan JB at the bridge; his board has a Boss noise gate, a Boss delay, a Boss modulation pedal and a DigiTech pedal that shifts the tuning down.',
  sources: [['Equipboard: Anthony DiDio (a list kept by fans)', 'https://equipboard.com/pros/anthony-didio']],
};

/* Alex G ------------------------------------------------------------ */

const home = 'Alex G recorded much of his early music at home with a single USB microphone, a Samson Q1U, plugged into a laptop, and put it together in GarageBand. The guitar that people know him by is a Fender Jazzmaster. No source describes this album on its own.';
const ALEX = ['Mixdown: Alex G’s gear', 'https://mixdownmag.com.au/features/gear-rundown-alex-g/'];

export default [
  {
    artist: 'Superheaven',
    songs: [
      {
        title: 'Youngest Daughter',
        record: jar,
        tab: 559952,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: hiwatt, set: '3 5 5 6 5 3', tip: 'Clean, but loud enough to push back when you strum harder.' },
          { name: 'Chorus', pickup: BRIDGE, amp: hiwatt, set: '4 6 5 6 5 2', pedals: [opAmp(7, 4, 7)], tip: 'Fuzz into a clean loud amp, not into a distorted one. Full chords, let them bleed together.' },
        ],
      },
      {
        title: 'Life in a Jar',
        record: jar,
        tab: 865609,
        tuning: 'C# G# C# F# A# D#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: hiwatt, set: '4 6 5 6 5 1', pedals: [opAmp(8, 4, 7)], tip: 'Drop tuning and fuzz make plenty of bass. If it gets muddy, turn down the tone of the amp and not the fuzz.' }],
      },
      {
        title: 'Leach',
        record: chrome,
        tab: 664462,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Heavy part', pickup: BRIDGE, amp: hiwatt, set: '4.5 6 5 6 5 1', pedals: [rat(7, 5, 7)], tip: 'Slow and wide. Play all six strings and keep the drums in your ear.' },
          { name: 'Clean part', pickup: NECK, amp: hiwatt, set: '2.5 5 5 6 5 3', tip: 'Turn the guitar down to 6. The amp settings can stay.' },
        ],
      },
      {
        title: 'Room',
        record: chrome,
        tab: 1834221,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Clean part', pickup: NECK, amp: hiwatt, set: '2.5 5 5 6 5 4', pedals: [chorus(2, 3, 'Any chorus')], tip: 'Pick the chords one string at a time and let them ring.' },
          { name: 'Heavy part', pickup: BRIDGE, amp: hiwatt, set: '4.5 6 5 6 5 1', pedals: [opAmp(7, 4, 7)], tip: 'Step in on the first beat and hold the chords. The melody sits on the top two strings.' },
        ],
      },
    ],
  },
  {
    artist: 'Fleshwater',
    songs: [
      {
        title: 'Foreign',
        record: loved,
        tab: 640304,
        tuning: 'B F# B E G# C#',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 5.5 5.5 6.5 6 1', pedals: [gate(4), tight], tip: 'Heavy low chords with a melody on top. Let the high strings ring over the mute.' }],
      },
      {
        title: 'Kiss the Ladder',
        record: loved,
        tab: 603261,
        tuning: 'B F# B E G# C#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: rectifier, set: '7.5 5.5 5 7 6 0', pedals: [gate(5), tight], tip: 'It is a short song: full force from the first bar.' },
          { name: 'Lead', pickup: BRIDGE, amp: rectifier, set: '7 5 6 7 6 3', pedals: [wah('Open and close it slowly'), delay(350, 3, 3)], tip: 'More of a siren than a solo. Hold the notes and let the wah change them.' },
        ],
      },
      {
        title: 'Closet',
        record: loved,
        tab: 913470,
        parts: 'electric bass drums synth',
        tuning: 'B F# B E G# C#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: rectifier, set: '7.5 5.5 5 7 6 0', pedals: [gate(5), tight], tip: 'Fast changes. Mute with the edge of the hand and lift it only on the accents.' },
          { name: 'Background', pickup: NECK, amp: rectifier, set: '5 5 5 6 5 4', pedals: [phaser(2)], tip: 'Quiet, behind everything else. You should miss it when it is gone.' },
        ],
      },
      {
        title: 'Woohoo',
        record: loved,
        tab: 635096,
        tuning: 'A E A D F# B',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: rectifier, set: '7 5 5.5 6.5 6 1', pedals: [tight, gate(4)], tip: 'Drop A on six strings: use a heavy set, or the low string flaps. Middle up, bass down.' }],
      },
    ],
  },
  {
    artist: 'julie',
    songs: [
      {
        title: 'flutter',
        record: {
          album: 'flutter (single)',
          year: 2020,
          gear: 'The recording is not documented. On stage guitarist Keyan Pourzand has been seen with a 1965-style Fender Jazzmaster and with a Fender Twin Reverb and a Vox AC30, among other amps.',
          sources: [['Equipboard: Keyan Pourzand (a list kept by fans)', 'https://equipboard.com/pros/keyan-zand']],
        },
        tab: 572335,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Quiet part', pickup: BOTH, amp: twin, set: '3 5 5 6 5 4', pedals: [reverb(6, 3)], tip: 'Loose strumming. Rest your hand on the vibrato bar and let the chords bend a little.' },
          { name: 'Loud part', pickup: 'Bridge pickup', amp: twin, set: '5 5 6 6 5 3', pedals: [rat(8, 5, 8), reverb(6, 4)], tip: 'Distortion first, reverb after it. Let the feedback in between the chords.' },
        ],
      },
    ],
  },
  {
    artist: 'Panchiko',
    songs: [
      {
        title: 'Stabilisers for Big Boys',
        record: { album: 'D>E>A>T>H>M>E>T>A>L', year: 2000 },
        tab: 963014,
        parts: 'electric acoustic bass drums synth',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Clean guitar', pickup: BOTH, amp: twin, set: '2.5 4 5 6 5 4', pedals: [chorus(2, 4, 'Any chorus')], tip: 'Bright and simple. Old tape wobbles a little, and the chorus does that for you.' },
          { name: 'Loud guitar', pickup: 'Bridge pickup', amp: ac30, set: '5 5 6 6 5 2', pedals: [overdrive(6, 5, 7)], tip: 'Overdrive, not heavy distortion. The chords should still have notes in them.' },
        ],
      },
      {
        title: 'Laputa',
        record: { album: 'D>E>A>T>H>M>E>T>A>L', year: 2000 },
        tab: 613870,
        parts: 'acoustic electric bass drums keys',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Acoustic', pickup: ACOUSTIC, amp: acoustic, set: '4 5 5 3', tip: 'Even strumming, not too bright: the samples need the room on top.' },
          { name: 'Lead', pickup: 'Bridge pickup', amp: ac30, set: '5 5 6 6 5 3', pedals: [fuzz(6, 5, 6), delay(350, 3, 3)], tip: 'Long notes behind the voice. Turn the guitar down between them.' },
        ],
      },
    ],
  },
  {
    artist: 'Alex G',
    songs: [
      {
        title: 'Mary',
        record: { album: 'Trick', year: 2012, gear: home, sources: [ALEX] },
        tab: 531015,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Rhythm', pickup: NECK, amp: jc120, set: '2.5 5 6 5 4 2', tip: 'Dry and close, like a guitar in a small room. A little out of time is fine.' },
          { name: 'Lead', pickup: BOTH, amp: jc120, set: '4 4 6 6 5 2', tip: 'It doubles the voice. Play it plainly and let it clip a bit.' },
        ],
      },
      {
        title: 'Things to Do',
        record: { album: 'Race', year: 2010, gear: home, sources: [ALEX] },
        tab: 588256,
        parts: 'acoustic keys',
        tuning: 'E A D G B E',
        sounds: [{ name: 'Whole song', pickup: ACOUSTIC, amp: acoustic, set: '4 6 5 1', tip: 'One microphone, close to the 12th fret, in an ordinary room. No effects at all.' }],
      },
    ],
  },
  {
    artist: 'TV Girl',
    songs: [
      {
        title: 'Hate Yourself',
        record: { album: 'French Exit', year: 2014 },
        tab: 646810,
        parts: 'electric acoustic drums keys',
        tuning: 'E A D G B E',
        sounds: [{ name: 'Whole song', pickup: BOTH, amp: twin, set: '3 4 6 6 5 3', pedals: [reverb(4, 3, 'Any spring reverb')], tip: 'The song is built from samples. Keep the guitar small and mid-heavy, as if it came from an old record.' }],
      },
    ],
  },
  {
    artist: 'my dead girlfriend',
    songs: [
      {
        title: '手を振って (Te wo Futte)',
        record: { album: 'Hades (the Nine Stages of Change at the Deceased Remains)', year: 2015 },
        tab: 3727849,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Wall of guitars', pickup: 'Bridge pickup', amp: jc120, set: '3 5 5 6 5 4', pedals: [fuzz(8, 5, 7), reverb(8, 5)], tip: 'Fuzz into reverb into a clean amp. Strum without a break and let the chords blur.' },
          { name: 'Melody', pickup: NECK, amp: jc120, set: '3 4 6 6 5 5', pedals: [rat(5, 5, 7), delay(400, 4, 4)], tip: 'Simple notes, high on the neck, just above the wall.' },
        ],
      },
    ],
  },
  {
    artist: 'MASS OF THE FERMENTING DREGS',
    songs: [
      {
        title: 'Aoi, Koi, Daidaiiro no Hi',
        record: { album: 'World Is Yours', year: 2009 },
        tab: 1317120,
        tuning: 'E A D G B E',
        sounds: [{ name: 'Whole song', pickup: 'Bridge pickup', amp: ac30, set: '6 5 6 7 6 2', pedals: [overdrive(6, 6, 7)], tip: 'Bright and fast with open strings in the chords. The bass is overdriven as well, so leave the lows to it.' }],
      },
    ],
  },
  {
    artist: 'Daughter Bat & the Lip Stings',
    songs: [
      {
        title: 'RAT$',
        record: { album: 'Down Bad', year: 2022 },
        tab: 2598565,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: ac30, set: '6 6 6 6 5 1', pedals: [rat(7, 5, 7)], tip: 'Short and dirty. Turn the drive up until the chord just stays a chord.' }],
      },
    ],
  },
];
