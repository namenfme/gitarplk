import { amps, chorus, delay, gate, reverb, tight } from './gear.mjs';

const { jc120, jmp1 } = amps;
const BRIDGE = 'Bridge humbucker';
const NECK = 'Neck pickup';

const LITTLE_DARKNESS = ['Premier Guitar: Deftones, a little darkness', 'https://www.premierguitar.com/artists/deftones-a-little-darkness'];
const STEF = ['MusicRadar: Stephen Carpenter, part two', 'https://www.musicradar.com/totalguitar/interview-deftones-guitarist-stef-carpenter-part-two-252977'];

const RIG = 'In 2010 Stephen Carpenter said that his rig had not changed for ten years: a Marshall JMP-1 preamp into a Marshall tube power amp, with one Rocktron effects unit.';

const adrenaline = {
  album: 'Adrenaline',
  year: 1995,
  gear: 'No reliable source names the gear on this album. Stephen Carpenter was still a six-string player then; the sevens and eights came later. The settings follow the Marshall rack that he calls the core of his sound.',
  sources: [STEF],
};
const pony = {
  album: 'White Pony',
  year: 2000,
  gear: `Stephen Carpenter played a standard-scale seven-string all through this album, set up like his six-strings, with an extra high E string on top as a drone. ${RIG} Chino Moreno began to play guitar with the band here; he thinks it was a Gibson SG.`,
  sources: [LITTLE_DARKNESS, STEF],
};
const wrist = {
  album: 'Saturday Night Wrist',
  year: 2006,
  gear: `For this album Stephen Carpenter dropped the lowest string of his seven-string to F♯. ${RIG}`,
  sources: [LITTLE_DARKNESS, STEF],
};
const diamond = {
  album: 'Diamond Eyes',
  year: 2010,
  gear: `The first album with an eight-string: Stephen Carpenter kept the tuning that the guitar came with, a low F♯ under the seven usual strings. ${RIG} Chino Moreno likes his gear simple, usually a Gibson SG.`,
  sources: [LITTLE_DARKNESS, STEF],
};

