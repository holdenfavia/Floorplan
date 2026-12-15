/**
 * Safety net: the browser throws (and the game loop stops, freezing the screen) if any
 * circle, ellipse, rounded corner or radial gradient is drawn with a negative radius. A radius that dips
 * below zero is always a tiny rounding/timing slip, so clamp it to 0 instead of crashing.
 */
const C2D = CanvasRenderingContext2D.prototype;
const fix = (r: number) => (r > 0 ? r : 0); // also turns NaN into 0

const arc = C2D.arc;
C2D.arc = function (x, y, r, a0, a1, ccw) { arc.call(this, x, y, fix(r), a0, a1, ccw); };

const ellipse = C2D.ellipse;
C2D.ellipse = function (x, y, rx, ry, rot, a0, a1, ccw) { ellipse.call(this, x, y, fix(rx), fix(ry), rot, a0, a1, ccw); };

const arcTo = C2D.arcTo;
C2D.arcTo = function (x1, y1, x2, y2, r) { arcTo.call(this, x1, y1, x2, y2, fix(r)); };

const radial = C2D.createRadialGradient;
C2D.createRadialGradient = function (x0, y0, r0, x1, y1, r1) { return radial.call(this, x0, y0, fix(r0), x1, y1, fix(r1)); };

const roundRect = C2D.roundRect;
if (roundRect) {
  C2D.roundRect = function (x, y, w, h, radii) {
    const r = radii === undefined ? radii
      : Array.isArray(radii) ? radii.map((v) => (typeof v === 'number' ? fix(v) : v))
      : typeof radii === 'number' ? fix(radii) : radii;
    roundRect.call(this, x, y, w, h, r);
  };
}

export {};
