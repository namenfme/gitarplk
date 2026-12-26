/**
 * Loads the two kinds of recorded material the band uses.
 *
 *   strings-1.bin   the plucks (16-bit PCM, see scripts/build-strings.mjs)
 *   drums.bin       drum hits, and piano.bin piano notes (AAC files back to
 *                   back, see scripts/build-samples.mjs)
 */

/** @returns {{ [set: string]: Array<{ midi, f0, gain, rate, data: Float32Array, length }> }} */
export function parsePlucks(buffer) {
  const { header, base } = readHeader(buffer);
  const pcm = new Int16Array(buffer, base);
  const sets = {};
  for (const [name, list] of Object.entries(header.sets)) {
    sets[name] = list
      .map(({ midi, f0, gain, offset, length }) => {
        const data = new Float32Array(length + 2);
        for (let i = 0; i < length; i++) data[i] = pcm[offset + i] / 32768;
        return { midi, f0, gain, rate: header.rate, data, length };
      })
      .sort((a, b) => a.midi - b.midi);
  }
  return sets;
}

/**
 * Unpacks a pack of AAC files.
 * @param {ArrayBuffer} buffer
 * @param {(bytes: ArrayBuffer) => Promise<{ data: Float32Array, rate: number }>} decode
 */
export async function parseSamples(buffer, decode) {
  const { header, base } = readHeader(buffer);
  return Promise.all(
    header.samples.map(async (s) => {
      const { data, rate } = await decode(buffer.slice(base + s.offset, base + s.offset + s.length));
      return { id: s.id, midi: s.midi, cents: s.cents || 0, gain: s.gain || 1, rate, data, start: Math.max(0, attackStart(data, rate, s.onset || 0)) };
    })
  );
}

/** Drum hits by name; a name with several recordings plays them in turn. */
export function drumKit(samples) {
  const kit = {};
  for (const sample of samples) {
    const name = sample.id.replace(/2$/, '');
    (kit[name] ||= []).push(sample);
  }
  return kit;
}

function readHeader(buffer) {
  const length = new DataView(buffer).getUint32(0, true);
  return { header: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))), base: 4 + length };
}

/**
 * Decoders differ in how much encoder delay they trim. The attack should come
 * `onset` seconds into the sample; anything beyond that is skipped.
 */
function attackStart(data, rate, onset) {
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = Math.abs(data[i]);
    if (v > peak) peak = v;
  }
  let first = 0;
  while (first < data.length && Math.abs(data[first]) < peak * 0.03) first++;
  const extra = first - Math.round(onset * rate);
  return extra > 0 && extra < 0.1 * rate ? extra : 0;
}
