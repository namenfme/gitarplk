import { amps, chorus, distortion, fuzz, overdrive } from './gear.mjs';

const { ac30, acoustic, bassman, desk, quad, studio, twin } = amps;
const BRIDGE = 'Bridge humbucker';
const NECK = 'Neck pickup';

const sansAmp = (drive, tone, level) => distortion(drive, tone, level, 'Tech 21 SansAmp');
const polychorus = (rate, depth) => chorus(rate, depth, 'EHX Polychorus');

const GUIDE = ['Guitar World: the definitive Kurt Cobain gear guide', 'https://www.guitarworld.com/features/the-definitive-kurt-cobain-gear-guide'];
const UTERO = ['Ground Guitar: Kurt Cobain’s In Utero gear', 'https://www.groundguitar.com/tone-breakdown/kurt-cobains-in-utero-guitars-and-gear/'];

const bleach = {
  album: 'Bleach',
  year: 1989,
  gear: 'Kurt Cobain played Univox Hi-Flier guitars through an orange Boss DS-1. His Randall amp was being repaired, so producer Jack Endino lent him a 1960s Fender Twin, which he played through his own closed 2x12 cabinet.',
  sources: [GUIDE, ['Guitar.com: the guitar gear used on Bleach', 'https://guitar.com/features/artist-rigs/the-guitar-gear-used-on-bleach-by-nirvana/']],
};
const nevermind = {
  album: 'Nevermind',
  year: 1991,
  gear: 'Kurt Cobain brought a Mustang, a 1965 Jaguar with DiMarzio humbuckers, a Japanese Stratocaster, a Boss DS-1 and a Small Clone chorus. Producer Butch Vig recorded him through a Mesa/Boogie, a Vox AC30 and, a lot of the time, a Fender Bassman.',
  sources: [GUIDE],
};
const utero = {
  album: 'In Utero',
  year: 1993,
  gear: 'Kurt Cobain mostly played a 1970s Univox Hi-Flier and an aluminium Veleno that belonged to producer Steve Albini, through a half-broken Fender Quad Reverb. A Tech 21 SansAmp made most of the distortion and an Electro-Harmonix Polychorus the effects. There is no acoustic guitar on the album: the quiet songs are clean electric.',
  sources: [UTERO],
};

