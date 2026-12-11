/** Geometry coupon + rose-window sample: watertight 3MF, snap fit, PDF. */
import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import Module from "manifold-3d";
import { unzipSync } from "../vendor/fflate.js";
import { buildSolids } from "../js/fit.js";
import { partsTo3mf } from "../js/export.js";
import { traceImage } from "../js/trace.js";
import { layoutFromImage, buildDownload } from "../js/engine.js";
import { asFilament, genericById } from "../js/palette.js";

const wasm = await Module();
wasm.setup();

function square(x0, y0, x1, y1) {
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
}

console.log("== coupon");
const coupon = buildSolids(wasm, [
  { rings: [square(-28, -18, -8, 18)], colorIndex: 0, rgb: [200, 40, 40], number: 1, name: "Left" },
  { rings: [square(8, -18, 28, 18)], colorIndex: 1, rgb: [40, 90, 180], number: 2, name: "Right" },
], { type: "rect", width: 100, height: 80, border: 8, loop: true, leadMm: 5, minInsc: 4.6, minArea: 40 });
assert(coupon.ok, coupon.errors.join("; "));
assert(coupon.snap.snaps >= 4, "expected snap pins");
assert(Math.abs(coupon.front.mesh.bounds.max[2] - 2.6) < 0.08, "front thickness");
assert(Math.abs(coupon.panes[0].mesh.bounds.max[2] - 2.95) < 0.12, "pane thickness");
assert(coupon.back.mesh.bounds.max[2] > 4.2, "back includes pins");
const front3 = partsTo3mf("front", [{ name: "Front_Lead", hex: "#1C1C1C", mesh: coupon.front.mesh }]);
const xml = new TextDecoder().decode(unzipSync(front3)["3D/3dmodel.model"]);
assert(xml.includes('unit="millimeter"'), "3mf unit");
assert(!/Bambu|gcode|Textured PEI|model_settings/.test(xml), "3mf is plain");
console.log("coupon ok", coupon.snap);

console.log("== rose window");
const png = PNG.sync.read(readFileSync(new URL("../samples/rose-window.png", import.meta.url)));
const image = { width: png.width, height: png.height, data: png.data };
const settings = {
  shape: "circle", widthMm: 150, heightMm: 150, border: 8, loop: true,
  colors: 6, detail: 0.72, blackMax: 80,
};
const traced = traceImage(image, settings);
assert(traced.panes.length >= 4, `rose panes ${traced.panes.length}`);
console.log(traced.notes[0]);

const design = layoutFromImage(wasm, image, settings);
assert(design.panes.length >= 4, "layout panes");
assert(design.pins.some((p) => p.kind === "snap"), "preview pins");

const lead = asFilament(genericById("s-black"), "generic");
const groups = design.groups.map((g, i) => ({
  ...g,
  filament: asFilament(genericById(["t-red", "t-orange", "t-yellow", "t-green", "t-blue", "t-purple"][i % 6]), "generic"),
}));
const result = await buildDownload(
  wasm,
  design,
  (idx) => groups.find((g) => g.colorIndex === idx).filament,
  lead,
  "Rose_Window",
  null,
);
assert(result.built.ok, result.built.errors.join("; "));
assert(result.zip.length > 1000, "zip size");
const zip = unzipSync(result.zip);
const names = Object.keys(zip);
assert(names.some((n) => n.endsWith("_Front_Lead.3mf")), "front 3mf");
assert(names.some((n) => n.endsWith("_Back_Lead.3mf")), "back 3mf");
assert(names.some((n) => n.includes("_Panes_") && n.endsWith(".3mf")), "pane 3mf");
assert(names.some((n) => n.endsWith(".stl")), "stl");
assert(names.some((n) => n.endsWith(".pdf")), "pdf");
const pdf = zip[names.find((n) => n.endsWith(".pdf"))];
assert(pdf[0] === 0x25 && pdf[1] === 0x50 && pdf[2] === 0x44 && pdf[3] === 0x46, "pdf header");

for (const name of names.filter((n) => n.endsWith(".3mf"))) {
  const model = new TextDecoder().decode(unzipSync(zip[name])["3D/3dmodel.model"]);
  assert(!/Bambu|gcode|Textured PEI|model_settings|H2C|X2D/.test(model), `${name} not plain`);
  const mesh = parse3mfMesh(model);
  const solid = new wasm.Manifold(mesh);
  assert(solid.status() === "NoError" && solid.volume() > 0, `${name} watertight ${solid.status()}`);
  solid.delete();
  console.log(" ", name, "ok", mesh.triVerts.length / 3, "tris");
}
console.log("rose ok", result.built.snap, "zip", result.zip.length);

function parse3mfMesh(xml) {
  const verts = [];
  for (const m of xml.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)) {
    verts.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  const tris = [];
  for (const m of xml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)) {
    tris.push(Number(m[1]), Number(m[2]), Number(m[3]));
  }
  return { numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) };
}