export default [
  {
    artist: 'Deftones',
    songs: [
      {
        title: 'Nosebleed',
        record: adrenaline,
        tab: 29234,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: jmp1, set: '7.5 6 5 7 6 0', pedals: [gate(5)], tip: 'Stop the strings together with the kick drum. The pauses are part of the riff.' },
          { name: 'Quiet part', pickup: NECK, amp: jmp1, set: '2 5 5 6 5 3', pedals: [chorus(2, 4, 'Boss CE-2')], tip: 'Turn the guitar down instead of changing the channel and the way back is one move.' },
        ],
      },
      {
        title: 'Root',
        record: adrenaline,
        tab: 29211,
        tuning: 'E A D G B E',
        sounds: [{ name: 'Riff', pickup: BRIDGE, amp: jmp1, set: '7.5 6 4.5 7 6 0', pedals: [gate(5)], tip: 'It bounces: play slightly behind the drums and cut the chords short.' }],
      },
      {
        title: 'Elite',
        record: pony,
        tab: 22750,
        parts: 'electric bass drums synth',
        tuning: 'C G C F A D',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: jmp1, set: '8 6 4 7 7 0', pedals: [gate(6)], tip: 'One finger for the chords and a hard right hand. Keep the bass knob under 7 or the low C turns to mud.' }],
      },
      {
        title: 'Digital Bath',
        record: pony,
        tab: 22734,
        parts: 'electric bass drums synth',
        tuning: 'C G C F A D',
        sounds: [
          { name: 'Verse (Chino)', pickup: NECK, amp: jc120, set: '2 5 5 6 5 5', pedals: [chorus(2, 5, 'Boss CE-2'), delay(420, 3, 3)], tip: 'Let the notes overlap. It should feel warm and a little drowned.' },
          { name: 'Chorus (Stephen)', pickup: BRIDGE, amp: jmp1, set: '7 6 5 6 6 2', tip: 'Wide open chords, no palm mute. Less gain than in Elite, so that they bloom.' },
        ],
      },
      {
        title: 'Street Carp',
        record: pony,
        tab: 6233,
        tuning: 'C G C F A D',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: jmp1, set: '7 6 5 7 6 1', tip: 'High strings ring against the low riff. Too much gain hides them, so stop at 7.' }],
      },
      {
        title: 'Feiticeira',
        record: pony,
        tab: 22686,
        parts: 'electric bass drums synth',
        tuning: 'C G C F A D',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: jmp1, set: '7.5 6 5 6.5 6 1', pedals: [gate(4)], tip: 'Keep the right hand moving and let the accents fall on the drums.' }],
      },
      {
        title: 'Rivière',
        record: wrist,
        tab: 33038,
        parts: 'electric bass drums synth',
        tuning: 'C G C F A D',
        tuningNote: 'Stephen Carpenter’s part in the tab is for a seven-string: F♯ C♯ F♯ B E G♯ C♯.',
        sounds: [
          { name: 'Clean part (Chino)', pickup: NECK, amp: jc120, set: '2 4 5 6 5 6', pedals: [delay(480, 4, 4), reverb(7, 4)], tip: 'Slow, single notes. The echo plays the second guitar.' },
          { name: 'Heavy part (Stephen)', pickup: BRIDGE, amp: jmp1, set: '7 5 5 6.5 6 1', pedals: [tight], tip: 'Long low chords. On a seven-string start with less bass than you are used to.' },
        ],
      },
      {
        title: 'Rocket Skates',
        record: diamond,
        tab: 61939,
        parts: 'electric bass drums synth',
        tuning: 'F# B E A D G B E',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: jmp1, set: '7.5 4.5 5 7 7 0', pedals: [tight, gate(6)], tip: 'The low string needs the gate and the equalizer more than it needs gain. Hit it hard and close to the bridge.' }],
      },
      {
        title: 'Diamond Eyes',
        record: diamond,
        tab: 59691,
        parts: 'electric bass drums synth',
        tuning: 'F# B E A D G B E',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: jmp1, set: '7.5 4.5 5 7 7 0', pedals: [tight, gate(6)], tip: 'Very low and very short. Leave the notes under the riff to the bass player.' },
          { name: 'Chorus', pickup: BRIDGE, amp: jmp1, set: '6 5 5 6 6 4', pedals: [delay(400, 4, 3)], tip: 'The song opens up here: ringing chords on the upper strings with some echo.' },
        ],
      },
      {
        title: 'CMND/CTRL',
        record: diamond,
        tab: 61943,
        parts: 'electric drums',
        tuning: 'F# B E A D G B E',
        tuningNote: 'The tab leaves out the highest string.',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: jmp1, set: '8 4.5 5 7 7 0', pedals: [tight, gate(7)], tip: 'All stops and starts. Set the gate as high as it goes without swallowing notes.' }],
      },
      {
        title: 'Sextape',
        record: diamond,
        tab: 61942,
        parts: 'electric bass drums synth',
        tuning: 'C G C F A D',
        tuningNote: 'Stephen Carpenter plays an eight-string in the tab: F♯ B E A D G B E.',
        sounds: [
          { name: 'Clean part (Chino)', pickup: NECK, amp: jc120, set: '2 4 5 6 5 6', pedals: [chorus(2, 4, 'Boss CE-2'), delay(450, 4, 4)], tip: 'Pick near the neck and let the notes run into each other. The delay should answer, not repeat.' },
          { name: 'Chorus (Stephen)', pickup: BRIDGE, amp: jmp1, set: '6 5 5 6 5 4', pedals: [reverb(6, 3)], tip: 'A wall, but a soft one. Hold every chord and stay behind the voice.' },
        ],
      },
    ],
  },
];
