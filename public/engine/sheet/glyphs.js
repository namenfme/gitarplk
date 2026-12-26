/**
 * Musical signs, drawn from scratch. There is no music font: every sign is a
 * pen stroke with a changing width, described by a handful of points in units
 * of one staff space, or a simple shape.
 */

/**
 * Outline of a pen stroke through points [x, y, width].
 * The curve is a Catmull-Rom spline; the pen's width follows along.
 */
function stroke(path, points) {
  const steps = 10;
  const line = [];
  const at = (i) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      line.push([0, 1, 2].map((d) => 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t * t + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t * t * t)));
    }
  }
  line.push(points[points.length - 1]);
  const left = [];
  const right = [];
  line.forEach(([x, y, w], i) => {
    const [ax, ay] = line[Math.max(0, i - 1)];
    const [bx, by] = line[Math.min(line.length - 1, i + 1)];
    const length = Math.hypot(bx - ax, by - ay) || 1;
    const nx = (-(by - ay) / length) * Math.max(0.01, w) * 0.5;
    const ny = ((bx - ax) / length) * Math.max(0.01, w) * 0.5;
    left.push([x + nx, y + ny]);
    right.unshift([x - nx, y - ny]);
  });
  const outline = left.concat(right);
  outline.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  path.closePath();
  return path;
}

const dot = (path, x, y, r) => {
  path.moveTo(x + r, y);
  path.arc(x, y, r, 0, Math.PI * 2);
  return path;
};

/** Two crossed bars of half-length a and half-width w. */
const bars = (path, a, w) => {
  path.moveTo(-a - w, -a + w);
  path.lineTo(-a + w, -a - w);
  path.lineTo(a + w, a - w);
  path.lineTo(a - w, a + w);
  path.closePath();
  path.moveTo(-a + w, a + w);
  path.lineTo(-a - w, a - w);
  path.lineTo(a - w, -a - w);
  path.lineTo(a + w, -a + w);
  path.closePath();
  return path;
};

