/** fit2 snap geometry, ported from sg_gen v0.7 (Evans / Lilac / Sailboat dimensions).
 * Do not tune these clearances — they are the printed, proven fit. */

import { dedupeRing, fileToken, orient, ringArea, ringBounds, ringCentroid, simplifyRing } from "./geom.js";

export const FIT2 = Object.freeze({
  paneClearance: 0.3, // body sits this far inside the opening, each side
  rebate: 1.3, // groove depth into the lead
  lipClearance: 0.18, // lip stops this far short of the rebate wall
  frontGroove: 0.8, // mm, cut into the front from the mating face
  backGroove: 0.5,
  chamferW: 0.3,
  chamferH: 0.4,
  chamferStep: 0.05,
  lipCatchMin: 1.05, // built catch is rebate - lipClearance = 1.12
  paneT: 2.95,
  leadHalfT: 2.6,
  assembledT: 5.2,
  flangeH: 1.0,
  flangeZ0: 1.95,
  flangeOverlap: 0.15,
  pinD: 3.0,
  pinLen: 1.9,
  pinChamfer: 0.35,
  socketFloor: 0.6,
  alignSocketD: 3.1,
  snapConstrictD: 2.85,
  snapConstrictH: 0.5,
  minPinWall: 1.2,
  minPinSpacing: 20,
  loopOuterR: 11.5,
  loopHoleR: 5.5,
  loopLift: 5.5,
});

const QROUND = { segments: 16, minEdgeLength: 0.22 };

function drop(...objs) {
  for (const o of objs) {
    if (o && typeof o.delete === "function") {
      try {
        o.delete();
      } catch {
        /* already freed */
      }
    }
  }
}

function ringsOf(cs) {
  return cs
    .toPolygons()
    .map((r) => simplifyRing(dedupeRing(r, 0.02), 0.08))
    .filter((r) => r.length >= 3 && Math.abs(ringArea(r)) > 0.4);
}

export function makeFrame(wasm, spec) {
  const { CrossSection } = wasm;
  const border = spec.border;
  let S0;
  let interior;
  if (spec.type === "art" && spec.outline && spec.outline.length >= 4) {
    interior = CrossSection.nonZero([spec.outline]);
    S0 = interior.offset(border, "Round", 2, { segments: 24, minEdgeLength: 0.28 });
  } else if (spec.type === "oval") {
    S0 = CrossSection.circle(1, 120).scale([spec.width / 2, spec.height / 2]);
    interior = S0.offset(-border, "Round", 2, { segments: 32, minEdgeLength: 0.28 });
  } else if (spec.type === "rect") {
    S0 = CrossSection.square([spec.width, spec.height], true);
    interior = S0.offset(-border, "Round", 2, { segments: 24, minEdgeLength: 0.28 });
  } else {
    S0 = CrossSection.circle(spec.width / 2, 128);
    interior = S0.offset(-border, "Round", 2, { segments: 32, minEdgeLength: 0.28 });
  }
  const top = S0.bounds().max[1];
  let frame = S0;
  let hole = null;
  let loop = null;
  const loopC = [0, top - FIT2.loopLift];
  if (spec.loop) {
    loop = CrossSection.circle(FIT2.loopOuterR, 64).translate(loopC);
    hole = CrossSection.circle(FIT2.loopHoleR, 48).translate(loopC);
    const uni = S0.add(loop);
    frame = uni.subtract(hole);
    drop(uni);
  }
  return { S0, interior, frame, hole, loop, loopC };
}

function csFromRings(wasm, rings) {
  const clean = rings
    .map((r, i) => orient(r.slice(), i === 0))
    .filter((r) => r.length >= 3);
  if (!clean.length) return null;
  return wasm.CrossSection.nonZero(clean);
}

