/** Assembly guide PDF. Printer-agnostic: no machine presets, estimates from volume only. */

import { PDFDocument, StandardFonts, rgb } from "../vendor/pdf-lib.esm.js";
import { filamentLabel } from "./palette.js";

const W = 612;
const H = 792;
const M = 46;

function pdfSafe(s) {
  return String(s)
    .replace(/[•·]/g, "-")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/×/g, "x")
    .replace(/[^\x09\x0a\x0d\x20-\xff]/g, "");
}

function wrap(text, font, size, width) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export async function buildGuide(info) {
  const doc = await PDFDocument.create();
  doc.setTitle(`Sun Catcher Snap Frame — ${info.title}`);
  doc.setAuthor("Sun Catcher Studio");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.16, 0.13, 0.1);
  const muted = rgb(0.38, 0.33, 0.28);
  const rule = rgb(0.78, 0.72, 0.64);
  const pages = [];

  const addPage = () => {
    const page = doc.addPage([W, H]);
    pages.push(page);
    return page;
  };

  let page = addPage();
  let y = H - 64;

  const header = (p) => {
    p.drawText("Sun Catcher Snap Frame", { x: M, y: H - 28, size: 11, font: bold, color: ink });
    p.drawText("for single-color printers", { x: M, y: H - 42, size: 9, font, color: muted });
    const by = "by Sun Catcher Studio";
    p.drawText(by, { x: W - M - font.widthOfTextAtSize(by, 8), y: H - 28, size: 8, font, color: muted });
  };
  header(page);

  const text = (str, opts = {}) => {
    const size = opts.size || 10.5;
    const f = opts.bold ? bold : font;
    const color = opts.color || ink;
    const lines = wrap(pdfSafe(str), f, size, opts.width || W - M * 2);
    const lead = opts.leading || size + 4;
    for (const line of lines) {
      if (y < 64) {
        page = addPage();
        y = H - 64;
        header(page);
      }
      page.drawText(line, { x: opts.x || M, y, size, font: f, color });
      y -= lead;
    }
    y -= opts.after || 0;
  };

  text(info.title, { size: 22, bold: true, leading: 26, after: 4 });
  text("Snap-together sun catcher. Two lead halves trap flat-lip panes. Each pane color is its own plate, so a single-color printer can print one filament at a time.", { after: 6 });

  const sizeLine = info.shapeLabel;
  text(sizeLine, { bold: true, after: 8 });

  if (info.roomPng) {
    const img = await doc.embedPng(info.roomPng);
    const maxW = W - M * 2;
    const maxH = 250;
    const sc = Math.min(maxW / img.width, maxH / img.height);
    const iw = img.width * sc;
    const ih = img.height * sc;
    if (y - ih < 60) {
      page = addPage();
      y = H - 64;
      header(page);
    }
    page.drawImage(img, { x: M, y: y - ih, width: iw, height: ih });
    y -= ih + 8;
    text("Room side. Translucent panes are drawn as if the daylight is behind them. Solid panes stay opaque.", { size: 9, color: muted, after: 8 });
  }

  text("Filaments", { size: 14, bold: true, after: 4 });
  text("Colors are the ones you picked. Hex values are for the preview and the 3MF display color. They are not tied to one brand. TD is transmission distance, when you entered it.", { size: 9.5, color: muted, after: 6 });

  const rows = [
    ["", "Filament", "Use", "About"],
    [
      info.lead.hex,
      filamentLabel(info.lead),
      "Both lead halves",
      `${(info.frontGrams + info.backGrams).toFixed(0)} g`,
    ],
  ];
  for (const plate of info.plates.filter((p) => p.role === "panes")) {
    const td = plate.filament.td ? `TD ${plate.filament.td} mm` : plate.filament.finish;
    rows.push([plate.filament.hex, filamentLabel(plate.filament), plate.what, `${plate.grams.toFixed(0)} g · ${td}`]);
  }
  ({ page, y } = drawTable(page, y, rows, font, bold, ink, rule, () => {
    page = addPage();
    y = H - 64;
    header(page);
    return { page, y };
  }));

  y -= 8;
  text("Files", { size: 14, bold: true, after: 4 });
  text("Plain 3MF: geometry, part names, and colors only. No printer, plate, or process presets, and no gcode. STL copies of the same meshes are included. Weights are estimates from volume at 1.24 g/cm³ of PLA. Your slicer shows the real time.", { size: 9.5, color: muted, after: 6 });

  const fileRows = [["File", "What", "Filament"]];
  for (const plate of info.plates) {
    fileRows.push([`${plate.file}.3mf`, plate.what, filamentLabel(plate.filament)]);
  }
  ({ page, y } = drawTable(page, y, fileRows, font, bold, ink, rule, () => {
    page = addPage();
    y = H - 64;
    header(page);
    return { page, y };
  }));

  y -= 10;
  text("Print orientation — already set in the files", { size: 14, bold: true, after: 4 });
  for (const line of [
    "Front lead: window face on the bed, sockets facing up. Do not flip it.",
    "Back lead: room face on the bed, snap pins pointing up. Do not flip it.",
    "Panes: the wider lip is on the bed. A 0.30 × 0.40 mm chamfer on that edge takes up a little elephant's foot. Do not flip them.",
    "0.20 mm layers, 0.4 mm nozzle, no supports, no brim, no ironing. Three walls. For the leads, use enough solid top and bottom shells to fill the 2.6 mm half (13 layers), or 100% infill. The same solid fill keeps translucent panes clearer.",
    "Each file is one color. Print one plate at a time.",
  ]) {
    text(`•  ${line}`, { after: 2 });
  }

  y -= 6;
  text("Pane map", { size: 14, bold: true, after: 4 });
  text("Numbers match the object names in the pane files (Pane_01_…). Gold circles are snap pins. Brown squares are alignment pins. Loop at the top.", { size: 9.5, color: muted, after: 6 });

  if (info.mapPng) {
    const img = await doc.embedPng(info.mapPng);
    const maxW = (W - M * 2) * 0.72;
    const maxH = 280;
    const sc = Math.min(maxW / img.width, maxH / img.height);
    const iw = img.width * sc;
    const ih = img.height * sc;
    if (y - ih < 70) {
      page = addPage();
      y = H - 64;
      header(page);
    }
    page.drawImage(img, { x: M, y: y - ih, width: iw, height: ih });
    y -= ih + 10;
  }

  const mapRows = [["#", "Name", "Color"]];
  for (const pane of info.panes) {
    mapRows.push([String(pane.number), pane.name.replace(/_/g, " "), filamentLabel(pane.filament)]);
  }
  ({ page, y } = drawTable(page, y, mapRows, font, bold, ink, rule, () => {
    page = addPage();
    y = H - 64;
    header(page);
    return { page, y };
  }));

  y -= 8;
  text("Assembly", { size: 14, bold: true, after: 4 });
  const steps = [
    "Let every plate cool, then flex the bed to release it. Do not pry under a pane.",
    "Lay the front lead on a soft cloth, sockets up, hanging loop at the top.",
    "Flip each pane over from how it printed so the smaller window face goes down into the opening and the flat lip faces up, sitting in the groove. The lip will not catch if the flat face goes down into the hole. Match shapes with the pane map.",
    "Seat every pane. Each lip should disappear into the groove all the way around.",
    "Take the back lead, pins pointing up from the printer. Flip it left-to-right so the pins point down and the top stays the top. Do not spin it. Lower the pins into the sockets.",
    "Press the outer ring first, then any snaps under the loop, until the snaps click. Alignment pins should slide in with light resistance. No glue.",
    "Hang it with the front lead toward the glass and the loop at the top. You look at the came from inside the room, with daylight coming through the translucent panes.",
  ];
  steps.forEach((s, i) => text(`${i + 1}.  ${s}`, { after: 3 }));

  y -= 4;
  text("Good to know", { size: 14, bold: true, after: 4 });
  for (const line of [
    `Fit, same as the proven snap frame: pane clearance ${info.fit.paneClearance.toFixed(2)} mm per side, rebate ${info.fit.rebate.toFixed(2)} mm, lip clearance ${info.fit.lipClearance.toFixed(2)} mm, front groove ${info.fit.frontGroove.toFixed(2)} mm, back groove ${info.fit.backGroove.toFixed(2)} mm. The lip catches about ${info.fit.lipCatchBuilt.toFixed(2)} mm into the lead. Panes are ${info.fit.paneT.toFixed(2)} mm. Each lead half is ${info.fit.leadHalfT.toFixed(2)} mm, 5.2 mm assembled.`,
    `Pins are 3.00 mm with a 2.85 mm snap constriction. Alignment sockets are 3.10 mm. Pins keep at least 1.2 mm of wall and ${info.snap?.spacing || 20} mm of space. This frame has ${info.snap?.snaps || 0} snap pins and ${info.snap?.aligns || 0} alignment pins.`,
    "A little elephant's foot can tighten a pin or shrink the hanging hole. A light chamfer on a pin tip, or a round file in the hole, frees it.",
    "PLA softens around 55–60 °C. Take the sun catcher down from a window that bakes in summer sun, and do not leave it in a hot car.",
    info.bedNote,
  ]) {
    text(line, { after: 3 });
  }

  if (info.warnings?.length) {
    y -= 4;
    text("Notes from this build", { size: 14, bold: true, after: 4 });
    for (const w of info.warnings) text(`•  ${w}`, { after: 2 });
  }

  const total = pages.length;
  pages.forEach((p, i) => {
    p.drawText("by Sun Catcher Studio", { x: M, y: 28, size: 8, font, color: muted });
    const label = `${i + 1} / ${total}`;
    p.drawText(label, { x: W - M - font.widthOfTextAtSize(label, 8), y: 28, size: 8, font, color: muted });
  });

  return doc.save();
}

