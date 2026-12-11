/** Stained-glass picture → bold panes.
 * Dark pixels are lead. Flat colors become panes. Thin glass and hairline
 * leads are opened up to the printable minimums (never below them). */

import { clamp, dedupeRing, orient, pointInRing, rgbHex, simplifyRing, srgbToLab } from "./geom.js";

export function qualityFromDetail(detail) {
  const t = clamp(detail, 0, 1);
  return {
    leadMm: 6 - t * 2, // 6 mm bolder … 4 mm finer (4 mm is the printable floor)
    minInsc: 8 - t * 3.4, // 8 … 4.6 mm inscribed opening
    minArea: 480 - t * 430, // 480 … 50 mm²
    smooth: 0.22 + (1 - t) * 0.4,
  };
}

function edt(isZero, w, h) {
  // Exact squared-distance transform. isZero[i] true → distance 0.
  const BIG = 1e20;
  const g = new Float64Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = isZero[i] ? 0 : BIG;
  const d = new Float64Array(w * h);
  const out = new Float64Array(w * h);
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);

  const dt1 = (src, dst, offset, stride, n) => {
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    const at = (i) => src[offset + i * stride];
    for (let q = 1; q < n; q++) {
      let s = ((at(q) + q * q) - (at(v[k]) + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((at(q) + q * q) - (at(v[k]) + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const dx = q - v[k];
      dst[offset + q * stride] = dx * dx + at(v[k]);
    }
  };

  for (let x = 0; x < w; x++) dt1(g, d, x, w, h);
  for (let y = 0; y < h; y++) dt1(d, out, y * w, 1, w);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(out[i]);
  return out;
}

function sampleNearest(img, u, v) {
  if (u < 0 || v < 0 || u > 1 || v > 1) return null;
  const x = Math.max(0, Math.min(img.width - 1, Math.round(u * (img.width - 1))));
  const y = Math.max(0, Math.min(img.height - 1, Math.round(v * (img.height - 1))));
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}

function kmeans(pixels, k) {
  if (!pixels.length) return [];
  const labs = pixels.map((p) => srgbToLab(p[0], p[1], p[2]));
  const centers = [];
  centers.push(labs[(Math.random() * labs.length) | 0].slice());
  while (centers.length < k && centers.length < labs.length) {
    let sum = 0;
    const dist = labs.map((p) => {
      let m = Infinity;
      for (const c of centers) {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < m) m = d;
      }
      sum += m;
      return m;
    });
    let r = Math.random() * sum;
    let pick = 0;
    for (let i = 0; i < dist.length; i++) {
      r -= dist[i];
      if (r <= 0) {
        pick = i;
        break;
      }
    }
    centers.push(labs[pick].slice());
  }
  const assign = new Int16Array(labs.length);
  for (let iter = 0; iter < 10; iter++) {
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < labs.length; i++) {
      let best = 0;
      let bd = Infinity;
      const p = labs[i];
      for (let c = 0; c < centers.length; c++) {
        const d = (p[0] - centers[c][0]) ** 2 + (p[1] - centers[c][1]) ** 2 + (p[2] - centers[c][2]) ** 2;
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      assign[i] = best;
      acc[best][0] += pixels[i][0];
      acc[best][1] += pixels[i][1];
      acc[best][2] += pixels[i][2];
      acc[best][3]++;
    }
    for (let c = 0; c < centers.length; c++) {
      if (!acc[c][3]) continue;
      const rgb = [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]];
      centers[c] = srgbToLab(rgb[0], rgb[1], rgb[2]);
      centers[c].rgb = rgb;
    }
  }
  // Merge near-duplicate clusters.
  const used = centers.map((c) => c.rgb && true);
  const map = centers.map((_, i) => i);
  for (let i = 0; i < centers.length; i++) {
    if (!centers[i].rgb) {
      used[i] = false;
      continue;
    }
    for (let j = 0; j < i; j++) {
      if (!used[j] || !centers[j].rgb) continue;
      const d = Math.hypot(
        centers[i][0] - centers[j][0],
        centers[i][1] - centers[j][1],
        centers[i][2] - centers[j][2],
      );
      if (d < 14) {
        map[i] = map[j];
        used[i] = false;
      }
    }
  }
  const rgbs = [];
  const remap = new Array(centers.length).fill(0);
  for (let i = 0; i < centers.length; i++) {
    if (used[i] && centers[i].rgb) {
      remap[i] = rgbs.length;
      rgbs.push(centers[i].rgb.map((v) => Math.round(v)));
    }
  }
  for (let i = 0; i < centers.length; i++) {
    if (!used[i]) remap[i] = remap[map[i]] || 0;
  }
  return { rgbs, assignOf: (pixelLab) => {
    let best = 0;
    let bd = Infinity;
    for (let c = 0; c < rgbs.length; c++) {
      const lab = srgbToLab(rgbs[c][0], rgbs[c][1], rgbs[c][2]);
      const d = (pixelLab[0] - lab[0]) ** 2 + (pixelLab[1] - lab[1]) ** 2 + (pixelLab[2] - lab[2]) ** 2;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best;
  } };
}

function modeFilter(labels, w, h) {
  const out = new Int16Array(labels.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const counts = new Map();
      let best = labels[y * w + x];
      let bn = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const v = labels[yy * w + xx];
          if (v <= 0) continue;
          const n = (counts.get(v) || 0) + 1;
          counts.set(v, n);
          if (n > bn) {
            bn = n;
            best = v;
          }
        }
      }
      out[y * w + x] = best;
    }
  }
  return out;
}

