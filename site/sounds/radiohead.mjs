import { amps, chorus, delay, distortion, ebow, filter, flanger, fuzz, overdrive, phaser, pitch, reverb, tremolo } from './gear.mjs';

const { ac30, acoustic, desk, eightyFive, twin } = amps;
const TELE = 'Bridge pickup';
const NECK = 'Neck pickup';
const BOTH = 'Both pickups';
const ACOUSTIC = 'Steel-string acoustic';

const shredMaster = (gain, tone, level) => distortion(gain, tone, level, 'Marshall ShredMaster');
const rat = (gain, tone, level) => distortion(gain, tone, level, 'ProCo Turbo RAT');
const sd1 = (drive, tone, level) => overdrive(drive, tone, level, 'Boss SD-1');
const spaceEcho = (ms, repeats, mix) => delay(ms, repeats, mix, 'Roland RE-201 Space Echo');

const JONNY = ['The King of Gear: Jonny Greenwood’s effects', 'https://thekingofgear.com/jonny/effects'];
const JONNY_GUITARS = ['The King of Gear: Jonny Greenwood’s guitars', 'https://thekingofgear.com/jonny/chordophones'];
const ED = ['The King of Gear: Ed O’Brien’s effects', 'https://thekingofgear.com/ed/effects'];
const THOM = ['The King of Gear: Thom Yorke’s effects', 'https://thekingofgear.com/thom/effects'];
const RUNDOWN = ['Mixdown: Jonny Greenwood’s gear', 'https://mixdownmag.com.au/features/columns/gear-rundown-jonny-greenwood/'];
const OK_GEAR = ['Mixdown: the gear of OK Computer', 'https://mixdownmag.com.au/features/rig-rundown-radioheads-ok-computer/'];
const MOMENTS = ['Guitar.com: Radiohead’s greatest guitar moments', 'https://guitar.com/features/radioheads-10-greatest-guitar-moments-ranked/'];

const pablo = {
  album: 'Pablo Honey',
  year: 1993,
  gear: 'Jonny Greenwood played a Telecaster Plus through a Marshall ShredMaster on all but one song. Thom Yorke’s only pedal was a ProCo Turbo RAT. Ed O’Brien had a Yamaha FX500 for reverb and movement.',
  sources: [RUNDOWN, JONNY, ED, THOM],
};
const bends = {
  album: 'The Bends',
  year: 1995,
  gear: 'Jonny Greenwood played his Telecaster Plus through a Marshall ShredMaster into a Fender Eighty-Five that stayed clean: all the dirt came from the pedal. Thom Yorke’s only pedal was a ProCo Turbo RAT, and Ed O’Brien sent much of his guitar through a Korg A2.',
  sources: [RUNDOWN, JONNY, ED, THOM],
};
const okComputer = {
  album: 'OK Computer',
  year: 1997,
  gear: 'Thom Yorke recorded through a Fender Twin Reverb, Ed O’Brien and Jonny Greenwood through Vox AC30s for the clean sounds. Ed played a Rickenbacker 360 on almost every song. Jonny’s guitars were the Telecaster Plus and, for the mellow songs, a 1975 Fender Starcaster.',
  sources: [OK_GEAR, RUNDOWN],
};
const kidA = {
  album: 'Kid A',
  year: 2000,
  gear: 'When the band first played these songs on stage in 2000, Jonny Greenwood used a 1970s Fender Starcaster, a Boss SD-1 and a Roland Space Echo into a Vox AC30. Thom Yorke had a Lakewood M-14 acoustic, Ed O’Brien a Rickenbacker 12-string.',
  sources: [['MusicRadar: the guitars of Kid A', 'https://www.musicradar.com/news/how-radiohead-redefined-the-role-of-guitar-on-their-landmark-album-kid-a-its-scary-everyone-feels-insecure-im-a-guitarist-and-suddenly-its-like-well-there-are-no-guitars-on-this-track-or-drums']],
};
const thief = { album: 'Hail to the Thief', year: 2003, gear: 'No source describes the whole record. What is known song by song comes from the band’s stage gear of 2003 and 2004.', sources: [THOM, ED] };

