// Copies the ABIs of the deployed contracts from Foundry artifacts (contracts/out) into scripts/abi/.
// Run `forge build` in contracts/ first.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "scripts", "abi");
mkdirSync(OUT, { recursive: true });
for (const name of ["ArtciPool", "ArtciNaiveBenchmark"]) {
  const art = JSON.parse(readFileSync(join(ROOT, "contracts", "out", `${name}.sol`, `${name}.json`), "utf8"));
  writeFileSync(join(OUT, `${name}.ts`), `export const ${name}Abi = ${JSON.stringify(art.abi, null, 2)} as const;\n`);
  console.log(`✓ abi/${name}.ts`);
}