export default [
  {
    artist: 'Nirvana',
    songs: [
      {
        title: 'About a Girl',
        record: bleach,
        tab: 29,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Verse', pickup: 'Both pickups', amp: twin, set: '4 5 5 6 5 2', tip: 'Turn the guitar down to 7 and strum hard. It should jangle, not growl.' },
          { name: 'Chorus and solo', pickup: BRIDGE, amp: twin, set: '4 5 6 6 5 2', pedals: [distortion(4, 4, 6)], tip: 'The same amp with a little distortion, so that full chords stay clear.' },
        ],
      },
      {
        title: 'Big Cheese',
        record: bleach,
        tab: 23316,
        tuning: 'E A D G B E',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: twin, set: '5 6 5 7 6 1', pedals: [distortion(8, 5, 6)], tip: 'One sound from start to end. Pick close to the bridge and the low notes stay clear under all that distortion.' }],
      },
      {
        title: 'Smells Like Teen Spirit',
        record: nevermind,
        tab: 269,
        tuning: 'E A D G B E',
        fact: 'The watery guitar in the build-up before each chorus is the Small Clone.',
        sounds: [
          { name: 'Intro and verse', pickup: BRIDGE, amp: studio, set: '2 5 5 6 5 2', pedals: [chorus(3, 6)], tip: 'Clean, with the guitar turned down to 7. Two notes and a lot of space; switch the chorus on for the build-up only.' },
          { name: 'Chorus', pickup: BRIDGE, amp: studio, set: '5 6 5 6 6 1', pedals: [distortion(8, 4, 6)], tip: 'Four power chords with dead strokes between them. Step on the pedal exactly on the first beat.' },
          { name: 'Solo', pickup: BRIDGE, amp: studio, set: '5 5 7 6 6 2', pedals: [distortion(8, 5, 7), chorus(2, 3)], tip: 'It is the melody of the verse. Let the last note feed back into the quiet part.' },
        ],
      },
      {
        title: 'In Bloom',
        record: nevermind,
        tab: 295,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: ac30, set: '2.5 4 5 6 5 3', pedals: [chorus(3, 5)], tip: 'Single clean notes over the bass. Leave them alone and let them float.' },
          { name: 'Intro and chorus', pickup: BRIDGE, amp: bassman, set: '6 6 5 6 6 1', pedals: [distortion(8, 4, 6)], tip: 'Thick and dark: tone knob low, chords full length.' },
          { name: 'Solo', pickup: BRIDGE, amp: bassman, set: '6 5 7 6 6 2', pedals: [distortion(9, 5, 7)], tip: 'More noise than notes. Turn the middle up and stand close to the amp.' },
        ],
      },
      {
        title: 'Come As You Are',
        record: nevermind,
        tab: 14,
        tuning: 'D G C F A D',
        fact: 'The watery sound of the riff is the Small Clone.',
        sounds: [
          { name: 'Riff and verse', pickup: NECK, amp: bassman, set: '2.5 5 5 5 4 2', pedals: [chorus(3, 7)], tip: 'A light, even touch near the neck. The chorus does the swimming for you.' },
          { name: 'Chorus', pickup: BRIDGE, amp: bassman, set: '5 6 5 6 6 1', pedals: [distortion(7, 4, 6), chorus(3, 7)], tip: 'Add the distortion and leave the chorus pedal on.' },
          { name: 'Solo', pickup: BRIDGE, amp: bassman, set: '5 5 7 6 5 2', pedals: [distortion(7, 5, 7), chorus(3, 7)], tip: 'It sings the verse melody. Slow bends, nothing extra.' },
        ],
      },
      {
        title: 'Breed',
        record: nevermind,
        tab: 10779,
        parts: 'electric bass drums synth',
        tuning: 'E A D G B E',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: bassman, set: '6 6 5 7 6 0', pedals: [distortion(9, 5, 6)], tip: 'Down and up strokes without a break. Mute with the palm in the verse and open the hand in the chorus: that is the whole change.' }],
      },
      {
        title: 'Lithium',
        record: nevermind,
        tab: 34,
        tuning: 'D G C F A D',
        fact: 'The loud part is a Big Muff through a Fender Bassman, chosen for a thumpier, darker sound.',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: bassman, set: '2.5 5 5 5 4 2', tip: 'Clean and round. Play the chords lightly and keep the time with your left hand.' },
          { name: 'Chorus', pickup: BRIDGE, amp: bassman, set: '4 6 5 5 5 1', pedals: [fuzz(8, 4, 6)], tip: 'Fuzz with the tone below the middle. It should thump, not fizz.' },
        ],
      },
      {
        title: 'Polly',
        record: nevermind,
        tab: 233,
        parts: 'acoustic bass drums',
        tuning: 'E A D G B E',
        fact: 'Kurt Cobain played it alone on a Stella 12-string from a pawn shop, which had five nylon strings left on it.',
        sounds: [{ name: 'Whole song', pickup: 'Acoustic, old or nylon strings', amp: acoustic, set: '5 5 3 0', tip: 'Dull strings and a soft pick. A bright new guitar sounds too nice for this one.' }],
      },
      {
        title: 'Territorial Pissings',
        record: nevermind,
        tab: 12084,
        tuning: 'E A D G B E',
        fact: 'Against the wishes of the producer, the guitar went straight into the mixing desk, without an amp.',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: desk, set: '10 4 6 7', pedals: [distortion(9, 6, 8)], tip: 'Plug the pedal into a mixer or an interface, with no amp or cabinet behind it. Watch the volume: this is harsh.' }],
      },
      {
        title: 'Drain You',
        record: nevermind,
        tab: 11402,
        parts: 'electric bass drums synth',
        tuning: 'D G C F A D',
        sounds: [
          { name: 'Verse and chorus', pickup: BRIDGE, amp: studio, set: '6 6 5 6 6 1', pedals: [distortion(8, 4, 6)], tip: 'If you can record, play it several times and stack the takes.' },
          { name: 'Middle part', pickup: NECK, amp: studio, set: '2 5 5 6 5 4', tip: 'Turn the guitar down, scrape and mute the strings, and bring the volume back through the long build-up.' },
        ],
      },
      {
        title: 'On a Plain',
        record: nevermind,
        tab: 12068,
        tuning: 'D A D G B E',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: studio, set: '6 6 5 6 6 1', pedals: [distortion(7, 5, 6)], tip: 'With the low string at D one finger plays the power chords. Keep the distortion below 8 so that the melody notes come through.' }],
      },
      {
        title: 'Something in the Way',
        record: nevermind,
        tab: 40,
        parts: 'acoustic bass drums',
        tuning: 'C# G# C# F# A# D#',
        fact: 'Kurt Cobain played it on a Stella 12-string from a pawn shop, sitting on a couch in the control room.',
        sounds: [{ name: 'Whole song', pickup: 'Acoustic, old or nylon strings', amp: acoustic, set: '6 5 2 1', tip: 'Use the thumb, no pick, and barely touch the strings. Put the microphone close and turn it up.' }],
      },
      {
        title: 'Old Age',
        record: { ...nevermind, album: 'Nevermind sessions', gear: `An outtake from the sessions for Nevermind. ${nevermind.gear}` },
        tab: 14398,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: bassman, set: '3 5 5 5 4 2', tip: 'Clean, just before it breaks up. The dynamics come from the right hand.' },
          { name: 'Chorus', pickup: BRIDGE, amp: bassman, set: '5 6 5 6 5 1', pedals: [distortion(6, 4, 6)], tip: 'Half of the distortion you would use on Teen Spirit.' },
        ],
      },
      {
        title: 'Scentless Apprentice',
        record: utero,
        tab: 14636,
        tuning: 'C# G# C# F# A# D#',
        fact: 'Probably the Univox through the SansAmp and the Quad Reverb, without other effects.',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: quad, set: '8 6 6 7 7 1', pedals: [sansAmp(9, 6, 6)], tip: 'It should sound as if the amp is about to give up. Leave the room and the hum in.' }],
      },
      {
        title: 'Heart-Shaped Box',
        record: utero,
        tab: 31,
        tuning: 'C# G# C# F# A# D#',
        tuningNote: 'The tab writes one extra guitar in standard tuning.',
        fact: 'The verses are probably the Veleno with the Polychorus, the choruses the SansAmp.',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: quad, set: '3 5 5 6 5 2', pedals: [polychorus(2, 5)], tip: 'Pick one string at a time and let the chord ring under your fingers.' },
          { name: 'Chorus', pickup: BRIDGE, amp: quad, set: '6 6 6 7 6 1', pedals: [sansAmp(8, 6, 6)], tip: 'Drop tuning: one finger for the chords, and hit them hard.' },
          { name: 'Solo', pickup: BRIDGE, amp: quad, set: '6 5 7 7 6 2', pedals: [sansAmp(8, 6, 7), polychorus(5, 7)], tip: 'The vocal line again, bent out of shape by the Polychorus.' },
        ],
      },
      {
        title: 'Rape Me',
        record: utero,
        tab: 39,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Intro and verse', pickup: NECK, amp: quad, set: '3 5 5 6 5 2', tip: 'Clean strumming, a bit rough at the edges.' },
          { name: 'Chorus', pickup: BRIDGE, amp: quad, set: '6 6 6 7 6 1', pedals: [sansAmp(8, 6, 6)], tip: 'The same chords, louder. Change only the pedal, not the way you play.' },
        ],
      },
      {
        title: 'Dumb',
        record: utero,
        tab: 11403,
        parts: 'electric acoustic bass drums synth',
        tuning: 'Eb Ab Db Gb Bb Eb',
        fact: 'It sounds acoustic, but Steve Albini says that it is a clean electric guitar.',
        sounds: [{ name: 'Whole song', pickup: NECK, amp: quad, set: '3 5 5 5 4 2', tip: 'Soft strumming with a thin pick. Turn the treble down until it sounds like wood.' }],
      },
      {
        title: 'Pennyroyal Tea',
        record: utero,
        tab: 36,
        parts: 'electric acoustic bass drums',
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: quad, set: '3 5 5 5 5 2', tip: 'Clean and close. Stop the chord when you stop singing.' },
          { name: 'Chorus', pickup: BRIDGE, amp: quad, set: '6 6 6 6 6 1', pedals: [overdrive(6, 5, 6)], tip: 'A mild overdrive is enough. This is the least distorted loud part on the album.' },
        ],
      },
      {
        title: "Tourette's",
        record: utero,
        tab: 17291,
        tuning: 'Eb Ab Db Gb Bb Eb',
        fact: 'Played live in the studio, probably with the Univox and the SansAmp, no other effects.',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: quad, set: '8 6 6 7 7 0', pedals: [sansAmp(9, 6, 7)], tip: 'Everything on. Play it once and keep the mistakes.' }],
      },
      {
        title: 'All Apologies',
        record: utero,
        tab: 30,
        parts: 'electric acoustic bass drums',
        tuning: 'C# G# C# F# A# D#',
        fact: 'Clean electric guitar, not acoustic; the choruses add more guitars with a little gain.',
        sounds: [
          { name: 'Riff and verse', pickup: NECK, amp: quad, set: '2.5 5 5 6 5 2', tip: 'Let the open low string drone under the riff the whole time.' },
          { name: 'Chorus', pickup: BRIDGE, amp: quad, set: '5 6 6 6 5 1', pedals: [sansAmp(5, 5, 6)], tip: 'Turn the drive only halfway. The chords should stay warm.' },
        ],
      },
      {
        title: 'Moist Vagina',
        record: { ...utero, album: 'In Utero sessions', gear: `A B-side from the sessions for In Utero. ${utero.gear}` },
        tab: 14244,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: quad, set: '3 5 5 6 5 2', tip: 'Clean, lazy and slightly behind the beat.' },
          { name: 'Chorus', pickup: BRIDGE, amp: quad, set: '7 6 6 7 6 1', pedals: [sansAmp(9, 6, 6)], tip: 'Full drive and open chords.' },
        ],
      },
      {
        title: 'Turnaround',
        record: { album: 'Incesticide', year: 1992, gear: 'A Devo cover from a radio session. No reliable source names the gear, so the settings follow what Kurt Cobain used around that time: a guitar with humbuckers and a Boss DS-1.', sources: [GUIDE] },
        tab: 48808,
        tuning: 'E A D G B E',
        sounds: [{ name: 'Whole song', pickup: BRIDGE, amp: studio, set: '5 5 6 7 6 1', pedals: [distortion(7, 5, 6)], tip: 'Dry and tight. Lift your hand off the strings to end each chord.' }],
      },
      {
        title: 'Here She Comes Now',
        record: { album: 'Smart Studios session', year: 1990, gear: 'A Velvet Underground cover, recorded with Butch Vig at Smart Studios. No source names the gear, so the settings follow what Kurt Cobain played before Nevermind: a guitar with humbuckers and a Boss DS-1.', sources: [GUIDE] },
        tab: 59437,
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Quiet part', pickup: NECK, amp: twin, set: '3 5 5 5 4 3', tip: 'Repeat the figure like a loop and grow louder very slowly.' },
          { name: 'Loud part', pickup: BRIDGE, amp: twin, set: '5 5 6 6 5 2', pedals: [distortion(6, 5, 6)], tip: 'Bring the distortion in when the drums open up.' },
        ],
      },
    ],
  },
];