/** Smooth traced openings, keep them inside the glass, and hold the lead gap. */
export function finalizeOpenings(wasm, rawPanes, spec) {
  const frame = makeFrame(wasm, spec);
  const leadMm = spec.leadMm;
  const minInsc = spec.minInsc;
  const minArea = spec.minArea;
  const smooth = spec.smooth ?? 0.35;
  const kept = [];
  for (const pane of rawPanes) {
    let cs = csFromRings(wasm, pane.rings);
    if (!cs) continue;
    if (smooth > 0.05) {
      const grown = cs.offset(smooth, "Round", 2, QROUND);
      drop(cs);
      cs = grown.offset(-smooth, "Round", 2, QROUND).simplify(0.1);
      drop(grown);
    }
    const clipped = cs.intersect(frame.interior);
    drop(cs);
    const parts = clipped.decompose();
    drop(clipped);
    for (const p of parts) {
      if (p.isEmpty() || p.area() < minArea) {
        drop(p);
        continue;
      }
      const core = p.offset(-minInsc / 2, "Round", 2, 8);
      const ok = !core.isEmpty() && core.area() > 0.8;
      drop(core);
      if (!ok) {
        drop(p);
        continue;
      }
      kept.push({ cs: p, colorIndex: pane.colorIndex, rgb: pane.rgb });
    }
  }

  // Pull openings apart so the lead between them is at least leadMm.
  const half = leadMm / 2;
  const cores = kept.map((p) => p.cs.offset(-half, "Round", 2, QROUND));
  for (let i = 0; i < cores.length; i++) {
    for (let j = i + 1; j < cores.length; j++) {
      if (cores[i].isEmpty() || cores[j].isEmpty()) continue;
      const inter = cores[i].intersect(cores[j]);
      if (!inter.isEmpty() && inter.area() > 0.2) {
        const a = cores[i].subtract(inter);
        const b = cores[j].subtract(inter);
        drop(cores[i], cores[j]);
        cores[i] = a;
        cores[j] = b;
      }
      drop(inter);
    }
  }
  const openings = [];
  for (let i = 0; i < kept.length; i++) {
    if (cores[i].isEmpty() || cores[i].area() < 1) {
      drop(cores[i], kept[i].cs);
      continue;
    }
    let exp = cores[i].offset(half, "Round", 2, QROUND).intersect(frame.interior).simplify(0.08);
    drop(cores[i]);
    if (exp.isEmpty() || exp.area() < minArea) {
      drop(exp, kept[i].cs);
      continue;
    }
    const parts = exp.decompose();
    drop(exp);
    for (const part of parts) {
      if (part.isEmpty() || part.area() < minArea) {
        drop(part);
        continue;
      }
      const rings = ringsOf(part);
      drop(part);
      if (!rings.length) continue;
      rings.sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
      const outer = orient(rings[0], true);
      const holes = rings
        .slice(1)
        .filter((h) => Math.abs(ringArea(h)) > 4)
        .map((h) => orient(h, false));
      openings.push({
        rings: [outer, ...holes],
        colorIndex: kept[i].colorIndex,
        rgb: kept[i].rgb,
        area: Math.abs(ringArea(outer)),
        centroid: ringCentroid(outer),
      });
    }
    drop(kept[i].cs);
  }
  drop(frame.S0, frame.interior, frame.frame, frame.hole, frame.loop);
  openings.sort((a, b) => b.centroid[1] - a.centroid[1] || a.centroid[0] - b.centroid[0]);
  const used = new Set();
  const b = ringBounds(openings.flatMap((p) => p.rings));
  openings.forEach((p, i) => {
    p.number = i + 1;
    p.name = paneName(p.centroid, b, used);
  });
  return openings;
}

function paneName(c, b, used) {
  if (!isFinite(b.minX)) return unique("Pane", used);
  const nx = (c[0] - b.minX) / (b.width || 1);
  const ny = (c[1] - b.minY) / (b.height || 1);
  const col = nx < 0.34 ? "Left" : nx > 0.66 ? "Right" : "Center";
  const row = ny > 0.66 ? "Top" : ny < 0.34 ? "Bottom" : "Middle";
  const base = row === "Middle" && col === "Center" ? "Center" : `${row}_${col}`;
  return unique(base, used);
}

function unique(base, used) {
  let n = base;
  let k = 2;
  while (used.has(n)) n = `${base}_${k++}`;
  used.add(n);
  return n;
}

function containsPoint(cs, x, y) {
  if (!cs || cs.isEmpty()) return false;
  return cs.windingNumber([[x, y]])[0] > 0;
}