function drawTable(page, y, rows, font, bold, ink, rule, nextPage) {
  const cols = rows[0].length;
  const widths = cols === 4 ? [22, 180, 200, 110] : cols === 3 ? [170, 230, 120] : [40, 200, 280];
  // retune last col to fit
  const sum = widths.reduce((s, n) => s + n, 0);
  const target = W - M * 2;
  widths[widths.length - 1] += target - sum;
  const rowH = 16;
  const paint = (r, header) => {
    if (y < 70) {
      const np = nextPage();
      page = np.page;
      y = np.y;
    }
    let x = M;
    if (header) {
      page.drawRectangle({ x: M, y: y - 4, width: target, height: rowH, color: rgb(0.94, 0.91, 0.86) });
    }
    r.forEach((cell, i) => {
      if (!header && i === 0 && String(cell).startsWith("#")) {
        page.drawRectangle({ x, y: y - 3, width: 12, height: 12, color: hexRgb(cell) });
      } else {
        const f = header ? bold : font;
        const size = header ? 8.5 : 8;
        const clipped = clip(pdfSafe(cell), f, size, widths[i] - 6);
        page.drawText(clipped, { x: x + 3, y: y, size, font: f, color: ink });
      }
      x += widths[i];
    });
    page.drawLine({ start: { x: M, y: y - 5 }, end: { x: M + target, y: y - 5 }, thickness: 0.4, color: rule });
    y -= rowH;
  };
  rows.forEach((r, i) => paint(r, i === 0));
  return { page, y };
}

function clip(text, font, size, width) {
  if (font.widthOfTextAtSize(text, size) <= width) return text;
  let s = text;
  while (s.length > 1 && font.widthOfTextAtSize(s + "…", size) > width) s = s.slice(0, -1);
  return s + "…";
}

function hexRgb(hex) {
  const h = hex.replace("#", "");
  const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
  return rgb(n(0), n(2), n(4));
}
