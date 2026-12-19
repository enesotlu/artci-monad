import "server-only";
import { KAYSERI_CELLS, h3ToId } from "@/lib/config";

/** The server wallet only acts on the 19 Kayseri demo cells (limits what a public endpoint can spend). */
export function parseDemoCell(v: unknown): { h3: string; id: bigint } | null {
  if (typeof v !== "string" || !KAYSERI_CELLS.includes(v)) return null;
  return { h3: v, id: h3ToId(v) };
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}
