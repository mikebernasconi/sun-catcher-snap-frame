/** Generic PLA colors (original names, not a copy of any filament database)
 * plus the browser-saved "My filaments" list. */

import { hexRgb, labDist, srgbToLab } from "./geom.js";

export const STORAGE_KEY = "suncatcher-studio-filaments-v1";

export const PROFILES_HOME = "https://3dfilamentprofiles.com/";
export const PROFILES_TERMS = "https://3dfilamentprofiles.com/terms";
export const PROFILES_API_DOCS = "https://3dfilamentprofiles.com/docs/api";

/** Opens the site's own search. Their licensed API does not send CORS headers,
 * so a page cannot query it. The user pastes hex / TD / name back into My filaments. */
export function profilesSearchUrl(query) {
  const q = encodeURIComponent(String(query || "").trim());
  return `https://3dfilamentprofiles.com/filaments?search=${q}`;
}

const T = "translucent";
const S = "solid";

/** Common translucent and solid PLA colors a single-nozzle printer is likely to have.
 * Hex values are generic swatches for preview and for the 3MF display color. */
export const GENERIC = [
  { id: "t-clear", name: "Clear", finish: T, hex: "#E7F2F6", td: 40 },
  { id: "t-white", name: "Natural white", finish: T, hex: "#F4EFE4", td: 8 },
  { id: "t-yellow", name: "Yellow", finish: T, hex: "#F0D15A", td: 14 },
  { id: "t-orange", name: "Orange", finish: T, hex: "#F08A2A", td: 12 },
  { id: "t-red", name: "Red", finish: T, hex: "#D62828", td: 10 },
  { id: "t-pink", name: "Pink", finish: T, hex: "#F2A3C0", td: 12 },
  { id: "t-green", name: "Green", finish: T, hex: "#3E9B55", td: 11 },
  { id: "t-teal", name: "Teal", finish: T, hex: "#1F9A96", td: 11 },
  { id: "t-blue", name: "Blue", finish: T, hex: "#2F6FE0", td: 12 },
  { id: "t-ice", name: "Ice blue", finish: T, hex: "#B7D0EA", td: 16 },
  { id: "t-purple", name: "Purple", finish: T, hex: "#7A4EBF", td: 9 },
  { id: "t-amber", name: "Amber", finish: T, hex: "#E0A04A", td: 13 },
  { id: "s-black", name: "Black", finish: S, hex: "#1C1C1C" },
  { id: "s-white", name: "White", finish: S, hex: "#F5F5F2" },
  { id: "s-gray", name: "Gray", finish: S, hex: "#8B8F96" },
  { id: "s-red", name: "Red", finish: S, hex: "#C4232C" },
  { id: "s-orange", name: "Orange", finish: S, hex: "#E25B1A" },
  { id: "s-yellow", name: "Yellow", finish: S, hex: "#E6C229" },
  { id: "s-green", name: "Green", finish: S, hex: "#2E7D32" },
  { id: "s-teal", name: "Teal", finish: S, hex: "#0F766E" },
  { id: "s-blue", name: "Blue", finish: S, hex: "#1D4E89" },
  { id: "s-purple", name: "Purple", finish: S, hex: "#5B2A86" },
  { id: "s-pink", name: "Pink", finish: S, hex: "#D4537E" },
  { id: "s-brown", name: "Brown", finish: S, hex: "#6B4423" },
];

export function genericById(id) {
  return GENERIC.find((g) => g.id === id) || null;
}

export function asFilament(entry, source) {
  const hex = normalizeHex(entry.hex);
  return {
    id: entry.id || `${source}-${hex}-${entry.name}`,
    source,
    brand: (entry.brand || (source === "generic" ? "Generic PLA" : "")).trim(),
    name: (entry.name || "Color").trim(),
    hex,
    finish: entry.finish === "solid" ? "solid" : "translucent",
    td: entry.td == null || entry.td === "" || Number.isNaN(Number(entry.td)) ? null : Number(entry.td),
  };
}

export function normalizeHex(hex) {
  let h = String(hex || "").trim().replace("#", "");
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return "#888888";
  return `#${h.toUpperCase()}`;
}

export function filamentLabel(f) {
  if (!f) return "Unassigned";
  const brand = f.brand && f.brand !== "Generic PLA" ? `${f.brand} ` : "";
  const finish = f.finish === "solid" ? "solid" : "translucent";
  return `${brand}${f.name} (${finish})`;
}

export function nearestGeneric(rgb, prefer = "translucent") {
  const lab = srgbToLab(rgb[0], rgb[1], rgb[2]);
  let best = null;
  let bestAny = null;
  for (const g of GENERIC) {
    const c = hexRgb(g.hex);
    const d = labDist(lab, srgbToLab(c[0], c[1], c[2]));
    if (!bestAny || d < bestAny.d) bestAny = { g, d };
    if (g.finish === prefer && (!best || d < best.d)) best = { g, d };
  }
  if (best && bestAny && best.d > bestAny.d + 14) return asFilament(bestAny.g, "generic");
  return asFilament((best || bestAny).g, "generic");
}

export function defaultLead() {
  return asFilament(genericById("s-black"), "generic");
}

export function loadMine() {
  try {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : data.filaments || [];
    return list.map((e) => asFilament({ ...e, id: e.id || undefined }, "mine")).filter((e) => e.name);
  } catch {
    return [];
  }
}

export function saveMine(list) {
  const filaments = list.map((f) => ({
    id: f.id,
    brand: f.brand || "",
    name: f.name,
    hex: normalizeHex(f.hex),
    finish: f.finish === "solid" ? "solid" : "translucent",
    td: f.td == null || f.td === "" ? null : Number(f.td),
  }));
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, filaments }, null, 2));
  return filaments;
}

export function exportMineJson(list) {
  const filaments = list.map((f) => ({
    id: f.id,
    brand: f.brand || "",
    name: f.name,
    hex: normalizeHex(f.hex),
    finish: f.finish === "solid" ? "solid" : "translucent",
    td: f.td == null || f.td === "" ? null : Number(f.td),
  }));
  return JSON.stringify({ version: 1, filaments }, null, 2);
}

export function parseMineJson(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data.filaments;
  if (!Array.isArray(list)) throw new Error("JSON should be a list of filaments, or { filaments: [...] }.");
  return list.map((e, i) =>
    asFilament(
      {
        id: e.id || `mine-${Date.now().toString(36)}-${i}`,
        brand: e.brand || "",
        name: e.name || e.color || "Color",
        hex: e.hex || e.colorHex || "#CCCCCC",
        finish: e.finish || (String(e.type || "").toLowerCase().includes("solid") ? "solid" : "translucent"),
        td: e.td ?? e.td_mm ?? null,
      },
      "mine",
    ),
  );
}

export function newMineId() {
  return `mine-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