export function placePins(wasm, frameParts, lead, openingsUnion) {
  const { CrossSection } = wasm;
  const keep = FIT2.pinD / 2 + FIT2.minPinWall;
  const pockets = openingsUnion.offset(FIT2.rebate, "Miter", 4, { segments: 12, minEdgeLength: 0.3 });
  let valid = lead.subtract(pockets);
  const inset = valid.offset(-(keep + 0.05), "Round", 2, { segments: 12, minEdgeLength: 0.25 });
  drop(valid);
  valid = inset;
  if (frameParts.hole) {
    const avoid = frameParts.hole.offset(keep + 0.4, "Round", 2, 16);
    const cut = valid.subtract(avoid);
    drop(valid, avoid);
    valid = cut;
  }
  const picked = [];
  const spacing = FIT2.minPinSpacing;
  if (typeof process !== "undefined" && process.env.SG_DEBUG) {
    console.log("pin debug", {
      lead: lead.area(),
      valid: valid.isEmpty() ? 0 : valid.area(),
      pockets: pockets.area(),
    });
  }
  const ok = (x, y) => containsPoint(valid, x, y);
  const take = (c, gap = spacing) => {
    if (!ok(c.x, c.y)) return false;
    if (picked.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < gap)) return false;
    picked.push(c);
    return true;
  };

  // Centerline of the outer came, where a 3 mm pin still has 1.2 mm of wall.
  const border = frameParts.border;
  const solid = Math.max(0.4, border - FIT2.rebate);
  const insetFromOuter = keep + Math.max(0.3, (solid - 2 * keep) / 2);
  const ringCs = frameParts.S0.offset(-insetFromOuter, "Round", 2, { segments: 24, minEdgeLength: 0.3 });
  const polys = ringsOf(ringCs);
  drop(ringCs);
  polys.sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
  const ring = polys[0];
  if (typeof process !== "undefined" && process.env.SG_DEBUG) {
    console.log("ring", ring && ring.length, "polys", polys.length);
  }
  if (ring && ring.length >= 4) {
    const cum = [0];
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      cum.push(cum[cum.length - 1] + Math.hypot(ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]));
    }
    const Lr = cum[cum.length - 1];
    const at = (s) => {
      let t = ((s % Lr) + Lr) % Lr;
      let i = 0;
      while (i < ring.length - 1 && cum[i + 1] < t) i++;
      const span = cum[i + 1] - cum[i] || 1;
      const u = (t - cum[i]) / span;
      const j = (i + 1) % ring.length;
      return [ring[i][0] + (ring[j][0] - ring[i][0]) * u, ring[i][1] + (ring[j][1] - ring[i][1]) * u];
    };
    const project = (x, y) => {
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i < 240; i++) {
        const p = at((i / 240) * Lr);
        const d = Math.hypot(p[0] - x, p[1] - y);
        if (d < bd) {
          bd = d;
          best = (i / 240) * Lr;
        }
      }
      return best;
    };
    const nearest = (s0, tol = 10) => {
      for (let k = 0; k <= tol / 0.4; k++) {
        const signs = k ? [1, -1] : [1];
        for (const sgn of signs) {
          const p = at(s0 + sgn * k * 0.4);
          if (ok(p[0], p[1])) return p;
        }
      }
      return null;
    };
    const sLoop = project(frameParts.loopC[0], frameParts.loopC[1]);
    if (frameParts.loop) {
      for (const [tag, ds] of [["neck_L", -13], ["neck_R", 13]]) {
        const p = nearest(sLoop + ds, 8);
        if (p) take({ x: p[0], y: p[1], kind: "snap", where: "loop", key: tag });
      }
    }
    const nSnap = Math.max(8, Math.round(Lr / 64));
    for (let i = 1; i < nSnap; i++) {
      const p = nearest(sLoop + (i * Lr) / nSnap, 10);
      if (p) take({ x: p[0], y: p[1], kind: "snap", where: "border", key: `ring_${String(i).padStart(2, "0")}` });
    }
    for (let i = 0; i < nSnap; i += 2) {
      const p = nearest(sLoop + ((i + 0.5) * Lr) / nSnap, 8);
      if (p) take({ x: p[0], y: p[1], kind: "align", where: "border", key: `align_${String(i).padStart(2, "0")}` }, spacing);
    }
    // Interior pins only where the came is wide enough (valid already enforces the wall).
    const bb = valid.isEmpty() ? null : valid.bounds();
    if (bb) {
      const cands = [];
      for (let y = bb.min[1]; y <= bb.max[1]; y += 2.5) {
        for (let x = bb.min[0]; x <= bb.max[0]; x += 2.5) {
          if (!ok(x, y)) continue;
          // Skip the outer came; those pins are already placed.
          const onRing = ring.some((p) => Math.hypot(p[0] - x, p[1] - y) < border * 0.55);
          if (onRing) continue;
          cands.push([x, y]);
        }
      }
      let nIn = 0;
      while (cands.length && nIn < 10) {
        let best = null;
        for (const c of cands) {
          const d = Math.min(...picked.map((k) => Math.hypot(k.x - c[0], k.y - c[1])), 1e9);
          if (!best || d > best[0]) best = [d, c];
        }
        if (!best || best[0] < spacing) break;
        picked.push({
          x: best[1][0],
          y: best[1][1],
          kind: nIn % 2 === 0 ? "snap" : "align",
          where: "body",
          key: `body_${nIn}`,
        });
        nIn++;
        const cx = best[1][0];
        const cy = best[1][1];
        for (let i = cands.length - 1; i >= 0; i--) {
          if (Math.hypot(cands[i][0] - cx, cands[i][1] - cy) < spacing) cands.splice(i, 1);
        }
      }
    }
  }
  drop(pockets, valid);
  return picked;
}