export default [
  {
    artist: 'Radiohead',
    songs: [
      {
        title: 'Creep',
        record: pablo,
        tab: 97,
        parts: 'electric bass drums keys',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Verse (Ed)', pickup: BOTH, amp: twin, set: '2 5 5 6 5 4', tip: 'Clean arpeggios, every note as loud as the next. Hold the chord and let it ring.' },
          { name: 'Crunch and chorus (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 6 7 6 1', pedals: [shredMaster(8, 6, 7)], tip: 'Before the chorus, mute the strings and hit them as hard as you can, with the distortion already on.' },
          { name: 'High solo (Jonny)', pickup: TELE, amp: eightyFive, set: '3 4 6 7 6 3', pedals: [shredMaster(9, 6, 7)], tip: 'Fast tremolo picking on the high strings. A loose wrist lasts longer than a strong one.' },
        ],
      },
      {
        title: 'Blow Out',
        record: pablo,
        tab: 51294,
        tuning: 'E A D G B E',
        fact: 'The washy reverb here is Ed O’Brien’s Yamaha FX500. The distorted rhythm guitar is Thom Yorke’s RAT.',
        sounds: [
          { name: 'Clean rhythm (Thom)', pickup: NECK, amp: twin, set: '2 5 5 5 4 3', tip: 'Short jazzy chords with a bossa nova swing. Release the hand to stop each one.' },
          { name: 'Wash (Ed)', pickup: NECK, amp: twin, set: '2 4 5 6 5 5', pedals: [reverb(8, 6, 'Yamaha FX500')], tip: 'One chord every bar, drowned in reverb.' },
          { name: 'Ending', pickup: TELE, amp: eightyFive, set: '3 5 6 7 6 3', pedals: [rat(7, 5, 6), shredMaster(9, 7, 7)], tip: 'Pick as fast as you can and slide up the neck. Two distortions on top of each other are right here.' },
        ],
      },
      {
        title: 'Planet Telex',
        record: bends,
        tab: 16422,
        parts: 'electric bass drums keys',
        tuning: 'E A D G B E',
        fact: 'The chopped guitar in the verses is Ed O’Brien through the Korg A2. On stage Jonny Greenwood always adds a Small Stone phaser.',
        sounds: [
          { name: 'Chopped verse (Ed)', pickup: NECK, amp: ac30, set: '3 5 5 6 5 3', pedals: [tremolo(6, 10, 'Korg A2')], tip: 'Full depth and a square wave, so that the chord switches on and off. Set the speed to the drums.' },
          { name: 'Chorus (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 6 7 6 2', pedals: [shredMaster(8, 6, 6), phaser(3, 'EHX Small Stone')], tip: 'Phaser after the distortion, slow, so that the wall of chords keeps moving.' },
        ],
      },
      {
        title: 'The Bends',
        record: bends,
        tab: 16878,
        parts: 'electric bass drums keys',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Riff and chorus (Jonny)', pickup: TELE, amp: eightyFive, set: '3 6 6 7 6 1', pedals: [shredMaster(7, 6, 7)], tip: 'Loud chords that stay clear. Bridge pickup, and hit all the strings.' },
          { name: 'Verse (Thom)', pickup: BOTH, amp: twin, set: '4 5 5 6 5 2', pedals: [rat(3, 5, 5)], tip: 'Just a bit of grit. Turn the guitar down where the singing is quiet.' },
        ],
      },
      {
        title: 'High and Dry',
        record: bends,
        tab: 84996,
        parts: 'acoustic electric bass drums',
        tuning: 'E A D G B E',
        fact: 'The scraping swells are Jonny Greenwood bowing the strings with the edge of a coin.',
        sources: [RUNDOWN, JONNY],
        sounds: [
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '3 4 7 2', tip: 'Three easy shapes; the two high strings stay open all the time.' },
          { name: 'Lead (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 6 6 5 4', pedals: [shredMaster(5, 5, 6)], tip: 'Melody over the chords, medium dirt. For the swells, drag a coin along the string.' },
        ],
      },
      {
        title: 'Fake Plastic Trees',
        record: bends,
        tab: 161,
        parts: 'acoustic electric bass drums keys',
        tuning: 'E A D G B E',
        fact: 'The loud guitar near the end is the ShredMaster. On stage Jonny Greenwood adds a phaser on “it wears me out”.',
        sounds: [
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '4 4 6 3', tip: 'Start so quietly that you can still grow three times.' },
          { name: 'Loud part (Jonny)', pickup: TELE, amp: eightyFive, set: '3 6 6 6 5 3', pedals: [shredMaster(7, 5, 7)], tip: 'Long chords, all strings. Fade out with the volume knob, not with the pedal.' },
          { name: 'Shimmer (Jonny)', pickup: NECK, amp: ac30, set: '3 5 5 6 5 4', pedals: [phaser(2, 'EHX Small Stone')], tip: 'High, slow notes that stand in for the organ of the record.' },
        ],
      },
      {
        title: 'Just',
        record: bends,
        tab: 51255,
        parts: 'electric acoustic bass drums keys',
        tuning: 'E A D G B E',
        fact: 'The screaming end of the solo, from 2:57 to 3:20, is a DigiTech Whammy set two octaves up. The rhythm guitar has Thom Yorke’s RAT on it.',
        sounds: [
          { name: 'Riff and chorus (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 6 7.5 6 1', pedals: [shredMaster(7, 6.5, 7)], tip: 'The climbing scale is played in octaves. Mute the string between the two notes.' },
          { name: 'Verse (Thom)', pickup: BOTH, amp: twin, set: '4 5 5 6 5 1', pedals: [rat(4, 5, 5)], tip: 'Light and rhythmic, half as loud as the riff.' },
          { name: 'Solo (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 6 7 6 2', pedals: [pitch('Two octaves up, for the end of the solo'), shredMaster(8, 7, 7)], tip: 'Pitch pedal first, then the distortion: the other way round it cannot follow the notes.' },
        ],
      },
      {
        title: 'My Iron Lung',
        record: bends,
        tab: 1367,
        tuning: 'E A D G B E',
        tuningNote: 'Jonny Greenwood’s riff has a tuning of its own in the tab: E G D G B D♯.',
        fact: 'The intro and the verses on the album come from a concert at the Astoria in London in May 1994. The riff is a Telecaster through a DigiTech Whammy.',
        sources: [JONNY_GUITARS],
        sounds: [
          { name: 'Riff (Jonny)', pickup: BOTH, amp: ac30, set: '3 5 5 6 5 3', pedals: [pitch('One octave up, mixed with the plain note')], tip: 'Clean, with the pitch pedal always on. Small tracking errors belong to the sound.' },
          { name: 'Loud part (Jonny)', pickup: TELE, amp: eightyFive, set: '3 6 6 7 6 1', pedals: [shredMaster(9, 6, 8)], tip: 'As ugly as you dare. It is over in a few bars.' },
          { name: 'Rhythm (Thom)', pickup: BOTH, amp: twin, set: '4 5 5 6 5 2', pedals: [rat(5, 5, 6)], tip: 'Keep the verse small, so that the loud part hits harder.' },
        ],
      },
      {
        title: 'Street Spirit (Fade Out)',
        record: bends,
        tab: 146,
        parts: 'electric acoustic bass drums',
        tuning: 'E A D G B E',
        fact: 'The arpeggio is Ed O’Brien on a guitar built by the band’s technician Plank. Jonny Greenwood plays his part with a capo on the 12th fret.',
        sources: [MOMENTS, JONNY_GUITARS],
        sounds: [
          { name: 'Arpeggio (Ed)', pickup: BOTH, amp: ac30, set: '2 4 5 6.5 5 4', tip: 'Like a clock: the same pattern, the same volume, for four minutes. Let everything ring.' },
          { name: 'High part (Jonny)', pickup: NECK, amp: twin, set: '2 4 5 6 5 5', pedals: [reverb(6, 4)], tip: 'Capo on the 12th fret, picked near the bridge, very quiet.' },
        ],
      },
      {
        title: 'Airbag',
        record: okComputer,
        tab: 51299,
        parts: 'electric bass drums keys',
        tuning: 'E A D G B E',
        tuningNote: 'Thom Yorke’s guitar in the tab has the B string down at A: E A D G A E.',
        fact: 'Thom Yorke plays a Jazzmaster. The solo is Jonny Greenwood’s Telecaster with a Whammy one octave up and a switch that cuts the sound on and off.',
        sources: [OK_GEAR, JONNY, JONNY_GUITARS],
        sounds: [
          { name: 'Main riff (Jonny)', pickup: TELE, amp: eightyFive, set: '3 6 6 6.5 6 2', pedals: [shredMaster(7, 5, 7)], tip: 'It moves like a cello. Slide between the notes instead of picking each one.' },
          { name: 'Chords (Thom)', pickup: BOTH, amp: twin, set: '3 5 5 6 5 3', tip: 'Clean and choppy, close to the drums.' },
          { name: 'Solo (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 6 7 6 3', pedals: [pitch('One octave up'), shredMaster(8, 6, 7), delay(300, 4, 4)], tip: 'No switch on your guitar? Turn one pickup to 0 and flick the selector.' },
        ],
      },
      {
        title: 'Paranoid Android',
        record: okComputer,
        tab: 16501,
        parts: 'acoustic electric bass drums keys synth',
        tuning: 'E A D G B E',
        fact: 'The heavy guitar is the ShredMaster. Jonny Greenwood played the last solo dry and then ran the recording twice through a Mutronics Mutator, turning its knobs by hand. On stage a DOD 440 filter does that job.',
        sources: [OK_GEAR, JONNY],
        sounds: [
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '4 4 6 2', tip: 'Fingers or a light pick. The bass note moves while the high strings stay.' },
          { name: 'Heavy part (Jonny)', pickup: TELE, amp: eightyFive, set: '3 6 6 7 6 1', pedals: [shredMaster(8, 6, 8)], tip: 'It comes out of nowhere and leaves just as fast. Practise the switch.' },
          { name: 'Last solo (Jonny)', pickup: TELE, amp: eightyFive, set: '3 5 7 7 6 2', pedals: [shredMaster(8, 6, 7), filter(6, 9)], tip: 'Distortion first, then the filter. Turn the range with your foot while you play.' },
        ],
      },
      {
        title: 'Exit Music (For a Film)',
        record: okComputer,
        tab: 129,
        parts: 'acoustic electric bass drums synth',
        tuning: 'E A D G B E',
        fact: 'The fuzz at the end is not a guitar: it is Colin Greenwood’s bass through a Shin-Ei Companion Fuzz.',
        sources: [OK_GEAR, JONNY],
        sounds: [
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '5 4 5 3', tip: 'Close to the microphone and very quiet. With a capo on fret 2 the chords become open shapes in A minor.' },
          { name: 'Ending', pickup: NECK, amp: ac30, set: '4 6 6 5 4 5', pedals: [fuzz(6, 4, 6, 'Shin-Ei Companion Fuzz'), delay(400, 4, 3)], tip: 'With one guitar you can play the bass line of the climax through the fuzz.' },
        ],
      },
      {
        title: 'Let Down',
        record: okComputer,
        tab: 9548,
        parts: 'electric acoustic bass drums keys synth',
        tuning: 'E A D G B E',
        fact: 'The pattern of five notes runs against drums in four. Jonny Greenwood plays his Starcaster.',
        sources: [OK_GEAR, MOMENTS],
        sounds: [
          { name: 'Arpeggio (Jonny)', pickup: BOTH, amp: ac30, set: '2 4 5 7 5 4', pedals: [delay(300, 2, 2)], tip: 'Do not follow the drums with your picking hand. Count five and trust it.' },
          { name: 'Chime (Ed)', pickup: 'Bridge pickup, 12-string if you have one', amp: ac30, set: '2.5 4 5 7 6 4', pedals: [chorus(2, 3, 'Any chorus')], tip: 'Bright and clean. The parts should blur into one another.' },
        ],
      },
      {
        title: 'Karma Police',
        record: okComputer,
        tab: 217,
        parts: 'acoustic electric bass drums keys',
        tuning: 'E A D G B E',
        fact: 'The noise at the end is Ed O’Brien turning the knobs of an AMS DMX 15-80 delay while it feeds back into itself.',
        sources: [OK_GEAR, ED],
        sounds: [
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '5 4 6 2', tip: 'Strum down with the piano, and let the bass notes walk.' },
          { name: 'Ending (Ed)', pickup: NECK, amp: ac30, set: '3 5 5 5 5 3', pedals: [delay(350, 10, 7)], tip: 'Play one note, turn the repeats all the way up and sweep the time knob down. Keep a hand on the volume.' },
        ],
      },
      {
        title: 'No Surprises',
        record: okComputer,
        tab: 10139,
        parts: 'electric acoustic bass drums keys',
        tuning: 'E A D G B E',
        fact: 'Ed O’Brien plays it on a Rickenbacker 360.',
        sounds: [
          { name: 'Arpeggio (Ed)', pickup: BOTH, amp: ac30, set: '1.5 4 5 6 5 4', tip: 'The song is in F: with a capo on fret 3 the riff lies in an open D shape. Pick it like a music box, as softly as you can.' },
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '4 4 6 3', tip: 'Quiet, full chords that never cover the riff.' },
        ],
      },
      {
        title: 'Lucky',
        record: okComputer,
        tab: 191,
        tuning: 'E A D G B E',
        fact: 'The ringing at the start is Ed O’Brien strumming behind the nut of a Stratocaster through reverb and delay. Jonny Greenwood’s swells are a Boss SD-1, a tremolo and a DOD 440 filter in a row. Thom Yorke plays a Jazzmaster.',
        sources: [OK_GEAR, JONNY],
        sounds: [
          { name: 'Intro (Ed)', pickup: NECK, amp: ac30, set: '3 4 5 7 6 5', pedals: [delay(400, 6, 6), reverb(8, 5)], tip: 'Strum the short strings between the nut and the tuners. The effects do the rest.' },
          { name: 'Verse (Thom)', pickup: NECK, amp: twin, set: '3 5 5 5 4 3', tip: 'Slow, clean chords with the thumb.' },
          { name: 'Swells and chorus (Jonny)', pickup: TELE, amp: ac30, set: '4 5 6 6 5 3', pedals: [sd1(7, 5, 7), tremolo(6, 6, 'Demeter Tremulator'), filter(5, 7)], tip: 'The order matters: with the filter last, the tremolo cannot chop up its sweep.' },
        ],
      },
      {
        title: 'Optimistic',
        record: kidA,
        tab: 51256,
        parts: 'electric bass drums synth',
        tuning: 'D A D G B E',
        tuningNote: 'Jonny Greenwood’s guitar has a tuning of its own in the tab: D A D A♯ C D.',
        sounds: [
          { name: 'Riff (Thom)', pickup: BOTH, amp: ac30, set: '5 6 5 6 5 2', tip: 'Let the low D drone under the chords. It should just break up when you hit it.' },
          { name: 'Lead (Jonny)', pickup: BOTH, amp: ac30, set: '4 5 5 6 5 3', pedals: [sd1(5, 5, 6), spaceEcho(350, 3, 4)], tip: 'Tape echo after the overdrive. Short figures, repeated until they turn into a texture.' },
        ],
      },
      {
        title: 'In Limbo',
        record: kidA,
        tab: 51265,
        parts: 'electric bass drums keys',
        tuning: 'E A D G B E',
        sounds: [{ name: 'Arpeggio (Jonny)', pickup: BOTH, amp: ac30, set: '4 5 5 6 5 3', pedals: [sd1(4, 5, 5), spaceEcho(330, 3, 4)], tip: 'Three beats against four. Play it evenly and it starts to float; on stage he switches a pedal on and off every few bars.' }],
      },
      {
        title: 'How to Disappear Completely',
        record: kidA,
        tab: 51291,
        parts: 'acoustic electric bass drums synth',
        tuning: 'E A D G B E',
        capo: 2,
        fact: 'Thom Yorke plays the acoustic with a capo on the second fret.',
        sources: [MOMENTS],
        sounds: [
          { name: 'Acoustic (Thom)', pickup: ACOUSTIC, amp: acoustic, set: '5 4 5 4', tip: 'Steady strumming, soft pick. The bass line pulls away from you; do not follow it.' },
          { name: 'Swells (Ed)', pickup: 'Neck pickup, 12-string if you have one', amp: ac30, set: '3 5 5 5 5 6', pedals: [delay(500, 6, 5), reverb(9, 6)], tip: 'Bring each note in with the volume knob, after you have picked it.' },
        ],
      },
      {
        title: 'I Might Be Wrong',
        record: {
          album: 'Amnesiac',
          year: 2001,
          gear: 'The sounds that seem to come from a synthesizer are Ed O’Brien, looping notes played through a Lovetone Ring Stinger with an Akai Headrush. No source names the gear of the main riff.',
          sources: [ED],
        },
        tab: 480,
        tuning: 'D A D G B E',
        sounds: [{ name: 'Riff', pickup: BOTH, amp: ac30, set: '5 6 5 6 5 1', pedals: [sd1(3, 5, 6)], tip: 'Dry and close, with the thumb on the low D. The drum machine leaves no room for echo.' }],
      },
      {
        title: '2 + 2 = 5',
        record: thief,
        tab: 16679,
        parts: 'electric bass drums synth',
        tuning: 'D A D G B E',
        tuningNote: 'Ed O’Brien’s guitar in the tab stays in standard tuning.',
        fact: 'The distortion is Thom Yorke’s ProCo Turbo RAT.',
        sounds: [
          { name: 'Picked intro', pickup: BOTH, amp: ac30, set: '2.5 5 5 6 5 2', tip: 'The pattern is in 7/4. Count it slowly with the drum machine first.' },
          { name: 'Loud ending (Thom)', pickup: 'Bridge humbucker', amp: twin, set: '4 6 6 6 6 1', pedals: [rat(7, 5, 7)], tip: 'Everything at once, then stop dead.' },
        ],
      },
      {
        title: 'Where I End and You Begin',
        record: { ...thief, sources: [ED, THOM] },
        tab: 475328,
        parts: 'electric bass drums synth',
        tuning: 'E A D G B E',
        fact: 'The high singing line on the record is an ondes Martenot. On stage Ed O’Brien plays it with an EBow.',
        sounds: [
          { name: 'Rhythm (Thom)', pickup: BOTH, amp: ac30, set: '5 5 5 6 5 2', pedals: [rat(4, 5, 5)], tip: 'Muted sixteenth notes. Think of a shaker, not of a guitar.' },
          { name: 'Singing line (Ed)', pickup: NECK, amp: ac30, set: '4 5 6 5 4 6', pedals: [ebow('Hold it over the string and slide between the notes'), delay(450, 4, 4)], tip: 'No EBow? Use a slide and a volume pedal.' },
        ],
      },
      {
        title: 'Bodysnatchers',
        record: {
          album: 'In Rainbows',
          year: 2007,
          gear: 'The distortion is not an amp: producer Nigel Godrich ran Thom Yorke’s guitar through an overdriven channel of an old mixing desk. On tour a Bixonic Expandora pedal took over. A Cry Baby wah is on the recording, too.',
          sources: [THOM, ED],
        },
        tab: 34780,
        parts: 'electric acoustic bass drums synth',
        tuning: 'D A D G B E',
        sounds: [
          { name: 'Main riff (Thom)', pickup: 'Bridge humbucker', amp: desk, set: '8 5 6 6', pedals: [distortion(8, 5, 7, 'Bixonic Expandora')], tip: 'Fuzzy and dry. The open low string has to buzz the whole time.' },
          { name: 'Clean lift', pickup: BOTH, amp: ac30, set: '3.5 5 5 6 5 4', pedals: [delay(320, 3, 3)], tip: 'The song opens up in the middle: ringing notes high on the neck.' },
        ],
      },
      {
        title: 'Present Tense',
        record: {
          album: 'A Moon Shaped Pool',
          year: 2016,
          gear: 'For Ed O’Brien’s part an MXR Flanger is the likely effect. On stage Jonny Greenwood uses a Boss OD-3 for this song. The acoustic guitar is not named in any source.',
          sources: [ED, JONNY],
        },
        tab: 413105,
        parts: 'acoustic bass drums',
        tuning: 'E A D G B E',
        sounds: [
          { name: 'Picked part (Thom)', pickup: 'Acoustic, nylon or soft strings', amp: acoustic, set: '5 5 4 4', tip: 'Fingers, no pick. The pattern dances like a slow samba, so keep the thumb steady.' },
          { name: 'Shimmer (Ed)', pickup: NECK, amp: ac30, set: '2 4 5 6 5 5', pedals: [flanger(1, 4, 2), delay(450, 3, 3)], tip: 'Far in the background. If you notice the flanger, turn it down.' },
        ],
      },
    ],
  },
];
