/** A glyph run as the engine draws it (svgfontoutlines.h): one path, hit-tested by its box. */
const GLYPH_RUN_SELECTOR = 'path[pointer-events="bounding-box"]';

let boundingBoxSupport: boolean | undefined;

function browserHitTestsBoundingBox(): boolean {
  if (boundingBoxSupport === undefined) {
    boundingBoxSupport =
      typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
        ? CSS.supports('pointer-events', 'bounding-box')
        : true;
  }
  return boundingBoxSupport;
}

/** Tests only: forget the cached feature check. */
export function resetGlyphRunHitSupportForTests(): void {
  boundingBoxSupport = undefined;
}

/**
 * The element a pointer at (clientX, clientY) hits, given the browser's `target`, as a browser that implements
 * pointer-events: bounding-box would report it. The engine draws each glyph run as one path hit-tested by its box, so a
 * click inside a whole or half note's hollow centre, or between the glyphs of "8va", hits the run. Firefox does not
 * implement the keyword and hit-tests the painted fill, so such a click reaches what lies beneath (the page's background
 * rect, a staff line). There, the topmost glyph run painted above the target whose box holds the point is the hit.
 */
export function glyphRunHitTarget<T extends Element | null>(
  target: T,
  clientX: number,
  clientY: number,
): T | SVGPathElement {
  if (!target || browserHitTestsBoundingBox()) return target;
  if (target.matches(GLYPH_RUN_SELECTOR)) return target;
  const svg = target instanceof SVGSVGElement ? target : target.closest('svg');
  if (!svg) return target;
  const runs = svg.querySelectorAll<SVGPathElement>(GLYPH_RUN_SELECTOR);
  // Later in the document is painted above: the topmost run that is above the target wins.
  for (let index = runs.length - 1; index >= 0; index -= 1) {
    const run = runs[index];
    if (!(target.compareDocumentPosition(run) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    const box = run.getBoundingClientRect();
    if (
      clientX >= box.left &&
      clientX <= box.right &&
      clientY >= box.top &&
      clientY <= box.bottom
    ) {
      return run;
    }
  }
  return target;
}