function cyl(Manifold, h, r0, r1, z, segs = 32) {
  const m = Manifold.cylinder(Math.max(0.02, h), Math.max(0.02, r0), Math.max(0.02, r1), segs, false);
  return m.translate(0, 0, z);
}

function pinSolid(Manifold, x, y) {
  const shaftH = FIT2.pinLen - FIT2.pinChamfer;
  const shaft = cyl(Manifold, shaftH, FIT2.pinD / 2, FIT2.pinD / 2, FIT2.leadHalfT - shaftH);
  const cone = cyl(Manifold, FIT2.pinChamfer, 0.04, FIT2.pinD / 2, FIT2.leadHalfT - FIT2.pinLen);
  const pin = Manifold.union(shaft, cone).translate(x, y, 0);
  drop(shaft, cone);
  return pin;
}

function socketSolid(Manifold, kind, x, y) {
  const H = FIT2.leadHalfT;
  const mouthH = 0.3;
  const parts = [];
  if (kind === "align") {
    parts.push(cyl(Manifold, FIT2.leadHalfT - FIT2.socketFloor + 0.04, FIT2.alignSocketD / 2, FIT2.alignSocketD / 2, FIT2.socketFloor));
    parts.push(cyl(Manifold, 0.3, (FIT2.alignSocketD + 0.25) / 2, (FIT2.alignSocketD + 0.25) / 2, H - 0.25));
  } else {
    const constrH = FIT2.snapConstrictH;
    const depth = H - FIT2.socketFloor;
    const reliefZ1 = FIT2.socketFloor + (depth - mouthH - constrH);
    const h = reliefZ1 - FIT2.socketFloor + 0.06;
    const boreBottom = FIT2.socketFloor + h / 2 - 0.02 - h / 2;
    parts.push(cyl(Manifold, h, FIT2.alignSocketD / 2, FIT2.alignSocketD / 2, boreBottom));
    const ch = constrH + 0.04;
    const cBottom = reliefZ1 + constrH / 2 - ch / 2;
    parts.push(cyl(Manifold, ch, FIT2.snapConstrictD / 2, FIT2.snapConstrictD / 2, cBottom));
    const mh = mouthH + 0.08;
    const mBottom = H - mouthH / 2 - mh / 2;
    parts.push(cyl(Manifold, mh, (FIT2.pinD + 0.35) / 2, (FIT2.pinD + 0.35) / 2, mBottom));
  }
  let tool = parts[0];
  if (parts.length > 1) {
    const u = Manifold.union(parts);
    if (u !== parts[0]) drop(...parts);
    tool = u;
  }
  const moved = tool.translate(x, y, 0);
  if (moved !== tool) drop(tool);
  return moved;
}

function chamfer(Manifold, pane, flangeCs) {
  const n = Math.round(FIT2.chamferH / FIT2.chamferStep);
  const cuts = [];
  for (let k = 0; k < n; k++) {
    const dc = (k + 0.5) * FIT2.chamferStep;
    const inset = FIT2.chamferW * (1 - dc / FIT2.chamferH);
    const outer = flangeCs.offset(1.6, "Square", 2, 8);
    const inner = flangeCs.offset(-Math.max(0.02, inset), "Miter", 3, 8);
    const ring = outer.subtract(inner);
    drop(outer, inner);
    if (ring.isEmpty()) {
      drop(ring);
      continue;
    }
    const z0 = FIT2.paneT - (k + 1) * FIT2.chamferStep;
    const m = ring.extrude(FIT2.chamferStep + 0.01).translate(0, 0, z0);
    drop(ring);
    cuts.push(m);
  }
  if (!cuts.length) return pane;
  const uni = cuts.length === 1 ? cuts[0] : Manifold.union(cuts);
  if (uni !== cuts[0]) drop(...cuts);
  const out = pane.subtract(uni);
  drop(pane, uni);
  return out;
}

function yFlip(m) {
  return m.mirror([0, 1, 0]);
}

