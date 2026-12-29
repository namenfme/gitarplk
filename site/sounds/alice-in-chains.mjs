import { amps, chorus, delay, gate, overdrive, talkBox, tremolo, wah } from './gear.mjs';

const { ac30, acoustic, bogner, friedman, jc120, modded, twin } = amps;
const BRIDGE = 'Bridge humbucker';
const NECK = 'Neck pickup';
const ACOUSTIC = 'Steel-string acoustic';

const FACELIFT = ['Guitar World: Jerry Cantrell and the G&L Rampage', 'https://www.guitarworld.com/features/jerry-cantrell-facelift'];
const DIRT = ['Mixdown: the secrets of the Dirt guitar sound', 'https://mixdownmag.com.au/features/the-secrets-of-the-alice-in-chains-dirt-guitar-sound/'];
const DIRT_RIG = ['Killer Guitar Rigs: Jerry Cantrell’s tone on Dirt', 'https://killerguitarrigs.com/jerry-cantrell-guitar-tone-dirt/'];

const facelift = {
  album: 'Facelift',
  year: 1990,
  gear: 'Jerry Cantrell played a G&L Rampage, an all-maple guitar with one humbucker and one volume knob, through a Marshall modified by Reinhold Bogner. A second Rampage was kept in drop D, half a step down. He says that nearly every record of the band mixes the Rampage with a white Les Paul.',
  sources: [FACELIFT],
};
const dirt = {
  album: 'Dirt',
  year: 1992,
  gear: 'The heavy guitars are three amps, each recorded twice, six tracks in all: a Bogner Fish preamp for the lows, a Bogner Ecstasy for the middle and a Rockman headphone amp for the highs. Jerry Cantrell played his G&L Rampage and a Les Paul and used a Cry Baby wah.',
  sources: [DIRT, DIRT_RIG, FACELIFT],
};
const jar = {
  album: 'Jar of Flies',
  year: 1994,
  gear: 'Written and recorded in one week in September 1993. Jerry Cantrell played Ovation acoustics; producer Toby Wright took the live takes from the pickups in the guitars and added others with microphones later. No source names the electric gear song by song.',
  sources: [['Wikipedia: Jar of Flies', 'https://en.wikipedia.org/wiki/Jar_of_Flies']],
};

