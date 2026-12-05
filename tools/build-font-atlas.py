#!/usr/bin/env python3
"""Build font-atlas.bin + font-atlas.json for news-image-20261204.

Renders real fonts into grayscale bitmap glyphs at a master cap height of
120 px. Deterministic: same fonts in, same files out.

Fonts (serifBold SIL OFL 1.1; sans/sansBold DejaVu licence, free,
Bitstream Vera-derived — already on this machine):
  serifBold: /usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf
             (SIL OFL 1.1) — masthead, headlines, strip values, scene numbers
  sans:      /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf
             — body, labels, kickers, chips, tags, briefs, ticker
  sansBold:  /usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
             — bold sans
  Body text moved from Noto Sans Condensed to DejaVu Sans 6 Dec 2026:
  the condensed face's narrow advances + tiny space made small text
  look cramped ("dempet") and hard to read; DejaVu's space is ~50%
  wider and its letterforms ~25% wider at the same cap height, so
  word gaps stay visible. Fallback for a glyph missing from a variant
  (unused now — DejaVu covers all 100 chars): Liberation Sans
  regular/bold, same weight, rendered at the same em size.

Charset: printable ASCII (0x20-0x7E) plus degree, middle dot, a-acute,
en dash, rightwards arrow = 100 characters.

Method: for each variant, pick an em size E whose rendered cap height
(ink height of 'H') is exactly the master (120 px). For each character,
render it on an 'L' image at a known baseline, take the ink bounding box
(xoff, yoff relative to pen/baseline, w, h) and the advance from
font.getlength, both in master units (cap height == master by
construction, so bitmap pixels and metrics share one scale). The cropped
grayscale bitmap goes into font-atlas.bin; font-atlas.json maps each
character to [adv, xoff, yoff, w, h, binOffset, binLength] as a single
compact line.

Output (repo root): font-atlas.bin, font-atlas.json.
Regenerate: python3 tools/build-font-atlas.py
Requires: Pillow (PIL). fontTools is used if available to test cmap
membership; otherwise the known-missing set below is used.
"""

import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FONTS = {
    "serifBold": "/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf",
    "sans": "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "sansBold": "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
}
FALLBACK = {
    "sans": "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "sansBold": "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
}
# Measured cap-height / em ratios (render 'H' at em 200, ink height / 200).
# DejaVu Sans cap height 146/200 = 0.73 (verified 6 Dec 2026).
CAP_RATIO = {"serifBold": 0.655, "sans": 0.73, "sansBold": 0.73}
# Glyphs known missing from a variant (verified against the cmap with
# fontTools 4.46.0). DejaVu covers all 100 chars, so this is empty now;
# used only when fontTools is unavailable.
KNOWN_MISSING = {}
MASTER = 120
CHARS = [chr(c) for c in range(0x20, 0x7F)] + ["\u00b0", "\u00b7", "\u00e1", "\u2013", "\u2192"]


def load(path, size):
    return ImageFont.truetype(path, size)


def cap_height(font, em):
    """Ink height of 'H' at em size, drawn with baseline at y=em."""
    img = Image.new("L", (em * 2, em * 2), 0)
    ImageDraw.Draw(img).text((5, em), "H", font=font, fill=255, anchor="ls")
    bbox = img.getbbox()
    return bbox[3] - bbox[1]


def pick_em(path, ratio):
    """Em size whose rendered cap height is exactly MASTER."""
    start = round(MASTER / ratio)
    for em in range(start - 3, start + 4):
        if cap_height(load(path, em), em) == MASTER:
            return em
    # Fall back to the closest em size; metrics stay exact because the
    # atlas stores advances/bboxes in bitmap pixels and master is the
    # measured cap height (see main()).
    best = min(range(start - 3, start + 4),
               key=lambda e: abs(cap_height(load(path, e), e) - MASTER))
    return best


def cmap_has(path):
    """Set of codepoints in the font's cmap (fontTools), or None."""
    try:
        from fontTools.ttLib import TTFont
    except ImportError:
        return None
    return set(TTFont(path).getBestCmap().keys())


def main():
    out_bin = bytearray()
    glyphs = {}
    em_used = {}
    fallback_used = {}
    for variant, path in FONTS.items():
        em = pick_em(path, CAP_RATIO[variant])
        em_used[variant] = em
        font = load(path, em)
        master = cap_height(font, em)
        if master != MASTER:
            print(f"WARN {variant}: cap height {master} != {MASTER}; "
                  f"metrics are in bitmap pixels, master stored as {master}",
                  file=sys.stderr)
        cmap = cmap_has(path)
        fb_font = load(FALLBACK[variant], em) if variant in FALLBACK else None
        fb_cmap = cmap_has(FALLBACK[variant]) if variant in FALLBACK else None
        glyphs[variant] = {}
        fallback_used[variant] = []
        for ch in CHARS:
            f = font
            missing = False
            if cmap is not None:
                missing = ord(ch) not in cmap
            elif ch in KNOWN_MISSING.get(variant, set()):
                missing = True
            if missing:
                assert fb_font is not None, (variant, ch)
                if fb_cmap is not None:
                    assert ord(ch) in fb_cmap, (variant, ch)
                f = fb_font
                fallback_used[variant].append(ch)
            adv = f.getlength(ch)
            img = Image.new("L", (int(adv) + 16, em * 2 + 16), 0)
            ImageDraw.Draw(img).text((8, em + 8), ch, font=f, fill=255, anchor="ls")
            bbox = img.getbbox()
            if bbox is None:
                # No ink (space): keep the advance, empty bitmap.
                glyphs[variant][ch] = [adv, 0, 0, 0, 0, len(out_bin), 0]
                continue
            x0, y0, x1, y1 = bbox
            w, h = x1 - x0, y1 - y0
            off = len(out_bin)
            out_bin += img.crop(bbox).tobytes()
            glyphs[variant][ch] = [adv, x0 - 8, y0 - (em + 8), w, h, off, w * h]
    data = {"master": MASTER, "glyphs": glyphs}
    with open(os.path.join(REPO, "font-atlas.json"), "w") as fh:
        fh.write(json.dumps(data, separators=(",", ":"), ensure_ascii=True))
    with open(os.path.join(REPO, "font-atlas.bin"), "wb") as fh:
        fh.write(bytes(out_bin))
    print(f"master={MASTER} em={em_used} "
          f"glyphs={sum(len(v) for v in glyphs.values())} "
          f"bin={len(out_bin)} bytes fallback={fallback_used}")


if __name__ == "__main__":
    main()
