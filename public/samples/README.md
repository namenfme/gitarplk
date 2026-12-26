# Recordings the sound engine uses

The engine (`public/engine/sound/`) makes most of its sound itself: strings
are simulated, and organ, strings, pads, winds, voices and synth leads are
synthesised. Three small packs of recordings help it. All of them come from
public-domain libraries.

| Pack            | What it is for                                              | Made by                      |
|-----------------|-------------------------------------------------------------|------------------------------|
| `strings-1.bin` | plucks, about 60 ms each, that set the simulated strings of guitars and basses in motion | `scripts/build-strings.mjs` from `scripts/sources/` |
| `drums.bin`     | drum kit and percussion hits                                | `scripts/build-samples.mjs`  |
| `piano.bin`     | piano notes                                                 | `scripts/build-samples.mjs`  |

The file formats are described at the top of the two scripts.

## Where the recordings come from

| Recording                         | Source                                                                                                         | Licence |
|-----------------------------------|----------------------------------------------------------------------------------------------------------------|---------|
| electric guitar plucks and mutes  | Karoryfer Samples, Black And Green Guitars, black guitar, `ord/twang` and `stac` ([repo](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars)) | CC0 1.0 |
| bass plucks                       | Karoryfer Samples, Black And Blue Basses, `darkblack` ([repo](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses)) | CC0 1.0 |
| nylon guitar plucks               | FreePats, Spanish Classical Guitar, version 2019-06-18 ([page](https://freepats.zenvoid.org/Guitar/acoustic-guitar.html)) | CC0 1.0 |
| piano                             | Osiris Piano, mic A ([repo](https://github.com/sfzinstruments/Osiris_Piano))                                    | CC0 1.0 |
| drums                             | Karoryfer Samples, Big Rusty Drums and Swirly Drums; Virtuosity Drums (hand percussion) ([1](https://github.com/sfzinstruments/karoryfer.big-rusty-drums), [2](https://github.com/sfzinstruments/karoryfer.swirly-drums), [3](https://github.com/sfzinstruments/virtuosity_drums)) | CC0 1.0 |

CC0 1.0 Universal is a public-domain dedication: the recordings may be used,
changed and shared without asking or crediting, though credit is given here.

Give a pack a new file name when its content changes (`strings-2.bin`):
browsers keep these files for a week.
