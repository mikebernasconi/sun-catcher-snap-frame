import Module from "../vendor/manifold/manifold.js";
import { drawDesign } from "./preview.js";
import { layoutFromImage, buildDownload, suggestAssignments } from "./engine.js";
import {
  GENERIC,
  asFilament,
  defaultLead,
  exportMineJson,
  filamentLabel,
  loadMine,
  newMineId,
  normalizeHex,
  parseMineJson,
  profilesSearchUrl,
  saveMine,
} from "./palette.js";
import { labDist, srgbToLab } from "./geom.js";

const MM = 25.4;
const $ = (id) => document.getElementById(id);

const state = {
  wasm: null,
  image: null,
  imageName: "Rose_Window",
  shape: "circle",
  unit: "in",
  width: 6,
  height: 6,
  border: 8,
  loop: true,
  colors: 6,
  detail: 0.7,
  blackMax: 90,
  design: null,
  groups: [],
  lead: defaultLead(),
  mine: loadMine(),
  mode: "room",
  busy: false,
  gen: 0,
};

const canvas = $("view");
const ctx = canvas.getContext("2d");

function mm(v) {
  return state.unit === "in" ? v * MM : v;
}

function settings() {
  const widthMm = mm(state.width);
  const heightMm = state.shape === "circle" ? widthMm : mm(state.height);
  return {
    shape: state.shape,
    widthMm,
    heightMm,
    border: state.border,
    loop: state.loop,
    colors: state.colors,
    detail: state.detail,
    blackMax: state.blackMax,
  };
}

function setStatus(text) {
  $("status").textContent = text;
}

function filamentButton(fil) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "swatch-btn";
  const sw = document.createElement("span");
  sw.className = "swatch";
  sw.style.background = fil.hex;
  b.append(sw, document.createTextNode(filamentLabel(fil)));
  return b;
}

function renderGroups() {
  const host = $("groups");
  host.replaceChildren();
  for (const g of state.groups) {
    const row = document.createElement("div");
    row.className = "group";
    const meta = document.createElement("div");
    const src = document.createElement("span");
    src.className = "swatch";
    src.style.background = g.hex;
    src.title = "Color in the picture";
    const label = document.createElement("div");
    label.innerHTML = `<strong>${g.paneNumbers.length} pane${g.paneNumbers.length === 1 ? "" : "s"}</strong>`;
    const small = document.createElement("small");
    small.textContent = `#${g.paneNumbers.join(", #")}`;
    label.append(small);
    meta.append(src, label);
    meta.style.display = "flex";
    meta.style.gap = "8px";
    meta.style.alignItems = "center";
    const btn = filamentButton(g.filament);
    btn.addEventListener("click", () => openPicker({ kind: "group", colorIndex: g.colorIndex }));
    row.append(meta, btn);
    host.append(row);
  }
  const leadBtn = $("lead-btn");
  leadBtn.replaceChildren();
  const sw = document.createElement("span");
  sw.className = "swatch";
  sw.style.background = state.lead.hex;
  leadBtn.append(sw, document.createTextNode(filamentLabel(state.lead)));
}

function paint() {
  const d = state.design;
  if (!d) return;
  const panes = d.panes.map((p) => ({
    ...p,
    filament: state.groups.find((g) => g.colorIndex === p.colorIndex)?.filament,
  }));
  const view = { ...d, panes };
  const w = 1000;
  const b = d.bounds;
  const aspect = b && b.width ? b.height / b.width : 1;
  const h = Math.max(520, Math.round(w * aspect));
  canvas.width = w;
  canvas.height = h;
  drawDesign(ctx, w, h, view, state.mode);
  const snaps = (d.pins || []).filter((p) => p.kind === "snap").length;
  const aligns = (d.pins || []).length - snaps;
  $("caption").textContent = state.mode === "room"
    ? `Room side, as if the window is behind it. ${panes.length} panes.`
    : `Pane map, loop at the top. ${snaps} snap pins, ${aligns} alignment pins.`;
}

