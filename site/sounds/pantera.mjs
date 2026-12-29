import { amps, chorus, delay, eq, flanger, gate, pitch, wah } from './gear.mjs';

const { acoustic, century, jc120, markIV, randall } = amps;
const BRIDGE = 'Bridge humbucker';

/** Dimebag's MXR: an upside-down V with its top at 800 Hz. */
const peak = eq({ 100: -6, 200: -2, 400: 2, 800: 6, '1.6k': 2, '3.2k': -2 });
const doubler = flanger(1, 4, 1, 'MXR Flanger/Doubler');

const GEAR_GUIDE = ['Guitar World: Dimebag Darrell’s guitar gear', 'https://www.guitarworld.com/features/dimebag-darrells-guitar-gear-everything-you-need-to-nail-the-game-changing-pantera-guitarists-sound'];
const GROUND = ['Ground Guitar: Dimebag Darrell’s gear', 'https://www.groundguitar.com/dimebag-darrell-gear/'];
const FIVE_SONGS = ['MusicRadar: 5 Dimebag Darrell songs', 'https://www.musicradar.com/news/dimebag-darrell-pantera-5-songs'];

const cowboys = {
  album: 'Cowboys from Hell',
  year: 1990,
  gear: 'Dimebag Darrell recorded the album with a Randall RG100ES. He preferred solid-state amps because they sounded “more in your face” than tubes. In front of it stood a Furman parametric equalizer and a blue MXR six-band set like an upside-down V, highest at 800 Hz. His guitar for standard tuning was a blue 1981 Dean ML with a Bill Lawrence pickup at the bridge.',
  sources: [GEAR_GUIDE, GROUND, FIVE_SONGS],
};
const vulgar = {
  album: 'Vulgar Display of Power',
  year: 1992,
  gear: 'For this album Dimebag Darrell moved to the Randall Century 200, again a solid-state amp, with the Furman and MXR equalizers in front. A Mesa/Boogie Mark IV joined his rig for the clean parts. The blue Dean ML was for standard tuning, a brown one for songs in D.',
  sources: [GEAR_GUIDE, GROUND],
};
const driven = {
  album: 'Far Beyond Driven',
  year: 1994,
  gear: 'Every guitar track was played through three Randall amps at once and mixed down to one. The guitars were the blue 1981 Dean ML for standard tuning and a brown Dean for songs in D.',
  sources: [['Guitar World: Dimebag Darrell on Far Beyond Driven', 'https://www.guitarworld.com/features/dimebag-darrell-far-beyond-driven'], GEAR_GUIDE, GROUND],
};
const trendkill = {
  album: 'The Great Southern Trendkill',
  year: 1996,
  gear: 'Dimebag Darrell went back to the Randall RG100ES, with the Furman and MXR equalizers in front. He said that he hooked up the MXR Flanger/Doubler only every once in a while.',
  sources: [GEAR_GUIDE, GROUND],
};

