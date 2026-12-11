/** Plain 2D helpers. Rings are [x, y] lists, y-up, not closed. */

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

export function ringArea(ring) {
  let a = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
  }
  return a / 2;
}

export function ringCentroid(ring) {
  let a = 0;
  let x = 0;
  let y = 0;
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const c = ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
    a += c;
    x += (ring[i][0] + ring[j][0]) * c;
    y += (ring[i][1] + ring[j][1]) * c;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0;
    let sy = 0;
    for (const p of ring) {
      sx += p[0];
      sy += p[1];
    }
    return [sx / n, sy / n];
  }
  return [x / (3 * a), y / (3 * a)];
}

export function orient(ring, ccw = true) {
  const a = ringArea(ring);
  if ((ccw && a < 0) || (!ccw && a > 0)) ring.reverse();
  return ring;
}

export function dedupeRing(ring, eps = 1e-4) {
  const out = [];
  for (const p of ring) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push(p);
  }
  if (out.length > 2) {
    const a = out[0];
    const b = out[out.length - 1];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= eps) out.pop();
  }
  return out;
}

function dp(ring, i0, i1, tol, keep) {
  let maxD = 0;
  let idx = -1;
  const ax = ring[i0][0];
  const ay = ring[i0][1];
  const bx = ring[i1][0];
  const by = ring[i1][1];
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  for (let i = i0 + 1; i < i1; i++) {
    const d = Math.abs(dx * (ay - ring[i][1]) - dy * (ax - ring[i][0])) / len;
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > tol && idx >= 0) {
    dp(ring, i0, idx, tol, keep);
    dp(ring, idx, i1, tol, keep);
  } else {
    keep[i0] = true;
    keep[i1] = true;
  }
}

export function simplifyRing(ring, tol) {
  const src = dedupeRing(ring);
  if (src.length < 5 || tol <= 0) return src;
  const closed = src.concat([src[0]]);
  const keep = new Array(closed.length).fill(false);
  dp(closed, 0, closed.length - 1, tol, keep);
  const out = [];
  for (let i = 0; i < closed.length - 1; i++) if (keep[i]) out.push(closed[i]);
  return out.length >= 3 ? out : src;
}

export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const hit = (yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-18) + xi;
    if (hit) inside = !inside;
  }
  return inside;
}

export function ringBounds(rings) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const list = rings[0] && typeof rings[0][0] === "number" ? [rings] : rings;
  for (const ring of list) {
    for (const p of ring) {
      if (p[0] < minX) minX = p[0];
      if (p[1] < minY) minY = p[1];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] > maxY) maxY = p[1];
    }
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function rgbHex(r, g, b) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`.toUpperCase();
}

export function hexRgb(hex) {
  const h = hex.replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

export function srgbToLab(r, g, b) {
  const lin = (c) => {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  let X = R * 0.4124 + G * 0.3576 + B * 0.1805;
  let Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  let Z = R * 0.0193 + G * 0.1192 + B * 0.9505;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  X = f(X / 0.95047);
  Y = f(Y);
  Z = f(Z / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}

export function labDist(a, b) {
  const dL = a[0] - b[0];
  const da = a[1] - b[1];
  const db = a[2] - b[2];
  return Math.hypot(dL, da, db);
}

export function luminance(r, g, b) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

export function fileToken(name) {
  const t = String(name || "")
    .trim()
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return t || "Sun_Catcher";
}