function shiftToOrigin(m, origin) {
  return m.translate(-origin[0], -origin[1], 0);
}

function packShelf(meshes, gap = 4) {
  const items = meshes.map((m, i) => {
    const b = m.boundingBox();
    return { m, i, w: b.max[0] - b.min[0], h: b.max[1] - b.min[1], b };
  });
  const order = items.slice().sort((a, b) => b.h - a.h || b.w - a.w);
  let x = 5;
  let y = 5;
  let rowH = 0;
  const wrap = 240;
  const placed = new Array(meshes.length);
  for (const it of order) {
    if (x > 5 && x + it.w > wrap) {
      y += rowH + gap;
      x = 5;
      rowH = 0;
    }
    const moved = it.m.translate(x - it.b.min[0], y - it.b.min[1], -it.b.min[2]);
    drop(it.m);
    placed[it.i] = moved;
    x += it.w + gap;
    rowH = Math.max(rowH, it.h);
  }
  return placed;
}

function meshOf(m) {
  const mesh = m.getMesh();
  const bb = m.boundingBox();
  const vol = m.volume();
  return {
    numProp: mesh.numProp,
    vertProperties: new Float32Array(mesh.vertProperties),
    triVerts: new Uint32Array(mesh.triVerts),
    volume: vol,
    bounds: {
      min: [bb.min[0], bb.min[1], bb.min[2]],
      max: [bb.max[0], bb.max[1], bb.max[2]],
    },
  };
}

function lipMissingArea(wasm, opening, flange, lead) {
  const band = opening.offset(FIT2.lipCatchMin, "Round", 2, 12).subtract(opening);
  const inLead = band.intersect(lead.offset(0.15, "Round", 2, 8));
  const missing = inLead.subtract(flange);
  const need = inLead.area();
  const miss = missing.isEmpty() ? 0 : missing.area();
  drop(band, inLead, missing);
  return { need, miss };
}

/** 2D lead, frame, and pins for the live preview. Same rules as the solid build. */
export function layoutPreview(wasm, openings, spec) {
  const { CrossSection } = wasm;
  const fp = makeFrame(wasm, spec);
  fp.border = spec.border;
  fp.loop = !!spec.loop;
  const css = [];
  for (const op of openings) {
    const cs = csFromRings(wasm, op.rings);
    if (cs && !cs.isEmpty()) css.push(cs);
    else drop(cs);
  }
  let pins = [];
  let leadRings = [];
  let frameRings = ringsOf(fp.frame);
  if (css.length) {
    const openingsU = css.length === 1 ? css[0] : CrossSection.union(css);
    const lead = fp.frame.subtract(openingsU);
    pins = placePins(wasm, fp, lead, openingsU);
    leadRings = ringsOf(lead);
    drop(lead, openingsU === css[0] ? null : openingsU);
  }
  drop(...css, fp.S0, fp.interior, fp.frame, fp.hole, fp.loop);
  const bounds = ringBounds(frameRings.length ? frameRings : leadRings);
  return { pins, leadRings, frameRings, bounds };
}

/**
 * Build print meshes from finalized opening rings.
 * Returns plain mesh records (typed arrays) plus a fit report.
 */
