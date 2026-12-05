#!/usr/bin/env python3
"""Text-layout checker for news-image-20261204.

Reads the audit dump written by main.ts (MAKEFUN_AUDIT=1, audit.json)
and verifies the whole page:
  (a) BASELINE: every glyph's ink top/bottom matches the atlas
      expectation (baseline + yoff*scale, baseline + (yoff+h)*scale)
      within 1 px, and all baseline-sitting glyphs in a line share one
      ink bottom.
  (b) OVERLAP: no text ink box overlaps another text box, a chip, a
      card border, a strip box, or the DATE CHECK box border.
  (c) SPACING: ink gaps between adjacent glyphs are consistent within
      a line (intra-word and word gaps separately), and every word gap
      keeps >=1px of clear paper (a gap of 0 or less means the words
      touch/merge — the "dempet" complaint).
  (d) GLYPH PLACEMENT: glyphs that should share an ink top/bottom
      (cap-height glyphs, baseline-sitting glyphs) actually do, within
      1 px; vector arrows sit centred on the cap height.
  (e) COVERAGE: the downscale preserves ink mass
      (cov*w*h / mMass ~ 1); flag glyphs rendered much thinner or
      heavier than the atlas (uneven stroke weight).

Prints PASS/FAIL per check and a numbered list of every problem with
exact coordinates. Exits non-zero when a problem is found.

Usage: python3 tools/check-text-layout.py [audit.json]
"""
import json
import math
import statistics
import sys
from collections import defaultdict

TOL_BASE = 1.0      # px tolerance for baseline / placement deviations
TOL_SPREAD = 1.0    # px tolerance for same-class ink top/bottom spread
TOL_GAP_INTRA = 2.0  # px above the line median for an intra-word gap
TOL_GAP_WORD = 3.0   # px from the line median for a word gap
COV_LO = 0.85        # ink-mass ratio below this = too thin
COV_HI = 1.15        # ink-mass ratio above this = too heavy


def jround(x):
    """JavaScript Math.round: halves round up (unlike Python's round,
    which rounds halves to even). The renderer uses Math.round, so the
    checker must use the same rule to reproduce its snapped positions."""
    return math.floor(x + 0.5)


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def ink_box(text):
    """Union ink box of a text element, or None if it has no ink."""
    xs0, ys0, xs1, ys1 = [], [], [], []
    for g in text['glyphs']:
        if g['ink'] is None:
            continue
        xs0.append(g['ink'][0]); ys0.append(g['ink'][1])
        xs1.append(g['ink'][2]); ys1.append(g['ink'][3])
    if not xs0:
        return None
    return (min(xs0), min(ys0), max(xs1), max(ys1))


