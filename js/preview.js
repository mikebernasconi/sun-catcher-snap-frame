/** Room-side and pane-map drawing. Canvas for the page, pixels for the PDF when needed. */

import { luminance, ringBounds } from "./geom.js";

function boundsOf(design) {
  const rings = [];
  if (design.frameRings) rings.push(...design.frameRings);
  if (design.leadRings) rings.push(...design.leadRings);
  for (const p of design.panes || []) rings.push(...p.rings);
  if (!rings.length) return { minX: -1, minY: -1, maxX: 1, maxY: 1, width: 2, height: 2 };
  return ringBounds(rings);
}

function project(b, w, h, pad = 18) {
  const bw = b.maxX - b.minX || 1;
  const bh = b.maxY - b.minY || 1;
  const scale = Math.min((w - pad * 2) / bw, (h - pad * 2) / bh);
  const ox = (w - bw * scale) / 2;
  const oy = (h - bh * scale) / 2;
  return {
    scale,
    to(x, y) {
      return [ox + (x - b.minX) * scale, oy + (b.maxY - y) * scale];
    },
  };
}

function traceRing(ctx, ring, to) {
  ring.forEach((p, i) => {
    const [x, y] = to(p[0], p[1]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function hexToRgb(hex) {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

export function drawDesign(ctx, w, h, design, mode) {
  const b = boundsOf(design);
  const { to, scale } = project(b, w, h);
  ctx.clearRect(0, 0, w, h);
  const paper = mode === "map" ? "#f7f3ea" : "#efe6d4";
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, w, h);

  // Daylight behind the glass.
  if (mode === "room") {
    const cx = w / 2;
    const cy = h / 2;
    const g = ctx.createRadialGradient(cx, cy * 0.85, 20, cx, cy, Math.max(w, h) * 0.55);
    g.addColorStop(0, "rgba(255, 244, 214, 0.85)");
    g.addColorStop(1, "rgba(239, 230, 212, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  const drawRings = (rings, fill) => {
    if (!rings || !rings.length) return;
    ctx.beginPath();
    for (const ring of rings) traceRing(ctx, ring, to);
    ctx.fillStyle = fill;
    ctx.fill("evenodd");
  };

  drawRings(design.leadRings, mode === "map" ? "#2a261f" : "#1a1714");

  for (const pane of design.panes || []) {
    const hex = pane.filament?.hex || "#cccccc";
    const rgb = hexToRgb(hex);
    const finish = pane.filament?.finish || "translucent";
    ctx.beginPath();
    for (const ring of pane.rings) traceRing(ctx, ring, to);
    if (mode === "map") {
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.55)`;
      ctx.fill("evenodd");
    } else if (finish === "solid") {
      ctx.fillStyle = hex;
      ctx.fill("evenodd");
      ctx.save();
      ctx.clip("evenodd");
      ctx.strokeStyle = `rgba(0,0,0,0.28)`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      ctx.clip("evenodd");
      const [cx, cy] = to(pane.centroid[0], pane.centroid[1]);
      const rad = Math.max(18, Math.sqrt(pane.area || 100) * scale * 0.65);
      const light = mix(rgb, [255, 248, 230], 0.62);
      const edge = mix(rgb, [40, 24, 16], 0.18);
      const g = ctx.createRadialGradient(cx, cy, rad * 0.05, cx, cy, rad);
      g.addColorStop(0, `rgb(${light[0]},${light[1]},${light[2]})`);
      g.addColorStop(0.55, `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
      g.addColorStop(1, `rgb(${edge[0]},${edge[1]},${edge[2]})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  if (mode === "map") {
    ctx.font = `600 ${Math.max(11, Math.min(18, scale * 3.2))}px "Segoe UI", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const pane of design.panes || []) {
      const [x, y] = to(pane.centroid[0], pane.centroid[1]);
      const hex = pane.filament?.hex || "#888";
      const rgb = hexToRgb(hex);
      const ink = luminance(rgb[0], rgb[1], rgb[2]) > 0.62 ? "#1c1915" : "#fffaf3";
      ctx.lineWidth = 3;
      ctx.strokeStyle = ink === "#fffaf3" ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.8)";
      ctx.strokeText(String(pane.number), x, y);
      ctx.fillStyle = ink;
      ctx.fillText(String(pane.number), x, y);
    }
    for (const pin of design.pins || []) {
      const [x, y] = to(pin.x, pin.y);
      const r = pin.kind === "snap" ? 5 : 4;
      ctx.beginPath();
      if (pin.kind === "snap") {
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fillStyle = "#f4d27a";
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = "#1c1915";
        ctx.stroke();
      } else {
        ctx.rect(x - r, y - r, r * 2, r * 2);
        ctx.fillStyle = "#c47b2b";
        ctx.fill();
      }
    }
  }
}

export function renderPixels(design, mode, size = 700) {
  const b = boundsOf(design);
  const w = size;
  const h = Math.max(240, Math.round(size * ((b.height || 1) / (b.width || 1))));
  const rgba = new Uint8ClampedArray(w * h * 4);
  const paper = mode === "map" ? [247, 243, 234] : [239, 230, 212];
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = paper[0];
    rgba[i * 4 + 1] = paper[1];
    rgba[i * 4 + 2] = paper[2];
    rgba[i * 4 + 3] = 255;
  }
  const { to } = project(b, w, h, 12);
  const paint = (rings, color) => {
    for (const ring of rings || []) {
      if (ring.length < 3) continue;
      let minY = Infinity;
      let maxY = -Infinity;
      const pts = ring.map((p) => {
        const q = to(p[0], p[1]);
        minY = Math.min(minY, q[1]);
        maxY = Math.max(maxY, q[1]);
        return q;
      });
      const y0 = Math.max(0, Math.floor(minY));
      const y1 = Math.min(h - 1, Math.ceil(maxY));
      for (let y = y0; y <= y1; y++) {
        const xs = [];
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i];
          const c = pts[(i + 1) % pts.length];
          if ((a[1] <= y && c[1] > y) || (c[1] <= y && a[1] > y)) {
            const t = (y - a[1]) / (c[1] - a[1]);
            xs.push(a[0] + (c[0] - a[0]) * t);
          }
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const x0 = Math.max(0, Math.ceil(xs[k]));
          const x1 = Math.min(w - 1, Math.floor(xs[k + 1]));
          for (let x = x0; x <= x1; x++) {
            const o = (y * w + x) * 4;
            rgba[o] = color[0];
            rgba[o + 1] = color[1];
            rgba[o + 2] = color[2];
            rgba[o + 3] = 255;
          }
        }
      }
    }
  };
  paint(design.leadRings, [26, 23, 20]);
  for (const pane of design.panes || []) {
    const hex = pane.filament?.hex || "#CCCCCC";
    paint(pane.rings, hexToRgb(hex));
  }
  return { width: w, height: h, data: rgba };
}
