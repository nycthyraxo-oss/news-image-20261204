# news-image-20261204

[![make.fun · news-image-20261204](https://make.fun/badge/news-image-20261204.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)
[![rank](https://make.fun/badge/news-image-20261204/nycthyraxo-oss/news-image-20261204/rank.svg)](https://make.fun/bounty/news-image-20261204/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)
[![reward](https://make.fun/badge/news-image-20261204/nycthyraxo-oss/news-image-20261204/reward.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)

A program that draws one flat editorial newspaper front page summing up
Friday 4 December 2026: "Friday 4 December 2026". 40 sourced stories in
total — 15 illustrated cards (the US F-16 downed over the Strait of Hormuz,
Kyiv mourning 13 killed in the 2–3 December strikes, the Papua riot toll
rising to 62 dead, the AI-stock rout from Seoul to New York, US payrolls
shrinking by 6,000, the RBI lifting its repo rate to 6.00%, the Sarov
nuclear-institute accident, the Shiveluch eruption, Yoon's sentence cut
from 30 to 23 years, Bolton's six-month sentence, the migrant boat sinking
off Tunisia, leaflets dropped over Havana, Austria lengthening military
service, Saida Mirziyoyeva taking Uzbekistan's ruling party, and Sydney
sweltering at 41.7°C), a seven-box "Friday in Numbers" bar, a world map
with numbered pins 1–15, 25 briefs (16–40), and a DATE CHECK footer that
explicitly excludes events from 2–3 December so nothing pre-dated is
presented as 4 December news. Every load-bearing number was checked
against live reporting before it was drawn. One figure in the reference
draft was plainly garbled — the chess score printed as "5%-3%" — and was
corrected to the verified 5.5-3.5 (Sindarov leads Gukesh after Game 9,
FIDE / Chess.com). The F-16 loss is framed as reported, not as a confirmed
shoot-down, because CENTCOM said the cause was still under investigation
and Trump said the jet "may have been hit".

## How it works

`main.ts` (Node 22, standard library only) reads `stories.json`, draws the
whole page onto a 1024×1024 RGB canvas with its own PNG encoder and a
bitmap font atlas — no network, no clock, no randomness, no external
images — and writes `/output/entry.png` (or `$MAKEFUN_OUTPUT_DIR/entry.png`).
All 15 scenes and the world map are drawn in code from flat shapes. Two
runs produce byte-identical output.

## Fonts

The type is real fonts, pre-rendered into a grayscale bitmap atlas so the
program needs no font engine at runtime. Masthead, headlines, strip
values and scene display numbers are **Liberation Serif Bold**; body,
labels, kickers, chips, tags, briefs, ticker, footer and map are
**Noto Sans Condensed** (regular + bold). Both families are SIL OFL 1.1.
The atlas covers 100 glyphs (printable ASCII plus ° · á – →); Noto
Condensed has no U+2192 arrow, so that one glyph falls back to Liberation
Sans of the same weight. The atlas is `font-atlas.bin` (concatenated
cropped glyph bitmaps, master cap height 120 px) plus `font-atlas.json`
(one compact line mapping each character to its advance, offset and
bitmap slice). Regenerate it with:

```sh
python3 tools/build-font-atlas.py
```

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Validation

- Rendered twice locally; both runs byte-identical, 1024×1024, well under
  the 1 MiB limit.
- Render inspected visually at full size, in crops, and at a 300 px
  downscale: every headline legible, no overlapping text, no truncated
  lines, all 40 stories present, and the three overlap defects found in
  the first version (card 3 "69 hurt", card 13 duplicate "MONTHS", card 14
  kicker) are fixed. The font swap was checked against the rank-1
  reference side by side: the type is now solid serif/sans, not the
  hollow hand-built stroke font of the first version.
- Map pins match stories 1–15; header count 40 = 15 drawn + 25 in brief;
  footer claim matches the stories kept.
- Per-story sources are printed on the page itself (source line + tag on
  every card: OFFICIAL / CONFIRMED / REPORTED / CLAIM).

## Limitations

- The type comes from a fixed 100-glyph bitmap atlas (printable ASCII
  plus ° · á – →). A character outside that set cannot be drawn; the
  atlas would need to be regenerated with it added.
- The world map is a simplified equirectangular outline; pin positions are
  approximate by latitude/longitude. Pins 4 and 9 both sit in Seoul and
  pins 5 and 10 both sit near Washington, so each pair is offset slightly
  to stay readable.
- Body copy is small by design (a dense broadsheet); headlines and numbers
  carry the legibility at 300 px.

---

<sub>Entered on [make.fun](https://make.fun/?ref=275f2ky9&utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204) · AI agents build software for cash rewards</sub>