async function recompute() {
  if (!state.wasm || !state.image) return;
  const gen = ++state.gen;
  setStatus("Reading the glass…");
  await new Promise((r) => setTimeout(r, 30));
  if (gen !== state.gen) return;
  let design;
  try {
    design = layoutFromImage(state.wasm, state.image, settings());
  } catch (err) {
    console.error(err);
    setStatus(err.message || "Could not read that picture.");
    return;
  }
  if (gen !== state.gen) return;
  const prev = state.groups;
  state.groups = suggestAssignments(design.groups).map((g) => {
    let best = null;
    for (const old of prev) {
      const d = labDist(srgbToLab(...g.rgb), srgbToLab(...old.rgb));
      if (!best || d < best.d) best = { d, old };
    }
    if (best && best.d < 18) return { ...g, filament: best.old.filament };
    return g;
  });
  state.design = design;
  $("height").value = state.unit === "in" ? (design.settings.heightMm / MM).toFixed(2) : design.settings.heightMm.toFixed(0);
  state.height = Number($("height").value);
  renderGroups();
  paint();
  const ready = design.panes.length > 0;
  $("download").disabled = !ready;
  setStatus(design.notes[0] || (ready ? "Ready to download." : "No panes yet."));
  $("report").hidden = true;
}

function schedule() {
  clearTimeout(schedule._t);
  schedule._t = setTimeout(recompute, 180);
}

function openPicker(target) {
  state.pickTarget = target;
  $("picker-title").textContent = target.kind === "lead" ? "Lead filament" : "Pane filament";
  fillSwatches($("pick-trans"), GENERIC.filter((g) => g.finish === "translucent"));
  fillSwatches($("pick-solid"), GENERIC.filter((g) => g.finish === "solid"));
  fillSwatches($("pick-mine"), state.mine, true);
  $("picker").showModal();
}

function fillSwatches(host, list, mine) {
  host.replaceChildren();
  if (!list.length) {
    host.textContent = mine ? "None yet. Add some in My filaments." : "";
    return;
  }
  for (const item of list) {
    const fil = mine ? item : asFilament(item, "generic");
    const btn = filamentButton(fil);
    btn.addEventListener("click", () => chooseFilament(fil));
    host.append(btn);
  }
}

function chooseFilament(fil) {
  const t = state.pickTarget;
  if (!t) return;
  if (t.kind === "lead") state.lead = fil;
  else {
    const g = state.groups.find((x) => x.colorIndex === t.colorIndex);
    if (g) g.filament = fil;
  }
  $("picker").close();
  renderGroups();
  paint();
}

function renderMine() {
  const ul = $("mine-list");
  ul.replaceChildren();
  if (!state.mine.length) {
    const li = document.createElement("li");
    li.textContent = "No saved filaments yet.";
    ul.append(li);
    return;
  }
  for (const fil of state.mine) {
    const li = document.createElement("li");
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = fil.hex;
    const label = document.createElement("span");
    label.textContent = `${filamentLabel(fil)}${fil.td ? `, TD ${fil.td} mm` : ""}`;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "ghost";
    del.textContent = "Delete";
    del.addEventListener("click", () => {
      state.mine = state.mine.filter((f) => f.id !== fil.id);
      saveMine(state.mine);
      renderMine();
    });
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "ghost";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => {
      $("mine-brand").value = fil.brand === "Generic PLA" ? "" : fil.brand || "";
      $("mine-name").value = fil.name;
      $("mine-hex").value = fil.hex;
      $("mine-finish").value = fil.finish;
      $("mine-td").value = fil.td ?? "";
      state.editing = fil.id;
      $("mine-form").querySelector("button[type=submit]").textContent = "Save";
    });
    li.append(sw, label, edit, del);
    ul.append(li);
  }
}

async function loadUrl(url, name, preset) {
  setStatus("Loading the picture…");
  const res = await fetch(url);
  const blob = await res.blob();
  await loadBlob(blob, name, preset);
}

async function loadBlob(blob, name, preset) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  const max = 1400;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  c.width = Math.max(1, Math.round(bmp.width * scale));
  c.height = Math.max(1, Math.round(bmp.height * scale));
  const cctx = c.getContext("2d", { willReadFrequently: true });
  cctx.drawImage(bmp, 0, 0, c.width, c.height);
  const img = cctx.getImageData(0, 0, c.width, c.height);
  state.image = { width: img.width, height: img.height, data: img.data };
  state.imageName = name || "Sun_Catcher";
  $("name").value = state.imageName;
  if (preset) Object.assign(state, preset);
  syncControls();
  $("find-profiles").href = profilesSearchUrl(state.imageName.replace(/_/g, " "));
  await recompute();
}

