# CS Geetika Mittal: icon assets (internal documentation, not for the public site)

Status: PROPOSED, awaiting reviewer approval. Not in the repository.

## Design
- "GM" monogram, navy #0f2347 (radial gradient from #234281), muted gold #dcc391, thin ring.
- Same concept, centre, baseline, ring and cap-height as the earlier approved Georgia version
  (the Georgia version is kept separately in `cs-icons-georgia-reference/`, reference only, not to be shipped).

## Font used for the letter outlines
- Font: **Noto Serif**, **Bold** (wght 700, wdth 100)
- Version: 2.015
- Copyright: Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic)
- Licence: **SIL Open Font License, Version 1.1** (https://openfontlicense.org). Copy of the licence text: `OFL.txt` in this folder.
- Source file: https://github.com/google/fonts/raw/main/ofl/notoserif/NotoSerif[wdth,wght].ttf
  (variable font; instanced to a static Bold with fontTools `instancer`; the instance is only used locally to read outlines).
- Use here: only the glyph outlines of "G" and "M" are converted into SVG paths. The icons contain no font file and no
  font references (no `<text>`, no `font-family`). The font itself is not distributed.
- The OFL permits using the font software in designs and graphics. This note is a record of the source and licence,
  not legal advice. Keep this file and OFL.txt with the asset sources.

## Files
| File | Notes |
|---|---|
| favicon.svg | circle icon, "GM" as two paths, transparent corners |
| _square.svg | full-bleed square source for the PNGs |
| favicon-32.png, apple-touch-icon.png (180), icon-192.png, icon-512.png | rendered from the path SVGs |
| preview-sheet.png, georgia-vs-noto.png | review previews |

## Measurements
- Cap-height matched to the Georgia version (Georgia 0.6929 em, Noto Serif 0.714 em); Noto is slightly narrower
  (favicon text width 45.45 vs 49.59 units of 64; square 350.2 vs 382.1 units of 512). Letter-spacing and baseline unchanged.
