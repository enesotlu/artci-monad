import { encodeFunctionData, formatEther, parseEther, parseEventLogs } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { DEMO_PREMIUM_MON, POOL_ADDRESS } from "@/lib/config";
import { decodeRevert, getCtx, jsonError, sendTx, serialized } from "@/lib/server/chain";
import { parseDemoCell, readJson } from "@/lib/server/validate";

/**
 * POST { cell: h3, action: "buy" | "frontrun" }
 *  - buy:      real buyPolicy(cell) with 0.01 MON from the server demo wallet.
 *  - frontrun: the same purchase attempted while the cell is frozen. The revert reason is read with
 *              eth_call, then the tx is broadcast with a fixed gas limit so the REVERT is on-chain.
 */
// Two sequential txs + RPC retries stay well under this.
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = await readJson(req);
  const cell = parseDemoCell(body.cell);
  if (!cell) return jsonError("cell must be one of the Kayseri demo H3 cells");
  const action = body.action === "frontrun" ? "frontrun" : "buy";
  const value = parseEther(DEMO_PREMIUM_MON);
  const data = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "buyPolicy", args: [cell.id] });

  try {
    return await serialized(async () => {
      const { pub, deployer } = getCtx();
      if (action === "buy") {
        const { result, receipt } = await sendTx(`buyPolicy ${cell.h3}`, POOL_ADDRESS, data, value);
        const ev = parseEventLogs({ abi: ArtciPoolAbi, logs: receipt.logs, eventName: "PolicyPurchased" })[0];
        return Response.json({
          ok: true,
          action,
          tx: result,
          holder: deployer.address,
          premiumMon: DEMO_PREMIUM_MON,
          policyIndex: ev ? Number(ev.args.policyIndex) : null,
          payoutMon: ev ? formatEther(ev.args.payoutAmount) : null,
        });
      }

      // Front-run attempt: must be frozen, otherwise this would just be a normal purchase.
      let reason: string | null = null;
      try {
        await pub.call({ account: deployer, to: POOL_ADDRESS, data, value });
      } catch (e) {
        reason = decodeRevert(e);
      }
      if (!reason) {
        return jsonError("Hücre şu an kilitli değil — önce P-dalgası kilidini tetikleyin.", 409);
      }
      const { result } = await sendTx(`front-run buyPolicy ${cell.h3}`, POOL_ADDRESS, data, value, 80_000n);
      result.revertReason = reason;
      return Response.json({ ok: true, action, tx: result, reverted: result.status === "reverted", reason });
    });
  } catch (e) {
    return jsonError(decodeRevert(e), 500);
  }
}
