/** What the page may ask of the band: { type, … } messages, in order. */
export function handle(band, message) {
  switch (message.type) {
    case 'bank':
      return band.setBank(message.name, message.bank);
    case 'song':
      return band.setSong(message.song);
    case 'play':
      return band.play(message.at, message.countIn);
    case 'stop':
      return band.stop();
    case 'seek':
      return band.seek(message.at);
    case 'speed':
      return band.setSpeed(message.speed);
    case 'loop':
      return band.setLoop(message.loop);
    case 'shift':
      return band.setShift(message.semitones);
    case 'track':
      return band.setTrack(message.index, message.change);
    case 'touch':
      return band.touch(message.note);
    case 'metronome':
      band.metronome = message.on;
      return undefined;
    case 'volume':
      band.volume = message.value;
      return undefined;
    default:
      return undefined;
  }
}