export default [
  {
    artist: 'Alice in Chains',
    songs: [
      {
        title: 'We Die Young',
        record: facelift,
        tab: 25021,
        tuning: 'C# G# C# F# A# D#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: modded, set: '7.5 6 5 7 6 0', pedals: [gate(4)], tip: 'Keep the middle up: this riff growls, it does not scoop.' },
          { name: 'Solo', pickup: BRIDGE, amp: modded, set: '7.5 5 6 7 6 2', pedals: [wah('Fast, with the picking')], tip: 'The wah gives the solo its attack, so keep the amp as it is.' },
        ],
      },
      {
        title: 'Man in the Box',
        record: facelift,
        tab: 355,
        tuning: 'Eb Ab Db Gb Bb Eb',
        fact: 'The voice in the riff is a talk box: Jerry Cantrell uses it to “sing” along with Layne Staley.',
        sources: [['Guitar World: the top 10 talk box moments', 'https://www.guitarworld.com/artists/top-10-talk-box-moments']],
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: modded, set: '7 6 5 7 6 0', pedals: [talkBox('Shape “wah” with your mouth on the high notes')], tip: 'No talk box? A wah, opened slowly on the same notes, comes close.' },
          { name: 'Chorus', pickup: BRIDGE, amp: modded, set: '7 6 5 7 6 1', tip: 'Effects off, chords wide open.' },
          { name: 'Solo', pickup: BRIDGE, amp: modded, set: '7 5 6 7 6 2', pedals: [wah('Down on the beat')], tip: 'Short phrases with room between them. Let the wah finish each one.' },
        ],
      },
      {
        title: "It Ain't Like That",
        record: facelift,
        tab: 23585,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: modded, set: '7.5 6 5 6 6 0', tip: 'Bend the low notes slowly and let them moan. A little less treble than in Man in the Box.' },
          { name: 'Solo', pickup: BRIDGE, amp: modded, set: '7.5 5 6 7 6 2', pedals: [wah('Half open, then with the phrases')], tip: 'Stay in the tempo of the riff, however slow it feels.' },
        ],
      },
      {
        title: 'Them Bones',
        record: dirt,
        tab: 22808,
        tuning: 'C# G# C# F# A# D#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: modded, set: '8 6 5 7 6 0', pedals: [gate(5)], tip: 'The bar is in 7/8: count it before you play it. Muted chords climb by half steps, so keep the palm down.' },
          { name: 'Solo', pickup: BRIDGE, amp: modded, set: '8 5 6 7 6 2', pedals: [wah('With every bend')], tip: 'Slow bends against the fast riff.' },
        ],
      },
      {
        title: 'Dam That River',
        record: dirt,
        tab: 25027,
        tuning: 'C# G# C# F# A# D#',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: modded, set: '7.5 6 5.5 7 6 0', pedals: [gate(4)], tip: 'Swing the riff. If it sounds stiff, ease off the palm mute.' },
          { name: 'Solo', pickup: BRIDGE, amp: modded, set: '7.5 5 6 7 6 2', pedals: [wah('With the phrases')], tip: 'Leave the amp alone and let the wah lift the solo out.' },
        ],
      },
      {
        title: 'Rooster',
        record: dirt,
        tab: 25017,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Intro and verse', pickup: NECK, amp: jc120, set: '2 4 5 5 4 6', pedals: [chorus(3, 5, 'Boss CE-2'), tremolo(3, 3)], tip: 'Clean, wet and slow. Pick each chord from low to high and let it hang.' },
          { name: 'Chorus', pickup: BRIDGE, amp: modded, set: '7 6 5 6 6 1', tip: 'Slow, heavy chords. Hold each one until the next.' },
        ],
      },
      {
        title: 'Down in a Hole',
        record: dirt,
        tab: 152,
        parts: 'electric acoustic bass drums',
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Verse', pickup: ACOUSTIC, amp: acoustic, set: '4 4 6 4', pedals: [chorus(2, 3, 'Boss CE-2')], tip: 'The tab has a 12-string here. A light chorus makes six strings sound wider.' },
          { name: 'Chorus', pickup: BRIDGE, amp: modded, set: '6.5 6 5 6 6 1', tip: 'Full chords under the voices. Less gain than in Them Bones, so that every string is heard.' },
          { name: 'Lead', pickup: BRIDGE, amp: modded, set: '6.5 5 6 6 5 4', pedals: [delay(420, 3, 3)], tip: 'Follow the melody of the voice.' },
        ],
      },
      {
        title: 'Angry Chair',
        record: dirt,
        tab: 25043,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Clean verse', pickup: NECK, amp: jc120, set: '2 4 5 6 5 5', pedals: [chorus(3, 5, 'Boss CE-2'), delay(400, 3, 3)], tip: 'A few cold notes over the drums. The echo fills the rest.' },
          { name: 'Heavy riff', pickup: BRIDGE, amp: modded, set: '7.5 6 5 7 6 0', pedals: [gate(4)], tip: 'Dry and close, no delay.' },
        ],
      },
      {
        title: 'Would?',
        record: dirt,
        tab: 59895,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Verse', pickup: NECK, amp: ac30, set: '4 5 5 6 5 4', pedals: [chorus(2, 4, 'Boss CE-2')], tip: 'The bass leads. Colour it with small, half-dirty chords and stay out of its way.' },
          { name: 'Chorus', pickup: BRIDGE, amp: modded, set: '7 6 5.5 7 6 1', tip: 'Big open chords, no palm mute.' },
          { name: 'Solo', pickup: BRIDGE, amp: modded, set: '7 5 6 7 6 2', pedals: [wah('Slow, one sweep for each bend')], tip: 'Few notes, wide bends.' },
        ],
      },
      {
        title: 'No Excuses',
        record: jar,
        tab: 25046,
        parts: 'acoustic electric bass drums',
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Rhythm', pickup: ACOUSTIC, amp: acoustic, set: '3 4 7 3', pedals: [chorus(4, 4, 'Boss CE-2')], tip: 'Light, quick strumming from the wrist. It has to dance with the drums.' },
          { name: 'Solo', pickup: NECK, amp: twin, set: '5 5 6 6 5 4', pedals: [overdrive(4, 5, 6), delay(350, 2, 3)], tip: 'Hardly distorted. Let the finger vibrato do the work.' },
        ],
      },
      {
        title: 'Nutshell',
        record: jar,
        tab: 23793,
        parts: 'acoustic electric bass drums',
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Acoustic', pickup: ACOUSTIC, amp: acoustic, set: '4 4 6 3', tip: 'Four chords, open strings on top, no hurry. New strings help more than any effect.' },
          { name: 'Lead', pickup: NECK, amp: twin, set: '5.5 5 6 5 5 5', pedals: [overdrive(5, 5, 6), delay(450, 3, 3)], tip: 'Long singing notes with slow vibrato. Turn the guitar down between phrases, not the pedal off.' },
        ],
      },
      {
        title: 'Check My Brain',
        record: {
          album: 'Black Gives Way to Blue',
          year: 2009,
          gear: 'Jerry Cantrell put his two old G&L Rampages together with a white Les Paul and played them through Bogner Uberschall heads. Smaller amps, among them Orange, Laney, Matchless and Vox AC30, and a Bogner Fish preamp added colour.',
          sources: [FACELIFT],
        },
        tab: 36149,
        tuning: 'Eb Ab Db Gb Bb Eb',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: bogner, set: '7.5 6 5.5 6 6 0', pedals: [gate(4)], tip: 'The riff is one chord bent out of tune and back. Bend the whole shape and keep both guitars together.' },
          { name: 'Chorus', pickup: BRIDGE, amp: bogner, set: '6.5 6 5 6.5 6 1', tip: 'Straight chords after the seasick riff. A bit less gain opens them up.' },
        ],
      },
      {
        title: 'Stone',
        record: {
          album: 'The Devil Put Dinosaurs Here',
          year: 2013,
          gear: 'Jerry Cantrell’s rig of that time: two 1980s G&L Rampages and a Les Paul Custom into a Bogner Shiva, a Bogner Fish preamp and two Friedman BE-100 heads, with his own Cry Baby, an MXR flanger and Boss choruses.',
          sources: [['Premier Guitar: Jerry Cantrell, Playing Dumb', 'https://www.premierguitar.com/interview-jerry-cantrell-playing-dumb']],
        },
        tab: 383291,
        tuning: 'C# G# C# F# A# D#',
        tuningNote: 'One extra guitar in the tab is another half step lower, in drop C.',
        sounds: [
          { name: 'Riff', pickup: BRIDGE, amp: friedman, set: '7.5 6 5.5 6.5 6 0', pedals: [gate(4)], tip: 'The bass plays the riff alone first. Lock in with it and bend as slowly as it does.' },
          { name: 'Solo', pickup: BRIDGE, amp: friedman, set: '7 5 6 6.5 6 3', pedals: [wah('Slow sweeps', 'Dunlop Cry Baby, Jerry Cantrell model'), delay(420, 3, 3)], tip: 'Wide vibrato and a wah that moves slower than the hand.' },
        ],
      },
    ],
  },
];
