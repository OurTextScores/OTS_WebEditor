import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  glyphRunHitTarget,
  resetGlyphRunHitSupportForTests,
} from '../components/score-editor/canvas/glyph-run-hit';

// A page as the engine draws it: the background rect, a staff line, then two glyph runs (whole notes) in paint order.
function page() {
  document.body.innerHTML = `
    <svg id="svg">
      <rect id="bg" width="100%" height="100%" fill="white"/>
      <g><polyline id="line" class="StaffLines" points="0,50 400,50"/></g>
      <g><path id="first" class="Note" pointer-events="bounding-box" d="M0,0"/></g>
      <g><path id="second" class="Note" pointer-events="bounding-box" d="M0,0"/></g>
      <g><path id="slur" class="SlurSegment" d="M0,0"/></g>
    </svg>`;
  const boxes: Record<string, [number, number, number, number]> = {
    first: [100, 40, 120, 60],
    second: [110, 40, 130, 60], // overlaps the first's right half, painted above it
  };
  for (const [id, [left, top, right, bottom]] of Object.entries(boxes)) {
    document.getElementById(id)!.getBoundingClientRect = () =>
      ({
        left,
        top,
        right,
        bottom,
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
      }) as DOMRect;
  }
  const el = (id: string) => document.getElementById(id)!;
  return { el };
}

function supportsBoundingBox(value: boolean) {
  vi.stubGlobal('CSS', {
    supports: (property: string, keyword: string) =>
      property === 'pointer-events' && keyword === 'bounding-box' ? value : false,
  });
  resetGlyphRunHitSupportForTests();
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetGlyphRunHitSupportForTests();
});

describe('glyphRunHitTarget', () => {
  it('keeps the browser target where pointer-events: bounding-box is implemented', () => {
    supportsBoundingBox(true);
    const { el } = page();
    expect(glyphRunHitTarget(el('bg'), 105, 50)).toBe(el('bg'));
  });

  describe('where it is not (Firefox)', () => {
    it("gives a click in a hollow notehead's centre to the note, not the background", () => {
      supportsBoundingBox(false);
      const { el } = page();
      expect(glyphRunHitTarget(el('bg'), 105, 50)).toBe(el('first'));
    });

    it('gives it to the note over a staff line that runs through the hollow', () => {
      supportsBoundingBox(false);
      const { el } = page();
      expect(glyphRunHitTarget(el('line'), 105, 50)).toBe(el('first'));
    });

    it('chooses the topmost run where boxes overlap', () => {
      supportsBoundingBox(false);
      const { el } = page();
      expect(glyphRunHitTarget(el('bg'), 115, 50)).toBe(el('second'));
    });

    it('does not let a run painted below the target take the click', () => {
      supportsBoundingBox(false);
      const { el } = page();
      // The browser hit the second run's ink; the first, beneath it, must not steal the click.
      expect(glyphRunHitTarget(el('second'), 115, 50)).toBe(el('second'));
    });

    it('leaves a click on an element painted above the runs (a slur over a notehead) to it', () => {
      supportsBoundingBox(false);
      const { el } = page();
      expect(glyphRunHitTarget(el('slur'), 105, 50)).toBe(el('slur'));
    });

    it('keeps a target outside every run box, and a null target', () => {
      supportsBoundingBox(false);
      const { el } = page();
      expect(glyphRunHitTarget(el('bg'), 300, 50)).toBe(el('bg'));
      expect(glyphRunHitTarget(null, 105, 50)).toBeNull();
    });

    it('keeps a target outside any SVG', () => {
      supportsBoundingBox(false);
      page();
      const div = document.createElement('div');
      document.body.appendChild(div);
      expect(glyphRunHitTarget(div, 105, 50)).toBe(div);
    });
  });
});
