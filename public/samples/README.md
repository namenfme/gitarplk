# Instrument samples

The band engine (`public/engine/audio.js`) plays every part of a score from
five sample packs. Each `.bin` pack is built by `scripts/build-samples.mjs`
from public-domain recordings; the format is described at the top of that
script (a JSON header, then AAC files back to back).

| Pack           | Plays                                  | Source                                                                                                         | Licence |
|----------------|----------------------------------------|----------------------------------------------------------------------------------------------------------------|---------|
| `electric.bin` | electric guitars, palm mutes           | Karoryfer Samples, Black And Green Guitars, black guitar, `ord/twang` and `stac` ([repo](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars)) | CC0 1.0 |
| `bass.bin`     | bass, synth bass                       | Karoryfer Samples, Black And Blue Basses, `darkblack` ([repo](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses)) | CC0 1.0 |
| `nylon.bin`    | nylon and steel-string guitars, harp   | FreePats, Spanish Classical Guitar, version 2019-06-18 ([page](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html)) | CC0 1.0 |
| `piano.bin`    | piano, bells                           | Osiris Piano, mic A ([repo](https://github.com/sfzinstruments/Osiris_Piano))                    | CC0 1.0 |
| `drums.bin`    | drum kit and percussion                | Karoryfer Samples, Big Rusty Drums and Swirly Drums; Virtuosity Drums (hand percussion) ([1](https://github.com/sfzinstruments/karoryfer.big-rusty-drums), [2](https://github.com/sfzinstruments/karoryfer.swirly-drums), [3](https://github.com/sfzinstruments/virtuosity_drums)) | CC0 1.0 |

Organ, strings, pads, winds, voices and synth leads have no pack: the engine
synthesises them.

CC0 1.0 Universal is a public-domain dedication: the recordings may be used,
changed and shared without asking or crediting, though credit is given here.

Processing: drum microphones are mixed to one mono hit; leading silence is
cut, tails are faded and peaks set to -1 dBFS; tuned notes are measured and
their deviation from equal temperament stored in cents; electric guitar and
bass notes get a seamless loop so they can ring as long as a score asks.

`guitar/*.m4a` are the single electric-guitar notes the first version of the
player used (Black And Green Guitars, CC0 1.0). The current engine does not
load them.