/** Marching squares. Returns rings in pixel-edge coordinates, y down. */
function marchingSquares(isOn, w, h) {
  const segs = [];
  const bit = (x, y) => (x >= 0 && y >= 0 && x < w && y < h && isOn(x, y) ? 1 : 0);
  const add = (a, b) => segs.push([a, b]);
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      const tl = bit(x, y);
      const tr = bit(x + 1, y);
      const br = bit(x + 1, y + 1);
      const bl = bit(x, y + 1);
      const c = tl | (tr << 1) | (br << 2) | (bl << 3);
      if (c === 0 || c === 15) continue;
      const T = [x + 0.5, y];
      const R = [x + 1, y + 0.5];
      const B = [x + 0.5, y + 1];
      const L = [x, y + 0.5];
      switch (c) {
        case 1: add(L, T); break;
        case 2: add(T, R); break;
        case 3: add(L, R); break;
        case 4: add(R, B); break;
        case 5: add(L, T); add(R, B); break;
        case 6: add(T, B); break;
        case 7: add(L, B); break;
        case 8: add(B, L); break;
        case 9: add(B, T); break;
        case 10: add(T, R); add(B, L); break;
        case 11: add(B, R); break;
        case 12: add(R, L); break;
        case 13: add(R, T); break;
        case 14: add(T, L); break;
        default: break;
      }
    }
  }
  const key = (p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
  const from = new Map();
  for (const s of segs) {
    const k = key(s[0]);
    if (!from.has(k)) from.set(k, []);
    from.get(k).push(s[1]);
  }
  const rings = [];
  const unused = segs.length;
  let guard = 0;
  const taken = new Uint8Array(segs.length);
  // Rebuild adjacency by index for reliable consumption.
  const starts = new Map();
  segs.forEach((s, i) => {
    const k = key(s[0]);
    if (!starts.has(k)) starts.set(k, []);
    starts.get(k).push(i);
  });
  for (let i = 0; i < segs.length; i++) {
    if (taken[i]) continue;
    const loop = [segs[i][0]];
    let cur = segs[i][1];
    taken[i] = 1;
    let steps = 0;
    while (steps++ < segs.length + 2) {
      loop.push(cur);
      if (Math.hypot(cur[0] - loop[0][0], cur[1] - loop[0][1]) < 0.01 && loop.length > 3) break;
      const list = starts.get(key(cur));
      if (!list) break;
      let nxt = -1;
      for (const id of list) {
        if (!taken[id]) {
          nxt = id;
          break;
        }
      }
      if (nxt < 0) break;
      taken[nxt] = 1;
      cur = segs[nxt][1];
    }
    if (loop.length >= 4) rings.push(loop.slice(0, -1));
  }
  void unused;
  void from;
  void guard;
  return rings;
}

