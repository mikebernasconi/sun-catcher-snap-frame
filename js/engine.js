/** Trace a stained-glass picture and build the snap-frame kit. */

import { fileToken, rgbHex } from "./geom.js";
import { nearestGeneric } from "./palette.js";
import { qualityFromDetail, traceImage } from "./trace.js";
import { FIT2, buildSolids, finalizeOpenings, groupPlates, layoutPreview } from "./fit.js";
import { meshesToStl, partsTo3mf, zipFiles } from "./export.js";
import { buildGuide } from "./guide.js";

export function suggestAssignments(groups) {
  return groups.map((g) => ({
    ...g,
    hex: g.hex || rgbHex(g.rgb[0], g.rgb[1], g.rgb[2]),
    filament: nearestGeneric(g.rgb, "translucent"),
  }));
}

export function layoutFromImage(wasm, image, settings) {
  const traced = traceImage(image, settings);
  const q = traced.q;
  const spec = {
    type: settings.shape,
    width: traced.widthMm,
    height: traced.heightMm,
    border: settings.border,
    loop: settings.loop,
    outline: traced.outline,
    leadMm: q.leadMm,
    minInsc: q.minInsc,
    minArea: q.minArea,
    smooth: q.smooth,
  };
  const openings = traced.panes.length ? finalizeOpenings(wasm, traced.panes, spec) : [];
  const preview = openings.length ? layoutPreview(wasm, openings, spec) : { pins: [], leadRings: [], frameRings: [], bounds: null };
  const groups = [];
  for (const pane of openings) {
    let g = groups.find((x) => x.colorIndex === pane.colorIndex);
    if (!g) {
      g = {
        colorIndex: pane.colorIndex,
        rgb: pane.rgb,
        hex: rgbHex(pane.rgb[0], pane.rgb[1], pane.rgb[2]),
        paneNumbers: [],
      };
      groups.push(g);
    }
    g.paneNumbers.push(pane.number);
  }
  return {
    settings: { ...settings, widthMm: traced.widthMm, heightMm: traced.heightMm },
    spec,
    notes: traced.notes,
    q,
    panes: openings,
    groups,
    pins: preview.pins,
    leadRings: preview.leadRings,
    frameRings: preview.frameRings,
    bounds: preview.bounds,
  };
}

function shapeLabel(design) {
  const w = design.settings.widthMm;
  const h = design.settings.heightMm;
  const loop = design.settings.loop ? " with a hanging loop" : "";
  if (design.settings.shape === "circle") return `${w.toFixed(0)} mm circle${loop}. About ${(w / 25.4).toFixed(1)} inches across.`;
  if (design.settings.shape === "oval") return `${w.toFixed(0)} × ${h.toFixed(0)} mm oval${loop}.`;
  if (design.settings.shape === "art") return `${w.toFixed(0)} × ${h.toFixed(0)} mm, following the artwork${loop}.`;
  return `${w.toFixed(0)} × ${h.toFixed(0)} mm rectangle${loop}.`;
}

export async function buildDownload(wasm, design, assignment, lead, projectName, pngs) {
  const spec = design.spec;
  const built = buildSolids(wasm, design.panes, spec);
  const grouped = groupPlates(built, assignment, lead, projectName || "Sun_Catcher");
  const panes = design.panes.map((p) => ({
    ...p,
    filament: assignment(p.colorIndex),
  }));
  const needW = Math.max(built.leadBounds.front[0], built.leadBounds.back[0]) + 10;
  const needH = Math.max(built.leadBounds.front[1], built.leadBounds.back[1]) + 10;
  const fits256 = needW <= 256 && needH <= 256;
  const bedNote = fits256
    ? `The lead halves need about ${needW.toFixed(0)} × ${needH.toFixed(0)} mm of bed, so they fit a 256 mm square bed with a little room to spare.`
    : `The lead halves need about ${needW.toFixed(0)} × ${needH.toFixed(0)} mm of bed. A 256 mm square bed is too small; use a larger printer or a smaller size.`;

  const pdf = await buildGuide({
    title: (projectName || "Sun catcher").replace(/_/g, " "),
    shapeLabel: shapeLabel(design),
    lead,
    plates: grouped.plates,
    panes,
    frontGrams: built.front.grams,
    backGrams: built.back.grams,
    fit: built.fit,
    snap: built.snap,
    warnings: [...(built.warnings || []), ...(design.notes || [])],
    bedNote,
    roomPng: pngs?.room || null,
    mapPng: pngs?.map || null,
  });

  const files = {};
  const folder = grouped.token;
  for (const plate of grouped.plates) {
    const title = `Sun Catcher Snap Frame — ${plate.file.replace(/_/g, " ")}`;
    const parts = plate.meshes.map((m) => ({ name: m.name, hex: m.hex, mesh: m.mesh }));
    files[`${folder}/${plate.file}.3mf`] = partsTo3mf(title, parts);
    files[`${folder}/${plate.file}.stl`] = meshesToStl(parts);
  }
  files[`${folder}/${folder}_Instructions.pdf`] = pdf;

  const bed = { needW, needH, fits256 };
  return {
    zip: zipFiles(files),
    filename: `${fileToken(projectName)}_SunCatcher.zip`,
    built,
    plates: grouped.plates,
    bed,
    folder,
  };
}

export { FIT2 };
