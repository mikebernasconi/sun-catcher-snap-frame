/** Draw two original stained-glass test pictures. Flat color, thick black lead. */
import { PNG } from "pngjs";
import { writeFileSync, mkdirSync } from "node:fs";

function blank(w, h, color) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      png.data[i] = color[0];
      png.data[i + 1] = color[1];
      png.data[i + 2] = color[2];
      png.data[i + 3] = 255;
    }
  }
  return png;
}

function set(png, x, y, c) {
  x = x | 0;
  y = y | 0;
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const i = (y * png.width + x) * 4;
  png.data[i] = c[0];
  png.data[i + 1] = c[1];
  png.data[i + 2] = c[2];
  png.data[i + 3] = 255;
}

const PAPER = [250, 248, 244];
const LEAD = [18, 16, 16];

function rose() {
  const S = 1000;
  const png = blank(S, S, PAPER);
  const cx = 500;
  const cy = 500;
  const colors = [
    [186, 42, 52],
    [214, 112, 48],
    [214, 176, 64],
    [48, 140, 96],
    [42, 104, 176],
    [122, 64, 156],
  ];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r > 470) continue;
      const ang = Math.atan2(dy, dx);
      const n = colors.length;
      const sector = Math.floor(((ang + Math.PI) / (Math.PI * 2)) * n) % n;
      const mod = ((ang + Math.PI) % (Math.PI * 2 / n) + Math.PI * 2) % (Math.PI * 2 / n);
      const spoke = Math.min(mod, Math.PI * 2 / n - mod) < 0.085;
      let c = colors[sector];
      if (r < 150) c = r < 112 ? [232, 196, 92] : LEAD;
      else if (r > 430 || spoke) c = LEAD;
      set(png, x, y, c);
    }
  }
  return png;
}

function hills() {
  const W = 1100;
  const H = 780;
  const png = blank(W, H, PAPER);
  const sky = [150, 198, 224];
  const sun = [242, 186, 64];
  const far = [64, 156, 118];
  const near = [36, 112, 72];
  const water = [32, 96, 158];
  const inside = (x, y) => x > 60 && x < W - 60 && y > 40 && y < H - 40;
  const sunC = [300, 210];
  const sunR = 100;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!inside(x, y)) continue;
      let c = sky;
      if (Math.hypot(x - sunC[0], y - sunC[1]) < sunR) c = sun;
      // Two thick mounds. Each is a wide ellipse, not a thin wave.
      const farH = 1 - ((x - 560) ** 2) / (460 ** 2);
      if (farH > 0 && y > 400 - farH * 150) c = far;
      const nearH = 1 - ((x - 420) ** 2) / (380 ** 2);
      if (nearH > 0 && y > 500 - nearH * 130) c = near;
      if (y > 600) c = water;
      set(png, x, y, c);
    }
  }
  const colorAt = (x, y) => {
    if (!inside(x, y)) return null;
    const i = (y * W + x) * 4;
    return `${png.data[i]},${png.data[i + 1]},${png.data[i + 2]}`;
  };
  const lead = new Uint8Array(W * H);
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (!inside(x, y)) continue;
      const here = colorAt(x, y);
      const edge = here !== colorAt(x + 1, y) || here !== colorAt(x, y + 1);
      const frame = x < 92 || x > W - 92 || y < 72 || y > H - 72;
      if (edge || frame) lead[y * W + x] = 1;
    }
  }
  // Thicken the lead to about 18 px so it reads as came, without eating the panes.
  const thick = new Uint8Array(W * H);
  const rad = 9;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!lead[y * W + x]) continue;
      for (let dy = -rad; dy <= rad; dy++) {
        for (let dx = -rad; dx <= rad; dx++) {
          if (dx * dx + dy * dy > rad * rad) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          thick[yy * W + xx] = 1;
        }
      }
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) if (thick[y * W + x] && inside(x, y)) set(png, x, y, LEAD);
  }
  return png;
}

mkdirSync(new URL("../samples/", import.meta.url), { recursive: true });
for (const [name, png] of [["rose-window.png", rose()], ["sunny-hills.png", hills()]]) {
  const path = new URL("../samples/" + name, import.meta.url);
  writeFileSync(path, PNG.sync.write(png));
  console.log(name, png.width, png.height);
}