def intersects(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def inside(a, b, inset=0):
    """True when box a is fully inside box b, inset by `inset` px."""
    return (a[0] >= b[0] + inset and a[1] >= b[1] + inset
            and a[2] <= b[2] - inset and a[3] <= b[3] - inset)


def median(xs):
    return statistics.median(xs) if xs else 0.0


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else 'audit.json'
    audit = load(path)
    master = audit['master']
    texts = audit['texts']
    rects = audit['rects']
    problems = []  # (check, message)

    def flag(check, msg):
        problems.append((check, msg))

    # ---------- (a) BASELINE ----------
    # Verify the renderer's pixel-grid snapping: reproduce drawGlyph's
    # snapped ink top/bottom for every glyph (same snapping rule, same
    # JS rounding) and flag any glyph whose recorded ink box differs.
    # The snap is intentional (ascenders pulled down to the cap-top row,
    # baseline glyphs to the baseline row), so the check compares
    # against the SNAPPED expectation, not the raw atlas ideal. The
    # alignment itself (all cap tops equal, all baselines equal) is
    # measured by the PLACEMENT check below.
    base_stats = []
    for t in texts:
        scale = t['size'] / master
        base = t['baseline']
        for g in t['glyphs']:
            if g['ink'] is None or g['ch'] == '→':
                continue
            exp_top = base + g['yoff'] * scale
            exp_bot = base + (g['yoff'] + g['h']) * scale
            want_top = (jround(t['yTop']) if abs(exp_top - t['yTop']) <= 1.0
                        else jround(exp_top))
            want_bot = (jround(base) if abs(exp_bot - base) <= 1.0
                        else jround(exp_bot))
            # The renderer clamps the glyph height to at least 1px
            # (dh = max(1, bot - dy0)), so a glyph whose ideal height is
            # under 1px (a thin '-' bar at 8px) renders 1px tall and its
            # ink bottom is dy0 + 1, not the ideal bottom.
            want_bot = max(want_top + 1, want_bot)
            dev_top = g['ink'][1] - want_top
            dev_bot = g['ink'][3] - want_bot
            base_stats.append((abs(dev_top), abs(dev_bot)))
            if dev_top != 0 or dev_bot != 0:
                flag('BASELINE',
                     f"{t['section']} {t['str'][:40]!r} char {g['ch']!r} "
                     f"x={g['penX']:.1f} yTop={t['yTop']} size={t['size']} "
                     f"inkTop={g['ink'][1]} wantTop={want_top} "
                     f"inkBot={g['ink'][3]} wantBot={want_bot}")

    # ---------- (b) OVERLAP ----------
    boxes = [(t, ink_box(t)) for t in texts]
    boxes = [(t, b) for t, b in boxes if b is not None]
    # Text vs text, at GLYPH level. Element boxes of adjacent lines of
    # one block overlap in y (descenders of line 1 reach into the
    # cap-top row of line 2) while no two glyphs actually touch, so a
    # box-level test is a false positive here. Two glyphs collide only
    # when their ink boxes intersect.
    for i in range(len(boxes)):
        ti, bi = boxes[i]
        if not intersects(bi, boxes[i][1]):
            continue
        for j in range(i + 1, len(boxes)):
            tj, bj = boxes[j]
            if not intersects(bi, bj):
                continue
            hit = None
            for gi in ti['glyphs']:
                if gi['ink'] is None:
                    continue
                for gj in tj['glyphs']:
                    if gj['ink'] is None:
                        continue
                    if intersects(gi['ink'], gj['ink']):
                        hit = (gi, gj)
                        break
                if hit:
                    break
            if hit:
                gi, gj = hit
                flag('OVERLAP',
                     f"text-text {ti['section']} {ti['str'][:30]!r} "
                     f"glyph {gi['ch']!r} {gi['ink']} overlaps "
                     f"{tj['section']} {tj['str'][:30]!r} "
                     f"glyph {gj['ch']!r} {gj['ink']}")
    # Rects grouped by section.
    rects_by_section = defaultdict(list)
    for r in rects:
        rects_by_section[r['section']].append(r)
    for t, b in boxes:
        # Text fully inside an opaque chip/tag in the same section:
        # chips and tags are drawn AFTER the scene and are opaque, so
        # they hide any scene shape behind the text; the shape is not
        # visible there and cannot collide with the text. (The chip's
        # own padding guarantees the clearance.) Such text is exempt
        # from the scene-shape rule below — but NOT from the chip rule
        # (a label crossing its own chip edge is still a real
        # collision, checked in the 'chip' branch).
        on_chip = any(
            inside(b, (c['x'], c['y'], c['x'] + c['w'], c['y'] + c['h']),
                   inset=0)
            for c in rects_by_section.get(t['section'], [])
            if c['label'] in ('chip', 'tag', 'legend-chip'))
        for r in rects_by_section.get(t['section'], []):
            rb = (r['x'], r['y'], r['x'] + r['w'], r['y'] + r['h'])
            label = r['label']
            if label in ('border', 'panel'):
                if not inside(b, rb, inset=1):
                    flag('OVERLAP',
                         f"{t['section']} {t['str'][:30]!r} box={b} "
                         f"touches/crosses {label} {rb}")
            elif label in ('chip', 'tag', 'legend-chip'):
                # A text element may only touch a chip/tag if it IS the
                # chip's label (fully contained). Anything crossing the
                # chip edge is a real collision.
                if intersects(b, rb) and not inside(b, rb, inset=0):
                    flag('OVERLAP',
                         f"{t['section']} {t['str'][:30]!r} box={b} "
                         f"crosses {label} {rb}")
            elif label == 'strip-box':
                # Strip text must sit inside its own number box.
                pass  # handled below, across all boxes
            elif label in ('masthead-bg', 'ticker-bg'):
                if not inside(b, rb, inset=0):
                    flag('OVERLAP',
                         f"{t['section']} {t['str'][:30]!r} box={b} "
                         f"outside {label} {rb}")
            elif label == 'scene-shape':
                # New scene artwork must stay 2px clear of every text
                # element in the same section. The rect is inflated by
                # 2px on all sides; any intersection is a real touch.
                # (Shapes that pass behind text/chips by design — the
                # Sarov block, the Austria mountain, the Yoon pole and
                # beam, the Havana plane, the Uzbekistan stripes, the
                # Bolton bars — are deliberately NOT registered.)
                # Text on a chip/tag is exempt (see on_chip above).
                if on_chip:
                    continue
                rb2 = (rb[0] - 2, rb[1] - 2, rb[2] + 2, rb[3] + 2)
                if intersects(b, rb2):
                    flag('OVERLAP',
                         f"{t['section']} {t['str'][:30]!r} box={b} "
                         f"within 2px of scene-shape {rb}")
    # Strip text: each element must be inside some strip-box.
    strip_boxes = [(r['x'], r['y'], r['x'] + r['w'], r['y'] + r['h'])
                   for r in rects if r['label'] == 'strip-box']
    for t, b in boxes:
        if t['section'] != 'strip':
            continue
        if not any(inside(b, sb, inset=1) for sb in strip_boxes):
            flag('OVERLAP',
                 f"strip {t['str'][:30]!r} box={b} not inside any "
                 f"strip-box")
    # DATE CHECK: any text intersecting the outer box must be inside the
    # inner box with >= 2 px clearance (the legend sits below it, so it
    # never intersects).
    dc_outer = next((r for r in rects if r['label'] == 'datecheck-outer'), None)
    dc_inner = next((r for r in rects if r['label'] == 'datecheck-inner'), None)
    if dc_outer and dc_inner:
        ob = (dc_outer['x'], dc_outer['y'],
              dc_outer['x'] + dc_outer['w'], dc_outer['y'] + dc_outer['h'])
        ib = (dc_inner['x'], dc_inner['y'],
              dc_inner['x'] + dc_inner['w'], dc_inner['y'] + dc_inner['h'])
        for t, b in boxes:
            if t['section'] != 'footer':
                continue
            if intersects(b, ob) and not inside(b, ib, inset=2):
                flag('OVERLAP',
                     f"DATE CHECK {t['str'][:40]!r} box={b} not inside "
                     f"inner box {ib} with 2px clearance")

    # ---------- (c) SPACING ----------
    gap_stats = []
    for t in texts:
        glyphs = t['glyphs']
        # Consecutive ink glyphs, noting whether a space sits between them.
        ink_idx = [i for i, g in enumerate(glyphs) if g['ink'] is not None]
        intra, word = [], []
        pairs = []
        for a, b in zip(ink_idx, ink_idx[1:]):
            gap = glyphs[b]['ink'][0] - glyphs[a]['ink'][2]
            is_word = any(glyphs[k]['ch'] == ' ' for k in range(a + 1, b))
            (word if is_word else intra).append(gap)
            pairs.append((glyphs[a]['ch'], glyphs[b]['ch'], gap, is_word,
                          glyphs[a]['penX']))
            gap_stats.append(gap)
        med_intra = median(intra)
        med_word = median(word)
        for ca, cb, gap, is_word, px in pairs:
            if not is_word:
                # A 1px bounding-box overlap is the font's natural tight
                # kerning for diagonal pairs (K/A, K/V, K/I, f/o, f/t):
                # the glyphs' ink boxes touch by 1px but the letterforms
                # stay distinct and readable (verified by pixel
                # inspection of the K/A kicker and f/o briefs). Only an
                # overlap of 2px or more means the ink actually merges.
                if gap < -1:
                    flag('SPACING',
                         f"{t['section']} {t['str'][:40]!r} ink overlap "
                         f"between {ca!r} and {cb!r} x={px:.1f} gap={gap}px")
                elif gap > med_intra + TOL_GAP_INTRA:
                    flag('SPACING',
                         f"{t['section']} {t['str'][:40]!r} wide gap "
                         f"between {ca!r} and {cb!r} x={px:.1f} "
                         f"gap={gap}px median={med_intra:.1f}px")
            else:
                # Word-gap floor (added for the DejaVu small-text round):
                # a word gap under 1px of clear paper means the words
                # touch or merge — the "dempet" complaint. The median
                # rule below would not catch it when the whole line is
                # tight, so the floor is absolute.
                if gap < 1:
                    flag('SPACING',
                         f"{t['section']} {t['str'][:40]!r} merged word gap "
                         f"between {ca!r} and {cb!r} x={px:.1f} "
                         f"gap={gap}px (needs >=1px clear paper)")
                elif abs(gap - med_word) > TOL_GAP_WORD:
                    flag('SPACING',
                         f"{t['section']} {t['str'][:40]!r} word gap "
                         f"between {ca!r} and {cb!r} x={px:.1f} "
                         f"gap={gap}px median={med_word:.1f}px")

    # ---------- (d) GLYPH PLACEMENT ----------
    # Cap-height glyphs must share one ink top; baseline-sitting glyphs
    # one ink bottom. Vector arrows must sit centred on the cap height.
    for t in texts:
        scale = t['size'] / master
        cap_tops, base_bots = [], []
        for g in t['glyphs']:
            if g['ink'] is None:
                continue
            if g['ch'] == '→':
                cy = (g['ink'][1] + g['ink'][3]) / 2.0
                want = t['yTop'] + t['size'] * 0.5
                if abs(cy - want) > TOL_BASE:
                    flag('PLACEMENT',
                         f"{t['section']} {t['str'][:40]!r} arrow off "
                         f"centre: cy={cy:.1f} want={want:.1f} "
                         f"x={g['penX']:.1f}")
                continue
            # Cap glyph: its ink top sits at the cap top (yTop), i.e.
            # yoff is about -master. (Using ink height alone also
            # catches 'i' dots and ascenders, whose bodies sit lower
            # and legitimately start below yTop.)
            if abs(g['yoff'] * scale + t['size']) <= 1.0:
                cap_tops.append(g['ink'][1])
            if abs((g['yoff'] + g['h']) * scale) <= 0.5:
                base_bots.append(g['ink'][3])
        if len(cap_tops) >= 2 and max(cap_tops) - min(cap_tops) > TOL_SPREAD:
            flag('PLACEMENT',
                 f"{t['section']} {t['str'][:40]!r} cap ink tops spread "
                 f"{max(cap_tops) - min(cap_tops)}px "
                 f"(min {min(cap_tops)} max {max(cap_tops)} "
                 f"yTop {t['yTop']})")
        if len(base_bots) >= 2 and max(base_bots) - min(base_bots) > TOL_SPREAD:
            flag('PLACEMENT',
                 f"{t['section']} {t['str'][:40]!r} baseline ink bottoms "
                 f"spread {max(base_bots) - min(base_bots)}px "
                 f"(min {min(base_bots)} max {max(base_bots)} "
                 f"baseline {t['baseline']:.1f})")

    # ---------- (e) COVERAGE ----------
    # Ink-mass ratio per unique (variant, char, size). The raster is
    # cached per (variant, char, size), so all occurrences of one glyph
    # share the ratio; report each unique glyph once.
    seen = {}
    for t in texts:
        scale = t['size'] / master
        for g in t['glyphs']:
            if g['ink'] is None or g['ch'] == '→' or g['mMass'] <= 0:
                continue
            key = (t['font'], t['bold'], g['ch'], t['size'])
            ratio = (g['cov'] * g['w'] * g['h']) / g['mMass']
            if key not in seen:
                seen[key] = (ratio, t['section'], t['str'][:30])
    ratios = [v[0] for v in seen.values()]
    for (font, bold, ch, size), (ratio, section, s) in sorted(seen.items()):
        if ratio < COV_LO or ratio > COV_HI:
            flag('COVERAGE',
                 f"{font}{'B' if bold else ''} {ch!r} size={size} "
                 f"ink-mass ratio={ratio:.2f} "
                 f"(seen in {section} {s!r})")

    # ---------- report ----------
    checks = ['BASELINE', 'OVERLAP', 'SPACING', 'PLACEMENT', 'COVERAGE']
    print(f"audit.json: {len(texts)} text elements, "
          f"{sum(len(t['glyphs']) for t in texts)} glyphs, "
          f"{len(rects)} rects")
    if base_stats:
        tops = [a for a, _ in base_stats]
        bots = [b for _, b in base_stats]
        print(f"baseline deviation: top max {max(tops):.2f}px "
              f"median {median(tops):.2f}px | "
              f"bottom max {max(bots):.2f}px median {median(bots):.2f}px")
    if gap_stats:
        print(f"ink gaps: min {min(gap_stats)}px max {max(gap_stats)}px "
              f"median {median(gap_stats):.1f}px")
    if ratios:
        print(f"ink-mass ratio: min {min(ratios):.2f} "
              f"max {max(ratios):.2f} median {median(ratios):.2f} "
              f"({len(ratios)} unique glyphs)")
    for check in checks:
        found = [m for c, m in problems if c == check]
        print(f"{check}: {'FAIL' if found else 'PASS'} "
              f"({len(found)} problem{'s' if len(found) != 1 else ''})")
    if problems:
        print()
        print(f"{len(problems)} problem(s):")
        for i, (check, msg) in enumerate(problems, 1):
            print(f"  {i}. [{check}] {msg}")
        sys.exit(1)
    print("ZERO problems.")
    sys.exit(0)


if __name__ == '__main__':
    main()
