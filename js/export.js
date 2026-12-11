/** Plain 3MF (geometry, names, colors) and binary STL. No printer presets, no gcode. */

import { zipSync } from "../vendor/fflate.js";

const BANNED = [
  "BambuStudio",
  "bambulab.com",
  "model_settings.config",
  "project_settings.config",
  "slice_info.config",
  "curr_bed_type",
  "filament_map",
  "enable_prime_tower",
  "Textured PEI",
  "wall_loops",
  "top_shell_layers",
];

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function hex8(hex) {
  const h = hex.replace("#", "").toUpperCase();
  return h.length === 6 ? `${h}FF` : h;
}

export function meshTo3mfXml(title, parts) {
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    `<metadata name="Title">${esc(title)}</metadata>`,
    '<metadata name="Application">Sun Catcher Snap Frame</metadata>',
    "<resources>",
    '<basematerials id="1">',
  ];
  parts.forEach((p) => {
    lines.push(`  <base name="${esc(p.name)}" displaycolor="#${hex8(p.hex)}"/>`);
  });
  lines.push("</basematerials>");
  parts.forEach((p, i) => {
    const id = i + 2;
    p._id = id;
    lines.push(`<object id="${id}" type="model" name="${esc(p.name)}" pid="1" pindex="${i}">`);
    lines.push(meshXml(p.mesh, i));
    lines.push("</object>");
  });
  lines.push("</resources>", "<build>");
  for (const p of parts) {
    lines.push(`<item objectid="${p._id}" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>`);
  }
  lines.push("</build></model>");
  return lines.join("\n");
}

function meshXml(mesh, pindex) {
  const stride = mesh.numProp || 3;
  const v = mesh.vertProperties;
  const t = mesh.triVerts;
  const n = v.length / stride;
  const verts = [];
  for (let i = 0; i < n; i++) {
    const o = i * stride;
    verts.push(`<vertex x="${v[o].toFixed(4)}" y="${v[o + 1].toFixed(4)}" z="${v[o + 2].toFixed(4)}"/>`);
  }
  const tris = [];
  for (let i = 0; i < t.length; i += 3) {
    tris.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}" pid="1" p1="${pindex}"/>`);
  }
  return `<mesh><vertices>${verts.join("")}</vertices><triangles>${tris.join("")}</triangles></mesh>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>
`;

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>
`;

export function partsTo3mf(title, parts) {
  const xml = meshTo3mfXml(title, parts);
  for (const tok of BANNED) {
    if (xml.includes(tok)) throw new Error(`3MF picked up a printer preset token (${tok}).`);
  }
  const enc = new TextEncoder();
  return zipSync(
    {
      "[Content_Types].xml": enc.encode(CONTENT_TYPES),
      "_rels/.rels": enc.encode(RELS),
      "3D/3dmodel.model": enc.encode(xml),
    },
    { level: 6 },
  );
}

export function meshesToStl(parts) {
  let count = 0;
  for (const p of parts) count += p.mesh.triVerts.length / 3;
  const buf = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buf);
  const head = "Sun Catcher Snap Frame";
  for (let i = 0; i < 80; i++) view.setUint8(i, i < head.length ? head.charCodeAt(i) : 0);
  view.setUint32(80, count, true);
  let o = 84;
  for (const p of parts) {
    const stride = p.mesh.numProp || 3;
    const v = p.mesh.vertProperties;
    const t = p.mesh.triVerts;
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * stride;
      const b = t[i + 1] * stride;
      const c = t[i + 2] * stride;
      const ax = v[a];
      const ay = v[a + 1];
      const az = v[a + 2];
      const bx = v[b];
      const by = v[b + 1];
      const bz = v[b + 2];
      const cx = v[c];
      const cy = v[c + 1];
      const cz = v[c + 2];
      const ux = bx - ax;
      const uy = by - ay;
      const uz = bz - az;
      const vx = cx - ax;
      const vy = cy - ay;
      const vz = cz - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      view.setFloat32(o, nx, true);
      view.setFloat32(o + 4, ny, true);
      view.setFloat32(o + 8, nz, true);
      view.setFloat32(o + 12, ax, true);
      view.setFloat32(o + 16, ay, true);
      view.setFloat32(o + 20, az, true);
      view.setFloat32(o + 24, bx, true);
      view.setFloat32(o + 28, by, true);
      view.setFloat32(o + 32, bz, true);
      view.setFloat32(o + 36, cx, true);
      view.setFloat32(o + 40, cy, true);
      view.setFloat32(o + 44, cz, true);
      view.setUint16(o + 48, 0, true);
      o += 50;
    }
  }
  return new Uint8Array(buf);
}

export function zipFiles(files) {
  return zipSync(files, { level: 6 });
}
