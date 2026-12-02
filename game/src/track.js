// Track geometry: a closed Catmull-Rom centreline, the queries a racer needs on it,
// and nothing else. Every distance is in world units; every angle in radians.

/** Points per spline segment when the centreline is sampled. Smaller = smoother, more points. */
const SAMPLE_STEP = 10;

/** Catmull-Rom interpolation of four control points at t in [0, 1]. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

/** Wrap an angle to (-PI, PI]. */
export function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** Distance from point (x, y) to segment (ax, ay)-(bx, by); also returns where along it. */
function pointSegment(x, y, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const px = ax + dx * t;
  const py = ay + dy * t;
  return { dist: Math.hypot(x - px, y - py), t, px, py };
}

export class Track {
  constructor(def) {
    this.def = def;
    this.width = def.width;
    this.halfWidth = def.width / 2;
    this.points = this.buildCentreline(def.points);
    this.length = 0;
    this.cum = [0];
    for (let i = 0; i < this.points.length; i += 1) {
      const a = this.points[i];
      const b = this.points[(i + 1) % this.points.length];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      this.length += d;
      this.cum.push(this.length);
    }
    // Eight sectors, evenly spaced along the lap, for lap validation and the minimap.
    this.sectors = 8;
  }

  /** Sample the spline into a dense closed polyline, then repair any kink the spline left. */
  buildCentreline(control) {
    const pts = [];
    const n = control.length;
    for (let i = 0; i < n; i += 1) {
      const p0 = control[(i - 1 + n) % n];
      const p1 = control[i];
      const p2 = control[(i + 1) % n];
      const p3 = control[(i + 2) % n];
      const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const steps = Math.max(2, Math.round(segLen / SAMPLE_STEP));
      for (let s = 0; s < steps; s += 1) pts.push(catmullRom(p0, p1, p2, p3, s / steps));
    }
    // A Catmull-Rom spline can overshoot where control points turn sharply, folding the
    // centreline back on itself in a single step. A car crossing such a kink gets a
    // nonsense nearest segment, so its lap position and the AI's steering jump. Relax
    // any point whose turn exceeds ~17 degrees toward its neighbours until the line
    // is drivable everywhere; the shape elsewhere is untouched.
    const maxTurn = 0.3;
    for (let pass = 0; pass < 60; pass += 1) {
      let worst = 0;
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[(i - 1 + pts.length) % pts.length];
        const b = pts[i];
        const c = pts[(i + 1) % pts.length];
        const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
        const turn = Math.abs(angleDiff(h2, h1));
        if (turn > worst) worst = turn;
        if (turn > maxTurn) {
          pts[i] = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        }
      }
      if (worst <= maxTurn) break;
    }
    return pts;
  }

  /** Heading of the centreline at polyline index i (toward i+1). */
  headingAt(i) {
    const a = this.points[i % this.points.length];
    const b = this.points[(i + 1) % this.points.length];
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
  }

  /** Point on the centreline at distance s along the lap (wraps). */
  pointAt(s) {
    let d = ((s % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= d) lo = mid; else hi = mid;
    }
    const a = this.points[lo % this.points.length];
    const b = this.points[(lo + 1) % this.points.length];
    const seg = this.cum[lo + 1] - this.cum[lo];
    const t = seg === 0 ? 0 : (d - this.cum[lo]) / seg;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  /**
   * Nearest centreline segment to (x, y), searching outward from a hint index so a
   * 300-point polyline costs a handful of segment tests per car per step.
   * Returns { index, dist, along, side }: along is distance around the lap, side is
   * signed lateral offset (positive = left of the direction of travel).
   */
  nearest(x, y, hint) {
    const n = this.points.length;
    let best = null;
    let bestIndex = hint % n;
    for (let r = 0; r <= 14; r += 1) {
      for (const dir of r === 0 ? [0] : [-r, r]) {
        const i = (((hint + dir) % n) + n) % n;
        const a = this.points[i];
        const b = this.points[(i + 1) % n];
        const hit = pointSegment(x, y, a[0], a[1], b[0], b[1]);
        if (best === null || hit.dist < best.dist) {
          best = hit;
          bestIndex = i;
        }
      }
      if (best !== null && r > 3 && best.dist < this.halfWidth * 0.5) break;
    }
    // If the hint was stale (a teleport, a reset), fall back to a full scan.
    // The bar is the track's edge: anything past it cannot be trusted to a window
    // search, because a twisty track always has some other segment nearby.
    if (best === null || best.dist > this.halfWidth) {
      for (let i = 0; i < n; i += 1) {
        const a = this.points[i];
        const b = this.points[(i + 1) % n];
        const hit = pointSegment(x, y, a[0], a[1], b[0], b[1]);
        if (best === null || hit.dist < best.dist) { best = hit; bestIndex = i; }
      }
    }
    const a = this.points[bestIndex];
    const b = this.points[(bestIndex + 1) % this.points.length];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const along = this.cum[bestIndex] + best.t * segLen;
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const side = (best.px - x) * Math.sin(heading) - (best.py - y) * Math.cos(heading);
    return { index: bestIndex, dist: best.dist, along, side, px: best.px, py: best.py };
  }

  /** Curvature ahead: how sharply the track turns between `along` and `along + ahead`. */
  turnAhead(along, ahead) {
    const h0 = this.headingAt(this.indexAt(along));
    const h1 = this.headingAt(this.indexAt(along + ahead));
    return angleDiff(h1, h0);
  }

  /** Polyline index holding distance `along` along the lap. */
  indexAt(along) {
    let d = ((along % this.length) + this.length) % this.length;
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi - 1) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] <= d) lo = mid; else hi = mid;
    }
    return lo % this.points.length;
  }

  /** Start/finish line: the centreline's first point and the heading there. */
  startPose() {
    return { x: this.points[0][0], y: this.points[0][1], heading: this.headingAt(0) };
  }
}