const makers = {
  // Origin on the G line (second from below).
  treble: (p) => {
    stroke(p, [
      [0.12, 0.42, 0.1], [-0.36, 0.2, 0.16], [-0.34, -0.42, 0.17], [0.22, -0.72, 0.19], [0.84, -0.3, 0.27], [0.82, 0.5, 0.26], [0.16, 0.98, 0.17],
      [-0.72, 0.78, 0.22], [-1.2, 0.02, 0.32], [-0.98, -0.95, 0.31], [-0.3, -1.78, 0.25], [0.32, -2.5, 0.23], [0.62, -3.3, 0.2], [0.5, -4.1, 0.13], [0.22, -4.3, 0.08],
    ]);
    stroke(p, [[0.24, -4.3, 0.08], [-0.12, -3.7, 0.18], [-0.16, -2.8, 0.17], [0.06, -1.2, 0.13], [0.32, 0.5, 0.13], [0.46, 1.6, 0.14], [0.3, 2.35, 0.15], [-0.2, 2.6, 0.15], [-0.56, 2.32, 0.1]]);
    return dot(p, -0.42, 2.14, 0.27);
  },
  // Origin on the F line (second from above).
  bass: (p) => {
    dot(p, -0.72, 0.02, 0.29);
    stroke(p, [[-0.98, -0.04, 0.05], [-0.86, -0.6, 0.12], [-0.2, -0.98, 0.17], [0.52, -0.72, 0.33], [0.68, 0.12, 0.38], [0.3, 1.2, 0.27], [-0.42, 2.0, 0.13], [-1.12, 2.48, 0.04]]);
    dot(p, 1.38, -0.5, 0.18);
    return dot(p, 1.38, 0.5, 0.18);
  },
  // Origin in the middle of the staff.
  percussion: (p) => {
    p.rect(-0.62, -1, 0.42, 2);
    p.rect(0.2, -1, 0.42, 2);
    return p;
  },
  restQuarter: (p) => {
    p.moveTo(-0.3, -1.5);
    p.bezierCurveTo(-0.05, -1.22, 0.28, -0.86, 0.44, -0.62);
    p.bezierCurveTo(0.08, -0.32, 0.04, 0.02, 0.5, 0.62);
    p.bezierCurveTo(0.04, 0.42, -0.3, 0.6, 0.12, 1.36);
    p.bezierCurveTo(-0.62, 0.98, -0.66, 0.34, 0.0, 0.34);
    p.bezierCurveTo(-0.14, 0.12, -0.36, -0.12, -0.5, -0.28);
    p.bezierCurveTo(-0.1, -0.62, -0.06, -0.98, -0.3, -1.5);
    p.closePath();
    return p;
  },
  // One hook of an eighth rest; shorter rests repeat it.
  restHook: (p) => {
    dot(p, -0.36, -0.32, 0.23);
    return stroke(p, [[-0.5, -0.2, 0.08], [-0.2, -0.02, 0.13], [0.12, -0.14, 0.12], [0.4, -0.5, 0.09]]);
  },
  // Flag of a stem that ends at the origin and comes from above.
  flagDown: (p) => {
    p.moveTo(0, 0);
    p.bezierCurveTo(0.18, -0.62, 1.12, -0.92, 0.82, -2.3);
    p.bezierCurveTo(0.82, -1.5, 0.42, -1.2, 0, -1.02);
    p.closePath();
    return p;
  },
  flagUp: (p) => {
    p.moveTo(0, 0);
    p.bezierCurveTo(0.18, 0.62, 1.12, 0.92, 0.82, 2.3);
    p.bezierCurveTo(0.82, 1.5, 0.42, 1.2, 0, 1.02);
    p.closePath();
    return p;
  },
  sharp: (p) => {
    p.rect(-0.27, -1.3, 0.1, 2.72);
    p.rect(0.17, -1.42, 0.1, 2.72);
    for (const y of [-0.46, 0.44]) {
      p.moveTo(-0.5, y + 0.02);
      p.lineTo(0.5, y - 0.26);
      p.lineTo(0.5, y + 0.02);
      p.lineTo(-0.5, y + 0.3);
      p.closePath();
    }
    return p;
  },
  natural: (p) => {
    p.rect(-0.32, -1.4, 0.1, 2.1);
    p.rect(0.22, -0.7, 0.1, 2.1);
    for (const y of [-0.5, 0.5]) {
      p.moveTo(-0.32, y + 0.04);
      p.lineTo(0.32, y - 0.16);
      p.lineTo(0.32, y + 0.08);
      p.lineTo(-0.32, y + 0.28);
      p.closePath();
    }
    return p;
  },
  head: (p) => {
    p.ellipse(0, 0, 0.66, 0.44, -0.36, 0, Math.PI * 2);
    return p;
  },
  headHalf: (p) => {
    p.ellipse(0, 0, 0.66, 0.46, -0.36, 0, Math.PI * 2);
    p.ellipse(0, 0, 0.56, 0.22, -0.55, 0, Math.PI * 2, true);
    return p;
  },
  headWhole: (p) => {
    p.ellipse(0, 0, 0.82, 0.48, 0, 0, Math.PI * 2);
    p.ellipse(0, 0, 0.36, 0.42, 0.9, 0, Math.PI * 2, true);
    return p;
  },
  cross: (p) => {
    return bars(p, 0.48, 0.09);
  },
  crossHeavy: (p) => {
    return bars(p, 0.52, 0.15);
  },
  diamond: (p) => {
    p.moveTo(0, -0.56);
    p.lineTo(0.62, 0);
    p.lineTo(0, 0.56);
    p.lineTo(-0.62, 0);
    p.closePath();
    p.moveTo(0, -0.3);
    p.lineTo(-0.34, 0);
    p.lineTo(0, 0.3);
    p.lineTo(0.34, 0);
    p.closePath();
    return p;
  },
  triangle: (p) => {
    p.moveTo(0, -0.56);
    p.lineTo(0.62, 0.48);
    p.lineTo(-0.62, 0.48);
    p.closePath();
    return p;
  },
};

const cache = new Map();

export function glyph(name) {
  if (!cache.has(name)) cache.set(name, makers[name](new Path2D()));
  return cache.get(name);
}

/** Fills a sign at x, y with one staff space = `space` px. */
export function drawGlyph(ctx, name, x, y, space, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(space, space);
  ctx.fillStyle = color;
  ctx.fill(glyph(name), 'nonzero');
  ctx.restore();
}

export const GLYPHS = Object.keys(makers);
