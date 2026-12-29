import { amps, chorus, compressor, delay, distortion, ebow, flanger, fuzz, overdrive, reverb, tremolo, wah } from './gear.mjs';

const { bassman, diezel, jc120, jcm800, jmp1, plexi, rectifier, twin } = amps;
const BRIDGE = 'Bridge humbucker';
const NECK = 'Neck pickup';

const superunknown = {
  album: 'Superunknown',
  year: 1994,
  gear: 'Kim Thayil’s main guitar was a Guild S-100, because it stays in tune in the odd tunings of this record. About the amps he says that there was so much trying out that he lost track: Mesa/Boogies, he thinks, and perhaps Peaveys at the start. Chris Cornell had a Gretsch and a Jazzmaster.',
  sources: [['Guitar Player: Kim Thayil on Superunknown', 'https://www.guitarplayer.com/players/soundgarden-kim-thayil-superunknown']],
};
const collie = {
  album: 'Mellon Collie and the Infinite Sadness',
  year: 1995,
  gear: 'The basic sound is a Marshall rack preamp and an Alesis compressor into a Mesa/Boogie head. Billy Corgan’s 1984 Marshall JCM800 is on about a third of the guitar tracks, and for many songs he took a 1957-reissue Stratocaster. James Iha played Strats and Les Pauls. Everything is tuned down half a step.',
  sources: [['Guitar World: The Smashing Pumpkins on Mellon Collie', 'https://www.guitarworld.com/features/smashing-pumpkins-mellon-collie-1995-interview']],
};
const killing = {
  album: 'Life Is Killing Me',
  year: 2003,
  gear: 'No reliable source names the gear on this album. Around 1996 Kenny Hickey’s rack held ADA and Marshall JMP-1 preamps, an Alesis Quadraverb, a Boss CE-2 chorus and an Ibanez Tube Screamer, which he used to thin out the bass.',
  sources: [
    ['Bonedo: the guitar sound of Type O Negative (in German)', 'https://www.bonedo.de/artikel/type-o-negative-my-girlfriends-girlfriend-auf-der-gitarre-lernen-noten-tabs-backing-track/'],
    ['Guitar World: Kenny Hickey', 'https://www.guitarworld.com/features/type-o-negative-eye-am-kenny-hickey'],
  ],
};