export function buildSolids(wasm, openings, spec) {
  const { CrossSection, Manifold } = wasm;
  const errors = [];
  const warnings = [];
  const fp = makeFrame(wasm, spec);
  fp.border = spec.border;
  fp.loop = !!spec.loop;
  const css = [];
  for (const op of openings) {
    const cs = csFromRings(wasm, op.rings);
    if (cs && !cs.isEmpty() && cs.area() > 5) css.push({ ...op, cs });
    else drop(cs);
  }
  if (!css.length) {
    drop(fp.S0, fp.interior, fp.frame, fp.hole, fp.loop);
    return { ok: false, errors: ["No printable panes."], warnings, parts: [], pins: [], plates: [] };
  }
  let openingsU = css[0].cs;
  if (css.length > 1) {
    const u = CrossSection.union(css.map((c) => c.cs));
    openingsU = u;
  }
  const lead = fp.frame.subtract(openingsU);
  const pieces = lead.decompose();
  let leadUse = lead;
  if (pieces.length !== 1) {
    warnings.push(`Lead came out as ${pieces.length} pieces; joining narrow gaps.`);
    const closed = lead.offset(1.0, "Round", 2, 8).offset(-1.0, "Round", 2, 8).intersect(fp.frame).subtract(openingsU);
    const again = closed.decompose();
    if (again.length === 1) {
      drop(leadUse);
      leadUse = closed;
    } else {
      errors.push(`The lead is ${again.length} separate pieces. Simplify the picture or increase the border.`);
      drop(closed);
    }
    drop(...again);
  }
  drop(...pieces);

  const pins = placePins(wasm, fp, leadUse, openingsU);
  const snaps = pins.filter((p) => p.kind === "snap");
  const aligns = pins.filter((p) => p.kind === "align");
  if (pins.length >= 2) {
    let dmin = Infinity;
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        dmin = Math.min(dmin, Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y));
      }
    }
    if (dmin < FIT2.minPinSpacing - 0.05) errors.push(`Pin spacing ${dmin.toFixed(1)} mm is under ${FIT2.minPinSpacing} mm.`);
  }
  if (snaps.length < 4) warnings.push("Only a few snap pins fit. A larger frame or an 8 mm border holds more.");

  const pockets = css.map((c) => c.cs.offset(FIT2.rebate, "Miter", 4, { segments: 10, minEdgeLength: 0.25 }).intersect(fp.frame));
  let pocketsU = pockets[0];
  if (pockets.length > 1) pocketsU = CrossSection.union(pockets);
  const groove = pocketsU.subtract(openingsU).intersect(leadUse).simplify(0.08);

  // Pane regions.
  const regions = [];
  for (let i = 0; i < css.length; i++) {
    const opening = css[i].cs;
    let body = opening.offset(-FIT2.paneClearance, "Miter", 4, { segments: 10, minEdgeLength: 0.2 });
    let pocket = pockets[i];
    if (css.length > 1) {
      const others = css.filter((_, j) => j !== i).map((c) => c.cs);
      const ou = CrossSection.union(others);
      const cut = pocket.subtract(ou.offset(0.2, "Miter", 3, 8));
      if (pocket !== pockets[i]) drop(pocket);
      pocket = cut;
      drop(ou);
    }
    let flange = pocket.offset(-FIT2.lipClearance, "Miter", 4, { segments: 10, minEdgeLength: 0.2 });
    const cover = flange.intersect(body);
    if (cover.area() < body.area() * 0.95) {
      const nb = body.intersect(flange.offset(-0.02, "Miter", 3, 8));
      drop(body);
      body = nb;
    }
    drop(cover);
    const lip = lipMissingArea(wasm, opening, flange, leadUse);
    if (lip.need > 1 && lip.miss > Math.max(3, lip.need * 0.08)) {
      errors.push(`Pane ${css[i].number} lip catch is short (${lip.miss.toFixed(1)} mm² of the 1.05 mm band is missing).`);
    }
    regions.push({ ...css[i], body, flange, pocket, lip });
  }

  // 3D, assembled, design XY, window at z = 0.
  const frontH = FIT2.leadHalfT;
  let front = leadUse.extrude(frontH);
  if (!groove.isEmpty()) {
    const g = groove.extrude(FIT2.frontGroove + 0.06).translate(0, 0, frontH - FIT2.frontGroove - 0.02);
    const cut = front.subtract(g);
    drop(front, g);
    front = cut;
  }
  if (pins.length) {
    const tools = pins.map((p) => socketSolid(Manifold, p.kind, p.x, p.y));
    const uni = tools.length === 1 ? tools[0] : Manifold.union(tools);
    const cut = front.subtract(uni);
    drop(front, uni, ...(uni === tools[0] ? [] : tools));
    front = cut;
  }

  let back = leadUse.extrude(frontH).translate(0, 0, frontH);
  if (!groove.isEmpty()) {
    const g = groove.extrude(FIT2.backGroove + 0.06).translate(0, 0, frontH - 0.02);
    const cut = back.subtract(g);
    drop(back, g);
    back = cut;
  }
  if (pins.length) {
    const pinMeshes = pins.map((p) => pinSolid(Manifold, p.x, p.y));
    const uni = pinMeshes.length === 1 ? pinMeshes[0] : Manifold.union(pinMeshes);
    const joined = Manifold.union(back, uni);
    drop(back, uni, ...(uni === pinMeshes[0] ? [] : pinMeshes));
    back = joined;
  }

  const paneSolids = [];
  for (const r of regions) {
    let bodyM = r.body.extrude(FIT2.paneT);
    const core = r.body.offset(-FIT2.flangeOverlap, "Miter", 3, 8);
    const ring = (core.isEmpty() ? r.body : r.flange.subtract(core));
    let flangeM = ring.extrude(FIT2.flangeH).translate(0, 0, FIT2.flangeZ0);
    let pane = Manifold.union(bodyM, flangeM);
    drop(bodyM, flangeM, core, ring === r.body ? null : ring);
    pane = chamfer(Manifold, pane, r.flange);
    paneSolids.push(pane);
  }

  // Fit: panes must not occupy the lead, except the designed snap interference.
  let maxPF = 0;
  let maxPB = 0;
  let maxPP = 0;
  for (let i = 0; i < paneSolids.length; i++) {
    const a = paneSolids[i].intersect(front);
    const b = paneSolids[i].intersect(back);
    const va = a.isEmpty() ? 0 : a.volume();
    const vb = b.isEmpty() ? 0 : b.volume();
    maxPF = Math.max(maxPF, va);
    maxPB = Math.max(maxPB, vb);
    drop(a, b);
    for (let j = i + 1; j < paneSolids.length; j++) {
      const c = paneSolids[i].intersect(paneSolids[j]);
      const vc = c.isEmpty() ? 0 : c.volume();
      maxPP = Math.max(maxPP, vc);
      drop(c);
    }
  }
  if (maxPF > 0.8) errors.push(`A pane overlaps the front lead by ${maxPF.toFixed(2)} mm³.`);
  if (maxPB > 0.8) errors.push(`A pane overlaps the back lead by ${maxPB.toFixed(2)} mm³.`);
  if (maxPP > 0.4) errors.push(`Two panes overlap by ${maxPP.toFixed(2)} mm³.`);

  const fb = front.intersect(back);
  const overlap = fb.isEmpty() ? 0 : fb.volume();
  drop(fb);
  const perSnap = (Math.PI / 4) * (FIT2.pinD ** 2 - FIT2.snapConstrictD ** 2) * FIT2.snapConstrictH;
  const expected = snaps.length * perSnap;
  if (snaps.length && (overlap < expected * 0.35 || overlap > expected * 2.4 + 0.5)) {
    errors.push(`Snap interference is ${overlap.toFixed(2)} mm³; expected about ${expected.toFixed(2)} mm³.`);
  }

  // Print orientation. Shared Y mirror, then the flips the assembly guide describes.
  const yLead = ringsOf(leadUse);
  const yFrame = ringsOf(fp.frame);
  const origin = (() => {
    const b = fp.frame.bounds();
    return [(b.min[0] + b.max[0]) / 2, -((b.min[1] + b.max[1]) / 2)];
  })();

  const frontPrintM = shiftToOrigin(yFlip(front), origin);
  drop(front);
  const backY = yFlip(back);
  drop(back);
  const backPrintM = shiftToOrigin(backY.rotate(0, 180, 0), [ -origin[0], origin[1] ]);
  // 180° about Y flips X, and shiftToOrigin used the Y-flipped center.
  // Re-seat on z = 0 with a simple bounds shift below.
  drop(backY);

  const panePrints = paneSolids.map((pane) => {
    const y = yFlip(pane);
    drop(pane);
    const spun = y.rotate(180, 0, 0);
    drop(y);
    return spun;
  });
  const packedPanes = packShelf(panePrints);

  const seat = (m) => {
    const b = m.boundingBox();
    const s = m.translate(-b.min[0], -b.min[1], -b.min[2]);
    drop(m);
    return s;
  };

  const frontSeated = seat(frontPrintM);
  const backSeated = seat(backPrintM);
  const frontMesh = meshOf(frontSeated);
  const backMesh = meshOf(backSeated);
  const zf = frontSeated.boundingBox();
  const zb = backSeated.boundingBox();
  if (Math.abs(zf.max[2] - zf.min[2] - FIT2.leadHalfT) > 0.15) {
    warnings.push(`Front lead thickness is ${(zf.max[2] - zf.min[2]).toFixed(2)} mm (expected ${FIT2.leadHalfT}).`);
  }
  drop(frontSeated, backSeated);

  const paneRecords = packedPanes.map((m, i) => {
    const seated = m;
    const rec = {
      number: css[i].number,
      name: css[i].name,
      colorIndex: css[i].colorIndex,
      rgb: css[i].rgb,
      mesh: meshOf(seated),
    };
    const h = seated.boundingBox().max[2] - seated.boundingBox().min[2];
    if (Math.abs(h - FIT2.paneT) > 0.2) warnings.push(`Pane ${rec.number} is ${h.toFixed(2)} mm thick (expected ${FIT2.paneT}).`);
    drop(seated);
    return rec;
  });

  // Round-trip each mesh through Manifold to prove it is still a solid.
  const checkMesh = (mesh, label) => {
    try {
      const m = new Manifold(mesh);
      const st = m.status();
      const vol = st === "NoError" ? m.volume() : 0;
      drop(m);
      if (st !== "NoError" || vol <= 0) errors.push(`${label} is not a watertight solid (${st}).`);
      return vol;
    } catch (err) {
      errors.push(`${label} is not a watertight solid (${err.message || err}).`);
      return 0;
    }
  };
  checkMesh(frontMesh, "Front lead");
  checkMesh(backMesh, "Back lead");
  for (const p of paneRecords) checkMesh(p.mesh, `Pane ${p.number}`);

  const grams = (mesh) => (mesh.volume / 1000) * 1.24;
  const leadBounds = {
    front: [frontMesh.bounds.max[0] - frontMesh.bounds.min[0], frontMesh.bounds.max[1] - frontMesh.bounds.min[1]],
    back: [backMesh.bounds.max[0] - backMesh.bounds.min[0], backMesh.bounds.max[1] - backMesh.bounds.min[1]],
  };

  drop(openingsU, pocketsU, groove, leadUse);
  for (const r of regions) drop(r.body, r.flange, r.pocket);
  for (const c of css) drop(c.cs);
  for (const p of pockets) drop(p);
  drop(fp.S0, fp.interior, fp.frame, fp.hole, fp.loop);

  const size = ringBounds(yFrame.flat().length ? yFrame : yLead);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    pins,
    leadRings: yLead,
    frameRings: yFrame,
    front: { name: "Front_Lead", mesh: frontMesh, grams: grams(frontMesh) },
    back: { name: "Back_Lead", mesh: backMesh, grams: grams(backMesh) },
    panes: paneRecords.map((p) => ({ ...p, grams: grams(p.mesh) })),
    snap: {
      snaps: snaps.length,
      aligns: aligns.length,
      overlap,
      expected,
      spacing: FIT2.minPinSpacing,
    },
    leadBounds,
    overall: size,
    fit: {
      paneClearance: FIT2.paneClearance,
      rebate: FIT2.rebate,
      lipClearance: FIT2.lipClearance,
      lipCatchBuilt: FIT2.rebate - FIT2.lipClearance,
      frontGroove: FIT2.frontGroove,
      backGroove: FIT2.backGroove,
      paneT: FIT2.paneT,
      leadHalfT: FIT2.leadHalfT,
    },
  };
}

