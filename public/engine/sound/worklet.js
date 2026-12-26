/** Runs the band in the browser's audio thread. */

import { Band } from './band.js';
import { handle } from './protocol.js';

class BandProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.band = new Band(sampleRate, { onMessage: (message) => this.port.postMessage(message) });
    this.port.onmessage = ({ data }) => handle(this.band, data);
    this.blocks = 0;
  }

  process(inputs, [output]) {
    const [left, right] = output;
    this.band.frame = currentFrame;
    this.band.process(left, right || left, left.length);
    // Level of the mix for the page, about 15 times a second.
    if (++this.blocks % 24 === 0) this.port.postMessage({ type: 'level', value: this.band.meter });
    return true;
  }
}

registerProcessor('gitarplk-band', BandProcessor);