export default [
  {
    artist: 'Soundgarden',
    songs: [
      {
        title: 'Let Me Drown',
        record: superunknown,
        tab: 54216,
        tuning: 'D A D G B E',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: jcm800, set: '6.5 6 6 6 5 1', tip: 'More middle and less gain than metal. The riff should roar like an engine, not buzz.' },
          { name: 'Solo', pickup: 'Neck humbucker', amp: jcm800, set: '7 5 7 6 5 2', pedals: [wah('Half open, as a filter')], tip: 'Kim Thayil prefers the neck pickup for solos. Bend wide and do not clean it up.' },
        ],
      },
      {
        title: '4th of July',
        record: superunknown,
        tab: 54188,
        tuning: 'C F C G B E',
        fact: 'Chris Cornell wrote the song. Kim Thayil usually improvises, but he composed this solo note by note.',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: rectifier, set: '7 7 5 4.5 4 0', pedals: [fuzz(6, 3, 6)], tip: 'As slow and as low as it gets. Turn the tone of the fuzz down and let the strings growl.' },
          { name: 'Lead', pickup: 'Neck humbucker', amp: rectifier, set: '7 5 6 5 5 3', pedals: [wah('Barely moving')], tip: 'High notes that rub against the riff. Leave them hanging.' },
        ],
      },
    ],
  },
  {
    artist: 'Pearl Jam',
    songs: [
      {
        title: 'Black',
        record: {
          album: 'Ten',
          year: 1991,
          gear: 'Mike McCready played a black Japanese reissue of a 1962 Stratocaster through a Fender Bassman for the clean tones and a Marshall JCM800 for the rest. Stone Gossard, who brought the song, mostly played Les Pauls.',
          sources: [['Guitar World: Mike McCready on Ten', 'https://www.guitarworld.com/features/mike-mccready-ten']],
        },
        tab: 15712,
        parts: 'electric bass drums keys',
        tuning: 'E A D G B E',
        fact: 'The watery lead in the intro is the Stratocaster in the second position of the pickup switch, through the Bassman.',
        sounds: [
          { name: 'Rhythm (Stone)', pickup: NECK, amp: bassman, set: '3 5 5 5 4 3', tip: 'Pick the two chords gently. Leave the thumb on the low strings so that they do not boom.' },
          { name: 'Fills (Mike)', pickup: 'Bridge and middle pickup', amp: bassman, set: '4 4 5 6.5 5 4', tip: 'Slide into small two-string chords the way Hendrix did, and answer the voice.' },
          { name: 'Ending', pickup: 'Neck single-coil', amp: jcm800, set: '6 5 6 6 5 3', pedals: [overdrive(4, 5, 6), delay(400, 2, 2)], tip: 'Let it build for as long as the piano does. Start with half of the volume on the guitar.' },
        ],
      },
    ],
  },
  {
    artist: 'The Smashing Pumpkins',
    songs: [
      {
        title: 'Zero',
        record: collie,
        tab: 42257,
        parts: 'electric bass drums synth',
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Riff', pickup: 'Bridge pickup', amp: jmp1, set: '8 6 5.5 7 6 0', pedals: [compressor(6, 7, 'Alesis 3630')], tip: 'One guitar alone sounds thin here. If you can record, stack several takes of the same riff.' },
          { name: 'Solo', pickup: 'Bridge pickup', amp: jmp1, set: '8.5 5 6 7.5 7 1', pedals: [fuzz(9, 7, 7)], tip: 'Fast, high and nasty. Make noise with a purpose and land on the riff.' },
        ],
      },
      {
        title: '1979',
        record: collie,
        tab: 91981,
        parts: 'electric bass drums synth',
        tuning: 'Eb Ab Db Gb Bb Eb',
        tuningNote: 'A second guitar in the tab is tuned D♯ G♯ C♯ G A♯ F.',
        sounds: [
          { name: 'Riff', pickup: 'Both pickups', amp: jcm800, set: '3.5 5 6 6 5 2', pedals: [compressor(5, 6)], tip: 'Keep the top note ringing while the chord changes under it. Hardly any distortion.' },
          { name: 'Chorus', pickup: 'Bridge pickup', amp: jcm800, set: '5 5 6 6 5 2', pedals: [overdrive(4, 5, 6)], tip: 'The same calm hand, a bit more gain.' },
          { name: 'Shimmer', pickup: NECK, amp: twin, set: '2 4 5 6 5 4', pedals: [ebow('Hold single notes over the verse'), delay(380, 4, 4)], tip: 'No EBow? Swell the notes in with the volume knob.' },
        ],
      },
    ],
  },
  {
    artist: 'The Smiths',
    songs: [
      {
        title: 'How Soon Is Now?',
        record: {
          album: 'Hatful of Hollow',
          year: 1984,
          gear: 'Johnny Marr recorded the rhythm part on a 1963 Epiphone Casino tuned a whole step up. Then the dry track was played back through Fender Twin Reverbs with their tremolos on. Marr remembers four Twins; producer John Porter remembers a Roland Jazz Chorus and a direct signal, a noise gate in time with a drum machine, and three Twins.',
          sources: [
            ['Guitar World: Johnny Marr’s tone on How Soon Is Now?', 'https://www.guitarworld.com/features/the-secrets-behind-johnny-marrs-tone-on-the-smiths-how-soon-is-now'],
            ['Guitar World: John Porter on How Soon Is Now?', 'https://www.guitarworld.com/features/the-smiths-how-soon-is-now-guitar-secrets-producer-john-porter-reveals-the-exhaustive-tonal-sculpting-behind-the-alt-rock-anthem'],
          ],
        },
        tab: 18218,
        tuning: 'E A D G B E',
        tuningNote: 'On the record the guitars are a whole step higher. A capo on the second fret gets you there.',
        fact: 'One tremolo ran at about 125 beats a minute and the next one at about 375: together they make the triplet pulse.',
        sounds: [
          { name: 'Tremolo rhythm', pickup: 'Both pickups', amp: twin, set: '3 5 5 6 5 4', pedals: [tremolo(5, 10, 'In a Fender Twin')], tip: 'Set the tremolo to triplets of the drums, then strum one chord and hold it. The amp plays the rhythm.' },
          { name: 'Slide', pickup: 'Bridge pickup', amp: twin, set: '4.5 4 6 6.5 5 6', pedals: [delay(480, 4, 5)], tip: 'Two notes, one long slide down, a lot of echo.' },
        ],
      },
    ],
  },
  {
    artist: 'TOOL',
    songs: [
      {
        title: 'Parabola',
        record: {
          album: 'Lateralus',
          year: 2001,
          gear: 'Adam Jones used a modified Marshall bass head and, in place of his Dual Rectifier, a Sunn Beta Lead; his favourite amp is a Diezel. The guitars are silverburst Les Paul Customs. Pedals: an Ibanez delay and flanger, a Boss equalizer and a Dunlop 535Q wah, which is on nearly every song of the album.',
          sources: [['Guitar Player: Adam Jones on Lateralus', 'https://www.guitarplayer.com/players/adam-jones-tool-lateralus'], ['Mixdown: Adam Jones’s gear', 'https://mixdownmag.com.au/features/rig-rundown-adam-jones-of-tool/']],
        },
        tab: 81330,
        tuning: 'B E D G B E',
        fact: 'Adam Jones names this tuning himself: normal, but with the E string down at B and the A string down at E. He calls it even more evil than drop D.',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: diezel, set: '6.5 6 6 6 5 0', pedals: [wah('Parked: open it a little and leave it there', 'Dunlop 535Q')], tip: 'Plenty of middle and not too much gain, so that the two loose strings stay apart.' },
          { name: 'Ringing part', pickup: BRIDGE, amp: diezel, set: '5 5 6 6 5 1', pedals: [flanger(1, 5, 3, 'Ibanez flanger'), delay(400, 3, 3, 'Ibanez delay')], tip: 'Let the open high strings sound over the moving low ones.' },
        ],
      },
    ],
  },
  {
    artist: 'Blur',
    songs: [
      {
        title: 'Song 2',
        record: {
          album: 'Blur',
          year: 1997,
          gear: 'A DOD FX76 Punkifier is on the recording. Graham Coxon mostly plays Telecasters, his main amp with Blur is a Marshall 1959 Super Lead, and a ProCo RAT II belongs to his pedals.',
          sources: [['Ground Guitar: Graham Coxon’s gear', 'https://www.groundguitar.com/graham-coxon-blur-guitars-gear/']],
        },
        tab: 3684,
        parts: 'electric bass drums synth',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Intro and verse', pickup: 'Bridge pickup', amp: plexi, set: '3.5 4 6 6.5 5 1', tip: 'Nearly clean, dry, and a little careless.' },
          { name: 'Chorus', pickup: BRIDGE, amp: plexi, set: '7 6 6 7 6 0', pedals: [distortion(9, 6, 8, 'DOD FX76 Punkifier')], tip: 'Two seconds to stamp on the pedal. It should be much too loud and much too fuzzy.' },
        ],
      },
    ],
  },
  {
    artist: 'Type O Negative',
    songs: [
      {
        title: 'IYDKMIGTHTKY (Gimme That)',
        record: killing,
        tab: 675280,
        tuning: 'B E A D F# B',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: jmp1, set: '7 4.5 5.5 6 5 2', pedals: [overdrive(2, 5, 8), chorus(2, 4, 'Boss CE-2')], tip: 'Overdrive with the drive almost off and the level up: it cuts the bass before the amp and the low B stays firm.' }],
      },
      {
        title: 'Anesthesia',
        record: killing,
        tab: 81063,
        parts: 'electric bass drums keys',
        tuning: 'B E A D F# B',
        sounds: [
          { name: 'Heavy part', pickup: BRIDGE, amp: jmp1, set: '7 4.5 5.5 6 5 2', pedals: [overdrive(2, 5, 8), chorus(2, 4, 'Boss CE-2')], tip: 'Slow chords, held to the end. The chorus makes one guitar sound like a church full of them.' },
          { name: 'Quiet part', pickup: 'Neck humbucker', amp: jc120, set: '2 5 5 5.5 5 6', pedals: [chorus(2, 6, 'Boss CE-2'), reverb(8, 5, 'Alesis Quadraverb')], tip: 'Big reverb, few notes, no hurry.' },
        ],
      },
    ],
  },
];
