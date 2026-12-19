// Parses the real USGS ShakeMap grids of the 6 February 2023 earthquakes into H3 resolution-5
// cells and writes web/public/data/feb6-shakemap.json.
//
// Method (no synthetic data):
//   * every grid point (≈0.0083° spacing) is mapped to its H3 res-5 cell (h3-js latLngToCell);
//   * a cell's MMI = the maximum grid-point MMI inside it, taken over both events (M7.8 + M7.5);
//   * the integer intensity class sent on-chain is Math.round(mmi) (USGS colour bins: VII = 6.5–7.5).
// Input: data/usgs/*-grid.xml (run `npm run fetch-usgs`), or a single grid.xml in the repo root or data/.
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { latLngToCell, cellToLatLng, gridDisk, getHexagonAreaAvg, UNITS } from "h3-js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "web", "public", "data", "feb6-shakemap.json");
export const H3_RES = 5;

// City centres (lat, lng). Province stats use the city-centre cell and a k=3 ring (~30 km).
export const PROVINCES: Array<{ name: string; lat: number; lng: number }> = [
  { name: "Kahramanmaraş", lat: 37.5858, lng: 36.9371 },
  { name: "Hatay", lat: 36.2021, lng: 36.16 },
  { name: "Gaziantep", lat: 37.0662, lng: 37.3833 },
  { name: "Adıyaman", lat: 37.7648, lng: 38.2786 },
  { name: "Malatya", lat: 38.3552, lng: 38.3095 },
  { name: "Adana", lat: 37.0, lng: 35.3213 },
  { name: "Osmaniye", lat: 37.0742, lng: 36.2478 },
  { name: "Şanlıurfa", lat: 37.1591, lng: 38.7969 },
  { name: "Diyarbakır", lat: 37.9144, lng: 40.2306 },
  { name: "Kilis", lat: 36.7184, lng: 37.1212 },
  { name: "Elazığ", lat: 38.681, lng: 39.2264 },
  { name: "Kayseri", lat: 38.7205, lng: 35.4826 },
];

type EventMeta = {
  id: string;
  magnitude: number;
  depthKm: number;
  lat: number;
  lng: number;
  timeUtc: string;
  description: string;
  shakemapVersion: string;
  processTimestamp: string;
  gridPoints: number;
  url: string;
};

function findGrids(): string[] {
  const dir = join(ROOT, "data", "usgs");
  const files: string[] = [];
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) if (f.endsWith("grid.xml")) files.push(join(dir, f));
  }
  for (const p of [join(ROOT, "grid.xml"), join(ROOT, "data", "grid.xml")]) if (existsSync(p)) files.push(p);
  return files;
}

function parseGrid(path: string, perCell: Map<string, { mmi: number; byEvent: Record<string, number> }>): EventMeta {
  const xml = readFileSync(path, "utf8");
  const start = xml.indexOf("<grid_data>");
  const end = xml.indexOf("</grid_data>");
  if (start < 0 || end < 0) throw new Error(`${path}: no <grid_data>`);

  // Header (everything except the large numeric block) is parsed as XML.
  const header = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "" }).parse(
    xml.slice(0, start) + xml.slice(end + "</grid_data>".length),
  ).shakemap_grid;
  const ev = header.event;
  const fields: Array<{ index: string; name: string }> = header.grid_field;
  const col = (n: string) => Number(fields.find((f) => f.name === n)!.index) - 1;
  const iLon = col("LON");
  const iLat = col("LAT");
  const iMmi = col("MMI");
  const id: string = ev.event_id;

  let points = 0;
  const body = xml.slice(start + "<grid_data>".length, end);
  for (const line of body.split("\n")) {
    if (!line) continue;
    const parts = line.trim().split(/\s+/);
    if (parts.length <= iMmi) continue;
    const lon = Number(parts[iLon]);
    const lat = Number(parts[iLat]);
    const mmi = Number(parts[iMmi]);
    points++;
    const cell = latLngToCell(lat, lon, H3_RES);
    const rec = perCell.get(cell) ?? { mmi: 0, byEvent: {} };
    rec.byEvent[id] = Math.max(rec.byEvent[id] ?? 0, mmi);
    rec.mmi = Math.max(rec.mmi, mmi);
    perCell.set(cell, rec);
  }

  return {
    id,
    magnitude: Number(ev.magnitude),
    depthKm: Number(ev.depth),
    lat: Number(ev.lat),
    lng: Number(ev.lon),
    timeUtc: `${ev.event_timestamp}Z`,
    description: ev.event_description,
    shakemapVersion: String(header.shakemap_version),
    processTimestamp: String(header.process_timestamp),
    gridPoints: points,
    url: `https://earthquake.usgs.gov/earthquakes/eventpage/${id}/shakemap`,
  };
}

