import { encodeFunctionData, parseEventLogs } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { POOL_ADDRESS } from "@/lib/config";
import {
  decodeRevert,
  jsonError,
  newEventId,
  pwaveDigest,
  quorumSigs,
  sendTx,
  serialized,
} from "@/lib/server/chain";
import { parseDemoCell, readJson } from "@/lib/server/validate";

/** POST { cell: h3, durationSec?: number } → reportPWaveFreeze signed by oracle2 + oracle3. */
// Two sequential txs + RPC retries stay well under this.
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = await readJson(req);
  const cell = parseDemoCell(body.cell);
  if (!cell) return jsonError("cell must be one of the Kayseri demo H3 cells");
  const duration = BigInt(Math.min(Math.max(Number(body.durationSec ?? 60) || 60, 10), 600));

  try {
    return await serialized(async () => {
      const eventId = newEventId();
      const sigs = await quorumSigs(pwaveDigest(eventId, [cell.id], duration), 1, 2);
      const data = encodeFunctionData({
        abi: ArtciPoolAbi,
        functionName: "reportPWaveFreeze",
        args: [eventId, [cell.id], duration, sigs],
      });
      const { result, receipt } = await sendTx(`reportPWaveFreeze ${cell.h3}`, POOL_ADDRESS, data);
      const ev = parseEventLogs({ abi: ArtciPoolAbi, logs: receipt.logs, eventName: "PWaveFrozen" })[0];
      const freezeUntil = ev ? ev.args.until : 0n;
      return Response.json({
        ok: true,
        tx: result,
        eventId: eventId.toString(),
        signers: ["oracle2", "oracle3"],
        durationSec: Number(duration),
        freezeUntil: Number(freezeUntil),
      });
    });
  } catch (e) {
    return jsonError(decodeRevert(e), 500);
  }
}