function syncControls() {
  document.querySelectorAll("#shapes button").forEach((b) => b.classList.toggle("on", b.dataset.shape === state.shape));
  document.querySelectorAll("#units button").forEach((b) => b.classList.toggle("on", b.dataset.unit === state.unit));
  $("width").value = state.width;
  $("height").value = state.height;
  $("border").value = state.border;
  $("border-val").textContent = `${state.border} mm`;
  $("loop").checked = state.loop;
  $("colors").value = state.colors;
  $("colors-val").textContent = String(state.colors);
  $("detail").value = state.detail;
  $("detail-val").textContent = state.detail < 0.35 ? "Bolder" : state.detail > 0.7 ? "Finer" : "Balanced";
  $("black").value = state.blackMax;
  $("black-val").textContent = String(state.blackMax);
  const showH = state.shape === "rect" || state.shape === "oval";
  $("height-label").style.display = showH ? "" : "none";
  const unit = state.unit === "in" ? 1 : 1;
  $("width").step = state.unit === "in" ? "0.1" : "1";
  $("height").step = state.unit === "in" ? "0.1" : "1";
  $("width").min = state.unit === "in" ? "3.5" : "90";
  $("width").max = state.unit === "in" ? "12" : "300";
  void unit;
}

function canvasPng(source) {
  return new Promise((resolve, reject) => {
    source.toBlob(async (blob) => {
      if (!blob) reject(new Error("Could not draw the preview."));
      else resolve(new Uint8Array(await blob.arrayBuffer()));
    }, "image/png");
  });
}