export function groupPlates(built, assignment, leadFilament, project) {
  const token = fileToken(project);
  const plates = [
    {
      file: `${token}_Front_Lead`,
      role: "front",
      filament: leadFilament,
      what: "Front lead. Window face on the bed, sockets facing up.",
      panes: [],
      meshes: [{ name: "Front_Lead", mesh: built.front.mesh, hex: leadFilament.hex }],
      grams: built.front.grams,
    },
    {
      file: `${token}_Back_Lead`,
      role: "back",
      filament: leadFilament,
      what: "Back lead. Room face on the bed, snap pins pointing up.",
      panes: [],
      meshes: [{ name: "Back_Lead", mesh: built.back.mesh, hex: leadFilament.hex }],
      grams: built.back.grams,
    },
  ];
  const byKey = new Map();
  for (const pane of built.panes) {
    const fil = assignment(pane.colorIndex);
    const key = `${fil.finish}|${fil.hex}|${fil.brand}|${fil.name}`.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, { fil, panes: [] });
    byKey.get(key).panes.push(pane);
  }
  const usedFiles = new Set(plates.map((p) => p.file));
  for (const group of byKey.values()) {
    const finish = group.fil.finish === "solid" ? "Solid" : "Translucent";
    let name = fileToken(group.fil.name);
    if (group.fil.finish === "solid") name += "_Solid";
    let file = `${token}_Panes_${name}`;
    let n = 2;
    while (usedFiles.has(file)) file = `${token}_Panes_${name}_${n++}`;
    usedFiles.add(file);
    plates.push({
      file,
      role: "panes",
      filament: group.fil,
      what: `${group.panes.length} pane${group.panes.length === 1 ? "" : "s"} (${group.panes.map((p) => "#" + p.number).join(", ")}), lip down on the bed.`,
      panes: group.panes,
      meshes: group.panes.map((p) => ({
        name: `Pane_${String(p.number).padStart(2, "0")}_${p.name}`,
        mesh: p.mesh,
        hex: group.fil.hex,
      })),
      grams: group.panes.reduce((s, p) => s + p.grams, 0),
      finish,
    });
  }
  return { token, plates };
}

