# Guitar Pro test fixtures

These files are copied unmodified from the alphaTab project's test data
(https://github.com/CoderLine/alphaTab, `packages/alphatab/test-data/`),
which is licensed under the Mozilla Public License 2.0
(https://mozilla.org/MPL/2.0/). Prefixes name the source folder:
`gp3-` guitarpro3, `gp4-` guitarpro4, `gp5-` guitarpro5, `gpx-` guitarpro6,
`gp-` guitarpro7. `gp-multi-track.gp` and `gp-percussion.gp` come from
`visual-tests/layout/multi-track.gp` and `visual-tests/special-tracks/percussion.gp`.

They are used only by `tests/parser-gp.test.mjs`, which parses each file with
GITARPLK's own parser and with alphaTab (a dev dependency) and compares the
results, drum hits included. `gp5-canon.gp5` is Pachelbel's Canon in D (public domain composition).