function floodComponents(labels, w, h, colorId) {
  const seen = new Uint8Array(labels.length);
  const comps = [];
  const stack = [];
  for (let i = 0; i < labels.length; i++) {
    if (seen[i] || labels[i] !== colorId) continue;
    const cells = [];
    stack.push(i);
    seen[i] = 1;
    while (stack.length) {
      const p = stack.pop();
      cells.push(p);
      const x = p % w;
      const y = (p / w) | 0;
      const nb = [x > 0 ? p - 1 : -1, x + 1 < w ? p + 1 : -1, y > 0 ? p - w : -1, y + 1 < h ? p + w : -1];
      for (const n of nb) {
        if (n >= 0 && !seen[n] && labels[n] === colorId) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    comps.push(cells);
  }
  return comps;
}

function artOutline(img, blackMax) {
  const w = img.width;
  const h = img.height;
  const bg = new Uint8Array(w * h);
  const stack = [];
  const light = (i) => {
    const r = img.data[i * 4];
    const g = img.data[i * 4 + 1];
    const b = img.data[i * 4 + 2];
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    return mx > 214 && mx - mn < 28 && mx >= blackMax;
  };
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (bg[i] || !light(i)) return;
    bg[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < w; x++) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    push(0, y);
    push(w - 1, y);
  }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w;
    const y = (i / w) | 0;
    push(x - 1, y);
    push(x + 1, y);
    push(x, y - 1);
    push(x, y + 1);
  }
  const rings = marchingSquares((x, y) => !bg[y * w + x], w, h);
  if (!rings.length) return null;
  rings.sort((a, b) => Math.abs(polygonAreaPx(b)) - Math.abs(polygonAreaPx(a)));
  return rings[0];
}

function polygonAreaPx(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    a += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
  }
  return a / 2;
}

function insideArt(x, y, ring) {
  // ring is y-down pixel edges; test with even-odd in the same space
  return pointInRing(x, y, ring);
}

/**
 * @param {{width:number,height:number,data:Uint8ClampedArray|Uint8Array}} image
 * @param {object} settings widthMm, heightMm, shape, border, colors, detail, blackMax
 */