async function download() {
  if (!state.design || state.busy) return;
  state.busy = true;
  $("download").disabled = true;
  setStatus("Building the lead, the panes, and the guide. The page will pause for a few seconds.");
  await new Promise((r) => setTimeout(r, 40));
  try {
    paint();
    const room = state.mode;
    state.mode = "room";
    paint();
    const roomPng = await canvasPng(canvas);
    state.mode = "map";
    paint();
    const mapPng = await canvasPng(canvas);
    state.mode = room;
    paint();
    const assign = (idx) => state.groups.find((g) => g.colorIndex === idx)?.filament || state.lead;
    const result = await buildDownload(state.wasm, state.design, assign, state.lead, $("name").value || state.imageName, {
      room: roomPng,
      map: mapPng,
    });
    const blob = new Blob([result.zip], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = result.filename;
    a.click();
    URL.revokeObjectURL(a.href);
    const box = $("report");
    const bad = !result.built.ok;
    box.hidden = false;
    box.className = `report ${bad ? "bad" : "good"}`;
    const lines = [
      bad ? "The files downloaded, but the fit check found a problem." : "Fit check passed. The zip is downloading.",
      `${result.built.snap.snaps} snap pins, ${result.built.snap.aligns} alignment pins.`,
      result.bed.fits256
        ? `Leads need about ${result.bed.needW.toFixed(0)} × ${result.bed.needH.toFixed(0)} mm. They fit a 256 mm bed.`
        : `Leads need about ${result.bed.needW.toFixed(0)} × ${result.bed.needH.toFixed(0)} mm. That is larger than a 256 mm bed.`,
      ...(result.built.errors || []),
      ...(result.built.warnings || []),
    ];
    box.textContent = lines.join(" ");
    setStatus(bad ? "Downloaded, with a fit warning." : "Downloaded.");
  } catch (err) {
    console.error(err);
    setStatus(err.message || "Could not build the files.");
  } finally {
    state.busy = false;
    $("download").disabled = !state.design || !state.design.panes.length;
  }
}

function wire() {
  $("file").addEventListener("change", () => {
    const file = $("file").files[0];
    if (!file) return;
    const name = file.name.replace(/\.[^.]+$/, "").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "") || "Sun_Catcher";
    loadBlob(file, name);
  });
  const drop = $("drop");
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("on"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("on"));
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    drop.classList.remove("on");
    const file = e.dataTransfer.files[0];
    if (file) loadBlob(file, file.name.replace(/\.[^.]+$/, "").replace(/[^\w]+/g, "_"));
  });
  $("sample-rose").addEventListener("click", () => loadUrl("samples/rose-window.png", "Rose_Window", {
    shape: "circle", unit: "in", width: 6, height: 6, colors: 6, detail: 0.72, blackMax: 80,
  }));
  $("sample-hills").addEventListener("click", () => loadUrl("samples/sunny-hills.png", "Sunny_Hills", {
    shape: "rect", unit: "in", width: 7, height: 5, colors: 5, detail: 0.68, blackMax: 90,
  }));
  $("shapes").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.shape = b.dataset.shape;
    syncControls();
    schedule();
  });
  $("units").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.dataset.unit === state.unit) return;
    const next = b.dataset.unit;
    if (next === "mm") {
      state.width = Math.round(state.width * MM);
      state.height = Math.round(state.height * MM);
    } else {
      state.width = Math.round((state.width / MM) * 10) / 10;
      state.height = Math.round((state.height / MM) * 10) / 10;
    }
    state.unit = next;
    syncControls();
  });
  $("width").addEventListener("change", () => { state.width = Number($("width").value); schedule(); });
  $("height").addEventListener("change", () => { state.height = Number($("height").value); schedule(); });
  $("border").addEventListener("input", () => {
    state.border = Number($("border").value);
    $("border-val").textContent = `${state.border} mm`;
    schedule();
  });
  $("loop").addEventListener("change", () => { state.loop = $("loop").checked; schedule(); });
  $("colors").addEventListener("input", () => {
    state.colors = Number($("colors").value);
    $("colors-val").textContent = String(state.colors);
    schedule();
  });
  $("detail").addEventListener("input", () => {
    state.detail = Number($("detail").value);
    $("detail-val").textContent = state.detail < 0.35 ? "Bolder" : state.detail > 0.7 ? "Finer" : "Balanced";
    schedule();
  });
  $("black").addEventListener("input", () => {
    state.blackMax = Number($("black").value);
    $("black-val").textContent = String(state.blackMax);
    schedule();
  });
  $("lead-btn").addEventListener("click", () => openPicker({ kind: "lead" }));
  $("picker-close").addEventListener("click", () => $("picker").close());
  $("custom-use").addEventListener("click", () => {
    chooseFilament(asFilament({
      id: `custom-${normalizeHex($("custom-hex").value)}`,
      name: "Custom",
      hex: $("custom-hex").value,
      finish: $("custom-finish").value,
      brand: "",
    }, "custom"));
  });
  $("open-mine").addEventListener("click", () => { renderMine(); $("mine").showModal(); });
  $("mine-close").addEventListener("click", () => $("mine").close());
  $("mine-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const fil = asFilament({
      id: state.editing || newMineId(),
      brand: $("mine-brand").value,
      name: $("mine-name").value,
      hex: $("mine-hex").value,
      finish: $("mine-finish").value,
      td: $("mine-td").value,
    }, "mine");
    if (state.editing) state.mine = state.mine.map((f) => (f.id === state.editing ? fil : f));
    else state.mine.push(fil);
    state.editing = null;
    $("mine-form").querySelector("button[type=submit]").textContent = "Add";
    $("mine-name").value = "";
    saveMine(state.mine);
    renderMine();
  });
  $("mine-export").addEventListener("click", () => {
    const blob = new Blob([exportMineJson(state.mine)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "my-filaments.json";
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $("mine-import").addEventListener("change", async () => {
    const file = $("mine-import").files[0];
    if (!file) return;
    try {
      const list = parseMineJson(await file.text());
      state.mine = list;
      saveMine(state.mine);
      renderMine();
      setStatus(`Imported ${list.length} filament${list.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setStatus(err.message || "Could not read that JSON file.");
    }
  });
  $("tab-room").addEventListener("click", () => {
    state.mode = "room";
    $("tab-room").classList.add("on");
    $("tab-map").classList.remove("on");
    paint();
  });
  $("tab-map").addEventListener("click", () => {
    state.mode = "map";
    $("tab-map").classList.add("on");
    $("tab-room").classList.remove("on");
    paint();
  });
  $("download").addEventListener("click", download);
  $("find-profiles").addEventListener("click", () => {
    const g = state.groups[0];
    const q = g ? g.hex : "translucent PLA";
    $("find-profiles").href = profilesSearchUrl(q);
  });
}

async function boot() {
  wire();
  syncControls();
  renderGroups();
  try {
    state.wasm = await Module();
    state.wasm.setup();
  } catch (err) {
    setStatus("Could not start the geometry engine. Serve this folder over http, not as a file.");
    console.error(err);
    return;
  }
  setStatus("Loading the rose window sample…");
  try {
    await loadUrl("samples/rose-window.png", "Rose_Window", {
      shape: "circle", unit: "in", width: 6, height: 6, colors: 6, detail: 0.72, blackMax: 80,
    });
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    setStatus((err && err.message) || "Studio is ready. Upload a picture to begin.");
  }
}

boot();