const round1 = (x: number) => Math.round(x * 10) / 10;

function main() {
  const grids = findGrids();
  if (grids.length === 0) {
    console.error("No USGS grid.xml found. Run `npm run fetch-usgs` first (downloads official USGS ShakeMap grids).");
    process.exit(1);
  }

  const perCell = new Map<string, { mmi: number; byEvent: Record<string, number> }>();
  const events = grids.map((g) => {
    const meta = parseGrid(g, perCell);
    console.log(`✓ ${meta.id} M${meta.magnitude} — ${meta.gridPoints.toLocaleString()} grid points`);
    return meta;
  });

  const cells = [...perCell.entries()]
    .map(([h3, r]) => {
      const [lat, lng] = cellToLatLng(h3);
      return {
        h3,
        cellId: BigInt(`0x${h3}`).toString(), // uint64 used on-chain
        lat: Number(lat.toFixed(4)),
        lng: Number(lng.toFixed(4)),
        mmi: round1(r.mmi),
        mmiClass: Math.round(r.mmi),
        mmiByEvent: Object.fromEntries(Object.entries(r.byEvent).map(([k, v]) => [k, round1(v)])),
      };
    })
    .sort((a, b) => b.mmi - a.mmi);

  const byH3 = new Map(cells.map((c) => [c.h3, c]));
  const provinces = PROVINCES.map((p) => {
    const center = latLngToCell(p.lat, p.lng, H3_RES);
    const ring = gridDisk(center, 3).map((h) => byH3.get(h)).filter((c): c is (typeof cells)[number] => !!c);
    const c = byH3.get(center);
    return {
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      centerCell: center,
      centerCellId: BigInt(`0x${center}`).toString(),
      centerMmi: c ? c.mmi : null,
      centerMmiClass: c ? c.mmiClass : null,
      maxMmiWithin30km: ring.length ? Math.max(...ring.map((x) => x.mmi)) : null,
      inGrid: !!c,
    };
  });

  const count = (min: number) => cells.filter((c) => c.mmiClass >= min).length;
  const out = {
    source: {
      provider: "USGS ShakeMap (earthquake.usgs.gov)",
      events,
      h3Resolution: H3_RES,
      h3CellAreaKm2: Math.round(getHexagonAreaAvg(H3_RES, UNITS.km2)),
      method:
        "Each ShakeMap grid point mapped to an H3 res-5 cell; cell MMI = max grid-point MMI over both events; on-chain class = round(MMI).",
      generatedAt: new Date().toISOString(),
    },
    summary: {
      cells: cells.length,
      cellsMmi7Plus: count(7),
      cellsMmi6: cells.filter((c) => c.mmiClass === 6).length,
      cellsMmi8Plus: count(8),
      cellsMmi9Plus: count(9),
      maxMmi: cells[0]?.mmi ?? null,
    },
    provinces,
    cells,
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(out));
  console.log(`→ ${OUT}`);
  console.log(JSON.stringify(out.summary));
  console.table(provinces.map((p) => ({ il: p.name, merkezMMI: p.centerMmi, sinif: p.centerMmiClass, max30km: p.maxMmiWithin30km })));
}

main();
