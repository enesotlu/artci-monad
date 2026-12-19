import { encodeFunctionData, formatEther, parseEther, parseEventLogs } from "viem";
import { ArtciPoolAbi } from "@/lib/abi/ArtciPool";
import { DEMO_PREMIUM_MON, POOL_ADDRESS, SYBIL_SECOND_WALLET } from "@/lib/config";
import { decodeRevert, getCtx, jsonError, sendTx, serialized } from "@/lib/server/chain";
import { identityHashFor, parseCitizen } from "@/lib/server/identity";
import { parseDemoCell, readJson } from "@/lib/server/validate";

/**
 * POST { cell: h3, action: "buy" | "frontrun" | "sybil", citizen: demo KYC id }
 *  - buy:      real buyPolicy(cell, identityHash) with 0.01 MON from the server demo wallet.
 *  - frontrun: the same purchase attempted while the cell is frozen → REVERT CellFrozen on-chain.
 *  - sybil:    the SAME identity insured through a second wallet (buyPolicyFor) for more cover than
 *              its remaining cap → REVERT IdentityCapExceeded on-chain.
 * Expected reverts are read with eth_call first, then broadcast with a fixed gas limit so the REVERT
 * itself is recorded on-chain (only gas is spent; the premium is never taken).
 */
export const maxDuration = 30;

export async function POST(req: Request) {
  const body = await readJson(req);
  const cell = parseDemoCell(body.cell);
  if (!cell) return jsonError("cell must be one of the Kayseri demo H3 cells");
  const action = body.action === "frontrun" || body.action === "sybil" ? body.action : "buy";
  const citizen = parseCitizen(body.citizen);
  const identityHash = identityHashFor(citizen.id);

  try {
    return await serialized(async () => {
      const { pub, deployer } = getCtx();

      if (action === "sybil") {
        const [ledger, cap, mult] = (await pub.multicall({
          allowFailure: false,
          contracts: [
            { address: POOL_ADDRESS, abi: ArtciPoolAbi, functionName: "identityLedger", args: [identityHash] },
            { address: POOL_ADDRESS, abi: ArtciPoolAbi, functionName: "maxExposurePerIdentity" },
            { address: POOL_ADDRESS, abi: ArtciPoolAbi, functionName: "multiplierForCell", args: [cell.id] },
          ],
        })) as [readonly [bigint, bigint], bigint, bigint];
        // Premium whose cover overshoots the identity's remaining room by 0.001 MON × multiplier.
        const room = cap > ledger[0] ? cap - ledger[0] : 0n;
        const value = room / mult + parseEther("0.001");
        const data = encodeFunctionData({
          abi: ArtciPoolAbi,
          functionName: "buyPolicyFor",
          args: [cell.id, SYBIL_SECOND_WALLET, "0x0000000000000000000000000000000000000000", identityHash],
        });
        let reason: string | null = null;
        try {
          await pub.call({ account: deployer, to: POOL_ADDRESS, data, value });
        } catch (e) {
          reason = decodeRevert(e);
        }
        if (!reason?.startsWith("IdentityCapExceeded")) {
          return jsonError(
            reason ? `Sybil denemesi başka bir kurala takıldı: ${reason}` : "Beklenmedik: alım geçecekti, gönderilmedi.",
            409,
          );
        }
        const { result } = await sendTx(`sybil buyPolicyFor ${cell.h3}`, POOL_ADDRESS, data, value, 150_000n);
        result.revertReason = reason;
        return Response.json({
          ok: true,
          action,
          tx: result,
          reason,
          citizen: citizen.id,
          identityHash,
          secondWallet: SYBIL_SECOND_WALLET,
          attemptedPremiumMon: formatEther(value),
          attemptedCoverMon: formatEther(value * mult),
          identityExposureMon: formatEther(ledger[0]),
          capMon: formatEther(cap),
        });
      }

      const value = parseEther(DEMO_PREMIUM_MON);
      const data = encodeFunctionData({ abi: ArtciPoolAbi, functionName: "buyPolicy", args: [cell.id, identityHash] });

      if (action === "buy") {
        const { result, receipt } = await sendTx(`buyPolicy ${cell.h3}`, POOL_ADDRESS, data, value);
        const ev = parseEventLogs({ abi: ArtciPoolAbi, logs: receipt.logs, eventName: "PolicyPurchased" })[0];
        return Response.json({
          ok: true,
          action,
          tx: result,
          holder: deployer.address,
          citizen: citizen.id,
          identityHash,
          premiumMon: DEMO_PREMIUM_MON,
          policyIndex: ev ? Number(ev.args.policyIndex) : null,
          payoutMon: ev ? formatEther(ev.args.payoutAmount) : null,
          multiplier: ev ? Number(ev.args.multiplier) : null,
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
      const { result } = await sendTx(`front-run buyPolicy ${cell.h3}`, POOL_ADDRESS, data, value, 100_000n);
      result.revertReason = reason;
      return Response.json({ ok: true, action, tx: result, reverted: result.status === "reverted", reason });
    });
  } catch (e) {
    return jsonError(decodeRevert(e), 500);
  }
}
