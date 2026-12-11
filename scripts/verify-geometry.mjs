import Module from "manifold-3d";
import { buildSolids } from "../js/fit.js";
import { partsTo3mf } from "../js/export.js";
import { unzipSync } from "../vendor/fflate.js";

const wasm = await Module();
wasm.setup();

function square(x0, y0, x1, y1) {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

const openings = [
  { rings: [square(-28, -18, -8, 18)], colorIndex: 0, rgb: [200, 40, 40], number: 1, name: "Left" },
  { rings: [square(8, -18, 28, 18)], colorIndex: 1, rgb: [40, 90, 180], number: 2, name: "Right" },
];

const spec = {
  type: "rect",
  width: 100,
  height: 80,
  border: 8,
  loop: true,
  leadMm: 5,
  minInsc: 4.6,
  minArea: 40,
};

console.log("building coupon…");
const t0 = Date.now();
const built = buildSolids(wasm, openings, spec);
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(JSON.stringify({
  ok: built.ok,
  errors: built.errors,
  warnings: built.warnings,
  snap: built.snap,
  pins: built.pins.length,
  frontG: built.front?.grams,
  backG: built.back?.grams,
  panes: built.panes?.map((p) => ({ n: p.number, g: +p.grams.toFixed(2), z: p.mesh.bounds.max[2] })),
  frontZ: built.front && +(built.front.mesh.bounds.max[2] - built.front.mesh.bounds.min[2]).toFixed(3),
  backZ: built.back && +(built.back.mesh.bounds.max[2] - built.back.mesh.bounds.min[2]).toFixed(3),
}, null, 2));

const bytes = partsTo3mf("coupon front", [{ name: "Front_Lead", hex: "#1C1C1C", mesh: built.front.mesh }]);
const unzipped = unzipSync(bytes);
const xml = new TextDecoder().decode(unzipped["3D/3dmodel.model"]);
if (!xml.includes('unit="millimeter"')) throw new Error("3mf unit missing");
if (xml.includes("Bambu") || xml.includes("gcode")) throw new Error("3mf not plain");
console.log("3mf bytes", bytes.length, "xml", xml.length);

if (!built.ok) {
  console.error("FIT FAILED");
  process.exit(1);
}
console.log("FIT OK");