export default [
  {
    artist: 'Pantera',
    songs: [
      {
        title: 'Cowboys from Hell',
        record: cowboys,
        tab: 230,
        tuning: 'E A D G B E',
        fact: 'The swirl on the intro is the MXR Flanger/Doubler.',
        sounds: [
          { name: 'Intro and riff', pickup: BRIDGE, amp: randall, set: '8 6 2 8 7 0', pedals: [peak, doubler], tip: 'Fast single notes with a light palm mute. The equalizer in front of the amp brings the bite; more gain only blurs the run.' },
          { name: 'Solo', pickup: BRIDGE, amp: randall, set: '8 6 4 7 6 2', pedals: [peak, delay(380, 3, 2)], tip: 'Turn the middle up so that the solo stands in front of the band.' },
        ],
      },
      {
        title: 'Primal Concrete Sledge',
        record: cowboys,
        tab: 24238,
        tuning: 'D A D G B E',
        tuningNote: 'A second guitar in the tab is in D standard.',
        sounds: [{ name: 'Riff', pickup: BRIDGE, amp: randall, set: '8 7 2 8 7 0', pedals: [peak, gate(6)], tip: 'The guitar follows the double bass drum hit for hit. The silence between the hits counts as much as the notes.' }],
      },
      {
        title: 'Domination',
        record: cowboys,
        tab: 26781,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Fast riffs', pickup: BRIDGE, amp: randall, set: '8 6 2 8 7 0', pedals: [peak, gate(5)], tip: 'Keep the heel of your hand on the bridge saddles. If the low string booms, turn the bass down before you touch the gain.' },
          { name: 'Solo', pickup: BRIDGE, amp: randall, set: '8 6 4 7 6 2', pedals: [peak, delay(350, 3, 2)], tip: 'A little delay fills the space that the second guitar would take.' },
          { name: 'Slow ending', pickup: BRIDGE, amp: randall, set: '8 7 2 8 7 0', pedals: [peak, gate(5)], tip: 'Half the speed and twice the weight. Use down-strokes only and give the chords their full length.' },
        ],
      },
      {
        title: 'The Sleep',
        record: cowboys,
        tab: 15114,
        parts: 'acoustic electric bass drums keys synth',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Acoustic intro', pickup: 'Steel-string acoustic', amp: acoustic, set: '4 4 6 4', tip: 'Fresh strings and a thin pick. Let every note of the chord ring until the next one.' },
          { name: 'Heavy part', pickup: BRIDGE, amp: randall, set: '7.5 6 3 7 7 1', pedals: [peak], tip: 'Slow, wide chords need less gain than the fast songs on this album.' },
          { name: 'Solo', pickup: BRIDGE, amp: randall, set: '8 6 5 6 6 3', pedals: [delay(420, 3, 3)], tip: 'Long notes with wide vibrato. Middle up, treble down a little.' },
        ],
      },
      {
        title: 'Cemetery Gates',
        record: cowboys,
        tab: 14038,
        parts: 'electric acoustic bass drums keys synth',
        tuning: 'E A D G B E',
        tuningNote: 'One of the two acoustic parts is in drop D.',
        fact: 'The clean parts are said to be a Roland Jazz Chorus. The screams at the end are natural harmonics pulled up with the whammy bar: Dimebag wrote that he used no pitch pedal for them.',
        sources: [['Guitar World: Dimebag Darrell on harmonic screams', 'https://www.guitarworld.com/lessons/riffer-madness-dimebag-darrell-harmonics-part-2-harmonic-screams']],
        sounds: [
          { name: 'Clean intro', pickup: 'Neck humbucker', amp: jc120, set: '2 5 4 6 5 4', pedals: [chorus(2, 4, 'Boss CE-2')], tip: 'Pick softly near the neck and let the arpeggio ring. The acoustic guitar underneath carries the body of the sound.' },
          { name: 'Heavy riff', pickup: BRIDGE, amp: randall, set: '8 6 2 8 7 0', pedals: [peak], tip: 'Tight palm mutes, open accents. This is the same amp sound as Cowboys from Hell.' },
          { name: 'Solo and screams', pickup: BRIDGE, amp: randall, set: '8.5 5 5 7 6 3', pedals: [delay(430, 3, 3)], tip: 'For the screams, push the bar down, touch a harmonic near the third or fifth fret of the G string and pull the bar up to the note.' },
        ],
      },
      {
        title: 'Mouth for War',
        record: vulgar,
        tab: 49891,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: century, set: '8.5 6 2 8 7 0', pedals: [peak, gate(6)], tip: 'A muted low E runs under the chords. Set the gate so that it shuts the moment your hand does.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8.5 5 4 7 6 2', pedals: [peak, delay(360, 3, 2)], tip: 'Bridge pickup all the way. Turn the middle up and leave the gain alone.' },
        ],
      },
      {
        title: 'A New Level',
        record: vulgar,
        tab: 49868,
        tuning: 'D G C F A D',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: century, set: '8 6 2 8 7 0', pedals: [peak, gate(6)], tip: 'The chords climb fret by fret. Slide one shape up the neck and keep the pressure even, or the tuning drifts.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8.5 5 4 7 6 2', pedals: [peak, delay(360, 3, 2)], tip: 'A step more middle than in the riff is enough to be heard.' },
        ],
      },
      {
        title: 'Walk',
        record: vulgar,
        tab: 22271,
        tuning: 'D G C F A D',
        tuningNote: 'The recording sits a little below D: tune by ear if you play along with it.',
        sources: [FIVE_SONGS],
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: century, set: '8 6 2 8 7 0', pedals: [peak, gate(6)], tip: 'Swing it, and stop every note dead. The groove is in the holes, so set the gate before anything else.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8.5 5 4 7 6 2', pedals: [peak, delay(400, 3, 2)], tip: 'Stay in the groove of the riff. Middle up, a touch of delay.' },
        ],
      },
      {
        title: 'This Love',
        record: vulgar,
        tab: 15967,
        parts: 'electric acoustic bass drums',
        tuning: 'Eb Ab Db Gb Bb Eb',
        fact: 'The seasick clean part comes from a rack MXR Flanger/Doubler, and the solo has a Vox wah.',
        sources: [['MusicRadar: the brilliance of This Love', 'https://www.musicradar.com/news/dimebag-darrell-pantera-this-love-guitar-song-story']],
        sounds: [
          { name: 'Clean verse', pickup: 'Neck humbucker', amp: markIV, set: '2 5 4 6 5 3', pedals: [flanger(2, 6, 3, 'MXR Flanger/Doubler')], tip: 'Slow and wide: the flanger should sway, not whoosh.' },
          { name: 'Heavy chorus', pickup: BRIDGE, amp: century, set: '8 6 2 8 7 0', pedals: [peak, gate(6)], tip: 'Short, hard chords. The jump from the clean verse is the whole song, so keep both sounds equally loud.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8 5 5 7 6 3', pedals: [wah('Open it slowly on the long notes', 'Vox V847'), delay(420, 3, 3)], tip: 'Sing it. Use the wah on single notes and leave it off for the runs.' },
        ],
      },
      {
        title: 'Hollow',
        record: vulgar,
        tab: 23657,
        parts: 'electric acoustic bass drums',
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Clean verse', pickup: 'Neck humbucker', amp: markIV, set: '2 5 4 6 5 4', pedals: [chorus(2, 4, 'Boss CE-2')], tip: 'Even picking, long notes. The acoustic part doubles it.' },
          { name: 'Lead', pickup: BRIDGE, amp: century, set: '7.5 5 5 6 6 4', pedals: [delay(450, 3, 3)], tip: 'Fewer highs and more delay than in the heavy songs.' },
          { name: 'Heavy ending', pickup: BRIDGE, amp: century, set: '8 7 2 8 7 0', pedals: [peak, gate(5)], tip: 'All effects off. Dry and close.' },
        ],
      },
      {
        title: 'Becoming',
        record: driven,
        tab: 16018,
        tuning: 'D G C F A D',
        fact: 'The squeal in the riff is a DigiTech Whammy set two octaves up, pressed on the third beat of every second bar. Dimebag Darrell played the solo through the Whammy and a Dunlop wah at the same time, with nothing else between guitar and amp.',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: century, set: '8.5 6 2 8 7 0', pedals: [pitch('Two octaves up, on beat 3 of every second bar')], tip: 'Practise the foot before the hand: down on the beat, back up at once.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8.5 5 4 7 6 1', pedals: [wah('Rock it with the phrases'), pitch('Two octaves up, on the peaks')], tip: 'Both feet at work. It is noise with a rhythm, so aim for the beat and not for the notes.' },
        ],
      },
      {
        title: '5 Minutes Alone',
        record: driven,
        tab: 35396,
        tuning: 'D G C F A D',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: century, set: '8 7 2.5 8 7 0', pedals: [peak, gate(5)], tip: 'Lay back behind the drums and lean into the bends.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8 5 5 7 6 2', pedals: [wah('Half open, then with the bends'), delay(380, 2, 2)], tip: 'Blues phrasing through a metal amp. Dig in with the pick.' },
        ],
      },
      {
        title: "I'm Broken",
        record: driven,
        tab: 23782,
        tuning: 'D G C F A D',
        fact: 'The solo is played twice, tight but not perfectly, the way Randy Rhoads did it: the small differences make it swirl.',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: century, set: '8.5 6 2.5 8 7 0', pedals: [peak, gate(5)], tip: 'Many notes of this riff are not picked. Set just enough gain for the hammer-ons to speak as loud as the rest.' },
          { name: 'Solo', pickup: BRIDGE, amp: century, set: '8.5 5 5 7 6 2', pedals: [delay(30, 0, 5)], tip: 'A very short delay without repeats stands in for the second take.' },
        ],
      },
      {
        title: 'Drag the Waters',
        record: trendkill,
        tab: 35517,
        tuning: 'C# F# B E G# C#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: randall, set: '8 6 3 7.5 7 0', pedals: [peak, gate(5)], tip: 'This low, less bass is heavier. Heavy strings keep the pitch steady.' },
          { name: 'Solo', pickup: BRIDGE, amp: randall, set: '8 5 5 7 6 2', pedals: [wah('Follow the phrases'), delay(400, 2, 2)], tip: 'Middle up, then let the wah do the talking.' },
        ],
      },
      {
        title: 'Floods',
        record: trendkill,
        tab: 84836,
        parts: 'electric acoustic bass drums synth',
        tuning: 'C# F# B E G# C#',
        sounds: [
          { name: 'Clean verse', pickup: 'Neck humbucker', amp: markIV, set: '2 5 4 6 5 5', pedals: [chorus(2, 5, 'Boss CE-2')], tip: 'Loose low strings ring for a long time. Mute the ones you are done with.' },
          { name: 'Heavy part', pickup: BRIDGE, amp: randall, set: '8 6 3 7.5 7 0', pedals: [peak, gate(5)], tip: 'Dry and close, right after the wide clean sound.' },
          { name: 'Solo and outro', pickup: BRIDGE, amp: randall, set: '7.5 5 6 6 5 4', pedals: [delay(480, 4, 4), chorus(1, 3, 'Boss CE-2')], tip: 'Every note of the outro has to ring into the next. More delay, less gain.' },
        ],
      },
    ],
  },
  {
    artist: 'Dimebag Darrell',
    songs: [
      {
        title: 'Twisted',
        record: {
          album: 'The Hitz',
          year: 2017,
          gear: 'A solo song that he recorded in July 1996 and that came out only after his death. No source names the gear. The settings follow the rig he used with Pantera that year: a Randall RG100ES behind two equalizers.',
          sources: [['MusicRadar: Twisted, a previously unreleased song', 'https://www.musicradar.com/news/guitars/listen-previously-unreleased-dimebag-darrell-song-twisted-540507'], GROUND],
        },
        tab: 616730,
        tuning: 'C# F# B E G# C#',
        sounds: [
          { name: 'Clean part', pickup: 'Neck humbucker', amp: jc120, set: '2 5 4 6 5 4', pedals: [chorus(2, 4, 'Boss CE-2')], tip: 'Clean and wide. Turn the guitar down to 7 if your pickups push the amp.' },
          { name: 'Heavy part', pickup: BRIDGE, amp: randall, set: '8 6 3 7.5 7 0', pedals: [peak, gate(5)], tip: 'The same low tuning and the same sound as Floods.' },
        ],
      },
    ],
  },
];