export function traceImage(image, settings) {
  const q = qualityFromDetail(settings.detail ?? 0.6);
  const blackMax = settings.blackMax ?? 100;
  const nColors = clamp(settings.colors | 0 || 5, 2, 8);
  const border = settings.border;
  const shape = settings.shape;
  let widthMm = settings.widthMm;
  let heightMm = settings.heightMm;
  let outlineMm = null;

  if (shape === "art") {
    const edge = artOutline(image, blackMax);
    if (!edge || edge.length < 8) {
      return { panes: [], groups: [], notes: ["Could not find the edge of the artwork. Try Circle or Rectangle."], q, widthMm, heightMm, outline: null };
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of edge) {
      minX = Math.min(minX, p[0]);
      maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]);
      maxY = Math.max(maxY, p[1]);
    }
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const innerW = Math.max(20, widthMm - 2 * border);
    const scale = innerW / bw;
    heightMm = bh * scale + 2 * border;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    outlineMm = edge.map((p) => [(p[0] - cx) * scale, -((p[1] - cy) * scale)]);
    outlineMm = orient(simplifyRing(dedupeRing(outlineMm, 0.15), 0.35));
  } else if (shape === "circle") {
    heightMm = widthMm;
  }

  const margin = 3;
  const span = Math.max(widthMm, heightMm);
  let pxPerMm = 2.3 + clamp(settings.detail ?? 0.6, 0, 1) * 1.5;
  if (span * pxPerMm > 680) pxPerMm = 680 / span;
  const gw = Math.max(32, Math.ceil((widthMm + margin * 2) * pxPerMm));
  const gh = Math.max(32, Math.ceil((heightMm + margin * 2) * pxPerMm));
  const minX = -widthMm / 2 - margin;
  const maxY = heightMm / 2 + margin;

  const mmOf = (ex, ey) => [minX + ex / pxPerMm, maxY - ey / pxPerMm];
  const insideInterior = (x, y) => {
    if (shape === "circle") {
      const r = widthMm / 2 - border;
      return x * x + y * y <= r * r;
    }
    if (shape === "oval") {
      const rx = widthMm / 2 - border;
      const ry = heightMm / 2 - border;
      return (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1;
    }
    if (shape === "rect") {
      return Math.abs(x) <= widthMm / 2 - border && Math.abs(y) <= heightMm / 2 - border;
    }
    return outlineMm ? pointInRing(x, y, outlineMm) : false;
  };

  // Fit the source inside the interior box.
  const innerW = shape === "circle" ? (widthMm - 2 * border) * 0.92 : shape === "oval" ? widthMm - 2 * border : shape === "rect" ? widthMm - 2 * border : widthMm - 2 * border;
  const innerH = shape === "circle" ? innerW : heightMm - 2 * border;
  const aspect = image.width / image.height;
  let dw = innerW;
  let dh = innerW / aspect;
  if (dh > innerH) {
    dh = innerH;
    dw = innerH * aspect;
  }

  // Paper around the artwork (light pixels connected to the image corners) is not glass.
  // An enclosed light region still becomes a pane.
  const paper = new Uint8Array(image.width * image.height);
  {
    const iw = image.width;
    const ih = image.height;
    const isPaper = (i) => {
      const r = image.data[i * 4];
      const g = image.data[i * 4 + 1];
      const b = image.data[i * 4 + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      return mx > 206 && mx - mn < 32 && mx >= blackMax;
    };
    const stack = [];
    const push = (x, y) => {
      if (x < 0 || y < 0 || x >= iw || y >= ih) return;
      const i = y * iw + x;
      if (paper[i] || !isPaper(i)) return;
      paper[i] = 1;
      stack.push(i);
    };
    for (let x = 0; x < iw; x++) {
      push(x, 0);
      push(x, ih - 1);
    }
    for (let y = 0; y < ih; y++) {
      push(0, y);
      push(iw - 1, y);
    }
    while (stack.length) {
      const i = stack.pop();
      const x = i % iw;
      const y = (i / iw) | 0;
      push(x - 1, y);
      push(x + 1, y);
      push(x, y - 1);
      push(x, y + 1);
    }
  }

  const labels = new Int16Array(gw * gh); // 0 outside, 1 lead, 2+ color
  const samples = [];
  const sampleAt = new Int32Array(gw * gh);
  sampleAt.fill(-1);

  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const [mx, my] = mmOf(x + 0.5, y + 0.5);
      const i = y * gw + x;
      if (!insideInterior(mx, my)) continue;
      const u = (mx - -dw / 2) / dw;
      const v = (dh / 2 - my) / dh;
      const rgb = sampleNearest(image, u, v);
      if (!rgb) {
        labels[i] = 1;
        continue;
      }
      const sx = Math.max(0, Math.min(image.width - 1, Math.round(u * (image.width - 1))));
      const sy = Math.max(0, Math.min(image.height - 1, Math.round(v * (image.height - 1))));
      if (paper[sy * image.width + sx]) {
        labels[i] = 1;
        continue;
      }
      if (Math.max(rgb[0], rgb[1], rgb[2]) < blackMax) {
        labels[i] = 1;
        continue;
      }
      sampleAt[i] = samples.length;
      samples.push(rgb);
      labels[i] = 2; // temporary
    }
  }

  const notes = [];
  if (samples.length < 50) {
    return { panes: [], groups: [], notes: ["The picture doesn't cover the window. Use a larger design, or Follow the art."], q, widthMm, heightMm, outline: outlineMm };
  }

  // Subsample for k-means.
  const step = Math.max(1, Math.floor(samples.length / 6000));
  const subset = [];
  for (let i = 0; i < samples.length; i += step) subset.push(samples[i]);
  const km = kmeans(subset, nColors);
  const colorOfSample = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    colorOfSample[i] = km.assignOf(srgbToLab(samples[i][0], samples[i][1], samples[i][2]));
  }
  for (let i = 0; i < labels.length; i++) {
    if (sampleAt[i] >= 0) labels[i] = 2 + colorOfSample[sampleAt[i]];
  }

  if (typeof process !== "undefined" && process.env.SG_DEBUG) {
    const before = {};
    for (const v of labels) before[v] = (before[v] || 0) + 1;
    console.log("before filter", before, "rgbs", km.rgbs);
  }
  let smoothed = modeFilter(labels, gw, gh);
  // Keep outside as outside.
  for (let i = 0; i < labels.length; i++) if (labels[i] === 0) smoothed[i] = 0;

  const nCol = km.rgbs.length;
  const leadMm = q.leadMm;
  const minInsc = q.minInsc;
  const leadPx = (leadMm / 2) * pxPerMm;

  // Carve a lead of leadMm wherever two colors meet (or a color meets existing lead).
  const other = new Uint8Array(smoothed.length);
  for (let c = 0; c < nCol; c++) {
    const id = c + 2;
    const feat = new Uint8Array(smoothed.length);
    for (let i = 0; i < smoothed.length; i++) feat[i] = smoothed[i] > 1 && smoothed[i] !== id ? 1 : smoothed[i] === 1 ? 1 : 0;
    // Distance to a different color or to original lead. Outside is not a "different color"
    // so the border width stays the frame border.
    const dist = edt(feat, gw, gh);
    for (let i = 0; i < smoothed.length; i++) {
      if (smoothed[i] === id && dist[i] < leadPx) other[i] = 1;
    }
  }
  for (let i = 0; i < smoothed.length; i++) if (other[i]) smoothed[i] = 1;

  // Drop glass thinner than the minimum inscribed width.
  const minPx = (minInsc / 2) * pxPerMm;
  for (let c = 0; c < nCol; c++) {
    const id = c + 2;
    const solid = new Uint8Array(smoothed.length);
    for (let i = 0; i < smoothed.length; i++) solid[i] = smoothed[i] === id ? 1 : 0;
    const bg = new Uint8Array(smoothed.length);
    for (let i = 0; i < smoothed.length; i++) bg[i] = solid[i] ? 0 : 1;
    const dist = edt(bg, gw, gh);
    const eroded = new Uint8Array(smoothed.length);
    for (let i = 0; i < smoothed.length; i++) eroded[i] = solid[i] && dist[i] >= minPx ? 1 : 0;
    const distE = edt(eroded, gw, gh);
    for (let i = 0; i < smoothed.length; i++) {
      if (smoothed[i] === id) {
        // opening: dilate(erode) clipped to the carved color
        if (!(eroded[i] || (solid[i] && distE[i] <= minPx))) smoothed[i] = 1;
      }
    }
  }

  if (typeof process !== "undefined" && process.env.SG_DEBUG) {
    const counts = {};
    for (const v of smoothed) counts[v] = (counts[v] || 0) + 1;
    console.log("labels", counts, "pxPerMm", pxPerMm.toFixed(2), "grid", gw, gh);
  }
  const minCells = Math.max(8, q.minArea * pxPerMm * pxPerMm);
  const groups = [];
  const panes = [];
  for (let c = 0; c < nCol; c++) {
    const id = c + 2;
    const comps = floodComponents(smoothed, gw, gh, id);
    const rgb = km.rgbs[c];
    let kept = 0;
    for (const cells of comps) {
      if (cells.length < minCells) {
        for (const p of cells) smoothed[p] = 1;
        continue;
      }
      const set = new Uint8Array(smoothed.length);
      for (const p of cells) set[p] = 1;
      const ringsPx = marchingSquares((x, y) => set[y * gw + x] === 1, gw, gh);
      if (!ringsPx.length) continue;
      const rings = ringsPx
        .map((r) => simplifyRing(dedupeRing(r.map((p) => mmOf(p[0], p[1])), 0.05), 0.18))
        .filter((r) => r.length >= 4 && Math.abs(polygonAreaMm(r)) > 8);
      if (!rings.length) continue;
      rings.sort((a, b) => Math.abs(polygonAreaMm(b)) - Math.abs(polygonAreaMm(a)));
      const outer = orient(rings[0], true);
      const holes = [];
      for (const h of rings.slice(1)) {
        const pt = h[0];
        if (pointInRing(pt[0], pt[1], outer)) holes.push(orient(h, false));
      }
      // inscribed from this component: max distance inside * 2
      const bg = new Uint8Array(smoothed.length);
      for (let i = 0; i < set.length; i++) bg[i] = set[i] ? 0 : 1;
      const dist = edt(bg, gw, gh);
      let maxD = 0;
      for (let i = 0; i < set.length; i++) if (set[i] && dist[i] > maxD) maxD = dist[i];
      const area = Math.abs(polygonAreaMm(outer)) - holes.reduce((s, h) => s + Math.abs(polygonAreaMm(h)), 0);
      panes.push({
        rings: [outer, ...holes],
        colorIndex: c,
        rgb,
        area,
        inscribed: (2 * maxD) / pxPerMm,
      });
      kept++;
    }
    if (kept) {
      groups.push({
        colorIndex: c,
        rgb,
        hex: rgbHex(rgb[0], rgb[1], rgb[2]),
        panes: kept,
      });
    }
  }

  if (!panes.length) {
    notes.push("Nothing was wide enough to print as glass. Try Finer detail, a bigger size, or a bolder picture.");
  } else {
    notes.push(`${panes.length} panes in ${groups.length} colors. Leads are at least ${leadMm.toFixed(1)} mm. Glass openings are at least ${minInsc.toFixed(1)} mm across.`);
  }

  return {
    panes,
    groups,
    notes,
    q,
    widthMm,
    heightMm,
    outline: outlineMm,
    pxPerMm,
  };
}

function polygonAreaMm(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    a += ring[i][0] * ring[j][1] - ring[j][0] * ring[i][1];
  }
  return a / 2;
}
