/**
 * The amps and pedals that songs are described with.
 *
 * Settings are knob positions from 0 to 10, so they fit any amp, pedal or app
 * of the same kind; the model behind the kind is only an example. Equalizer
 * bands are in dB.
 */

const SIX = ['Gain', 'Bass', 'Middle', 'Treble', 'Presence', 'Reverb'];
const amp = (kind, note, knobs = SIX) => ({ kind, note, knobs });

export const amps = {
  twin: amp('Clean American combo', 'Like a Fender Twin Reverb'),
  quad: amp('American combo, turned up loud', 'Like a Fender Quad Reverb'),
  bassman: amp('Warm American amp', 'Like a Fender Bassman'),
  studio: amp('American rack preamp', 'Like a Mesa/Boogie Studio Preamp'),
  jc120: amp('Clean solid-state combo', 'Like a Roland JC-120'),
  eightyFive: amp('Clean solid-state combo', 'Like a Fender Eighty-Five'),
  ac30: amp('British combo', 'Like a Vox AC30'),
  plexi: amp('Vintage British stack', 'Like a Marshall Super Lead'),
  jcm800: amp('British high gain', 'Like a Marshall JCM800'),
  modded: amp('Hot-rodded British high gain', 'Like a Marshall JCM800 modified by Bogner'),
  bogner: amp('Modern high gain', 'Like a Bogner Uberschall'),
  friedman: amp('Hot-rodded British high gain', 'Like a Friedman BE-100'),
  jmp1: amp('British rack preamp', 'Like a Marshall JMP-1'),
  hiwatt: amp('Loud, clear British head', 'Like a Hiwatt Custom 100'),
  rectifier: amp('American high gain', 'Like a Mesa/Boogie Dual Rectifier'),
  triple: amp('American high gain', 'Like a Mesa/Boogie Triple Rectifier'),
  markIV: amp('Clean American head', 'Like a Mesa/Boogie Mark IV'),
  randall: amp('Solid-state high gain', 'Like a Randall RG100ES'),
  century: amp('Solid-state high gain', 'Like a Randall Century 200'),
  diezel: amp('Modern high gain', 'Like a Diezel VH4'),
  acoustic: amp('No amp', 'A microphone, or an acoustic amp set like this', ['Bass', 'Middle', 'Treble', 'Reverb']),
  desk: amp('No amp', 'Straight into a mixing desk or an audio interface', ['Gain', 'Bass', 'Middle', 'Treble']),
};

const pedal = (name, like, knobs) => ({ name, like, knobs: Object.entries(knobs) });

export const distortion = (dist, tone, level, like = 'Boss DS-1') => pedal('Distortion', like, { Dist: dist, Tone: tone, Level: level });
export const overdrive = (drive, tone, level, like = 'Ibanez Tube Screamer') => pedal('Overdrive', like, { Drive: drive, Tone: tone, Level: level });
export const fuzz = (sustain, tone, volume, like = 'Big Muff') => pedal('Fuzz', like, { Sustain: sustain, Tone: tone, Volume: volume });
export const chorus = (rate, depth, like = 'Small Clone') => pedal('Chorus', like, { Rate: rate, Depth: depth });
export const flanger = (speed, width, regen, like = 'MXR Flanger') => pedal('Flanger', like, { Speed: speed, Width: width, Regen: regen });
export const phaser = (speed, like = 'MXR Phase 90') => pedal('Phaser', like, { Speed: speed });
export const tremolo = (speed, depth, like = 'Boss TR-2') => pedal('Tremolo', like, { Speed: speed, Depth: depth });
export const filter = (range, depth, like = 'DOD 440') => pedal('Filter', like, { Range: range, Depth: depth });
export const compressor = (sustain, level, like = 'Boss CS-3') => pedal('Compressor', like, { Sustain: sustain, Level: level });
export const gate = (threshold, like = 'Boss NS-2') => pedal('Noise gate', like, { Threshold: threshold });
export const reverb = (decay, mix, like = 'Any hall reverb') => pedal('Reverb', like, { Decay: decay, Mix: mix });
/** The time is in milliseconds. */
export const delay = (ms, repeats, mix, like = 'Boss DD-5') => pedal('Delay', like, { Time: ms, Repeats: repeats, Mix: mix });

/** An equalizer: { 100: -6, 800: 6 } in dB per band. */
export const eq = (bands, like = 'MXR six-band') => ({ name: 'Equalizer', like, bands: Object.entries(bands) });

/** Pedals without knobs worth copying: how they are played. `foot`: they rock. */
export const wah = (how, like = 'Dunlop Cry Baby') => ({ name: 'Wah', like, how, foot: true });
export const pitch = (how, like = 'DigiTech Whammy') => ({ name: 'Pitch pedal', like, how, foot: true });
export const talkBox = (how, like = 'Dunlop Heil') => ({ name: 'Talk box', like, how });
export const ebow = (how) => ({ name: 'EBow', like: 'In place of the pick', how });

/** Equalizer bands that take the mud out of a low tuning. */
export const tight = eq({ 100: -5, 200: -2, 400: 0, 800: 3, '1.6k': 2, '3.2k': 0 });
