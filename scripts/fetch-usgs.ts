// Downloads the official USGS ShakeMap grid.xml files for the 6 February 2023
// Kahramanmaraş earthquake sequence into data/usgs/ (git-ignored: ~40 MB).
//   us6000jllz — M7.8 Pazarcık, 2023-02-06 01:17:34 UTC
//   us6000jlqa — M7.5 Elbistan, 2023-02-06 10:24:48 UTC
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "data", "usgs");
export const EVENTS = ["us6000jllz", "us6000jlqa"] as const;

async function main() {
  mkdirSync(OUT, { recursive: true });
  for (const id of EVENTS) {
    const target = join(OUT, `${id}-grid.xml`);
    if (existsSync(target)) {
      console.log(`✓ ${id} already present`);
      continue;
    }
    const detail = await (
      await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?eventid=${id}&format=geojson`)
    ).json();
    const shakemaps = detail.properties.products.shakemap as Array<{ preferredWeight: number; contents: Record<string, { url: string }> }>;
    const sm = [...shakemaps].sort((a, b) => b.preferredWeight - a.preferredWeight)[0];
    const url = sm.contents["download/grid.xml"].url;
    console.log(`↓ ${id}: ${url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`USGS download failed: ${res.status}`);
    writeFileSync(target, Buffer.from(await res.arrayBuffer()));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
