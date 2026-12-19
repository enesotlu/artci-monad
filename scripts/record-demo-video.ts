/**
 * ARTÇI · 90-second jury demo, recorded from the LIVE site with REAL Monad Testnet transactions.
 *
 *   cd scripts && npx tsx record-demo-video.ts            # → ../demo/artci-demo-90s.mp4
 *   DEMO_URL=http://localhost:3210 npx tsx record-demo-video.ts
 *
 * How it works
 *  - System Chrome (playwright-core, channel "chrome"), 1920×1080 viewport, headless.
 *  - Frames come from the Chrome DevTools screencast (JPEG q90) with wall-clock timestamps, so text stays
 *    sharp (Playwright's built-in recorder is ~1 Mbit/s VP8 and blurs small text at 1080p).
 *  - Every scene is a list of KEEP segments. Network waits (RPC latency) are cut down to ≤ 0.8 s of the
 *    spinner; nothing is ever sped up. The closing scene absorbs the remainder so the cut lands on
 *    TARGET_SEC exactly (86–90 s). ffmpeg (ffmpeg-static) assembles a constant 30 fps H.264 MP4.
 *  - Scene captions are a DOM overlay injected with addInitScript; the map's height is reduced for the
 *    video only, so the caption band never covers the map or the buttons.
 *  - Every action is verified: the expected on-chain outcome (success / REVERT CellFrozen /
 *    REVERT IdentityCapExceeded) must appear, or the run aborts. Tx hashes go to demo/demo-run.json.
 */
import { chromium, type Locator } from "playwright-core";
import ffmpegPath from "ffmpeg-static";
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const URL_ = process.env.DEMO_URL ?? "https://artci-monad.vercel.app";
const TARGET_SEC = Number(process.env.DEMO_TARGET_SEC ?? 88);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "demo");
const FRAMES = join(OUT_DIR, "frames");
const OUT_MP4 = join(OUT_DIR, "artci-demo-site.mp4"); // final 88 s video: insert-explorer.ts
const SPINNER_KEEP = 0.8;
const EXPLORER_SEC = 7; // MonadVision payout clip, inserted by insert-explorer.ts // seconds of "sending…" kept per action; the rest of the RPC wait is cut

const BANNERS = [
  // Sources: SBB "2023 Kahramanmaraş ve Hatay Depremleri Raporu" (11 il nüfusu 14.013.000);
  // DASK 6 Şubat basın bülteni (~39 milyar TL tazminat, yaklaşık altı ayda). See README "Kaynaklar".
  "ARTÇI · DASK evinizi öder, ARTÇI ilk 72 saatinizi öder · 6 Şubat: 11 ilde 14M nüfus (SBB) · DASK 39 milyar TL'yi ~6 ayda ödedi",
  "KVKK Uyumlu KYC Hash (keccak256+salt) · 2-of-3 Oracle · Monad 302ms Front-Run Kilidi",
  "Neden Monad? 6 Şubat USGS (1.239 H3) · MIP-8 ile %44 Alım / %34,85 Ödeme / %42,8 Toplam Gas Tasarrufu",
  "Devlet/MASAK Denetim Defteri (CSV/JSON) · %98 LP Reel Getiri · %2 Protokol Geliri · STK %0",
  "Ownerless · 35/35 Foundry Test · Sourcify exact_match · Testnet Prototipi (artci-monad.vercel.app)",
];

// ── Overlay: caption band, cursor, click ripple, highlight ring (video only) ──────────────────────
const OVERLAY = `
(() => {
  const css = \`
    #artci-band{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483646;
      display:flex;align-items:center;gap:14px;max-width:1700px;padding:12px 22px 12px 12px;border-radius:16px;
      background:rgba(7,9,13,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
      border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 40px -12px rgba(0,0,0,.7);
      font:500 19px/1.25 var(--font-geist-sans),system-ui,sans-serif;color:#f3f6fa;white-space:nowrap;
      transition:opacity .35s ease}
    #artci-band .n{display:inline-flex;align-items:center;justify-content:center;min-width:46px;height:30px;border-radius:10px;
      background:linear-gradient(135deg,#8b7bff,#4ee6ff);color:#07090d;font-weight:800;font-size:15px}
    #artci-band.swap{opacity:.15}
    #artci-cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
      z-index:2147483647;pointer-events:none;background:rgba(255,255,255,.92);border:2px solid #07090d;
      box-shadow:0 0 0 4px rgba(139,123,255,.35);transition:transform .12s ease}
    #artci-cursor.down{transform:scale(.7)}
    .artci-ripple{position:fixed;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;pointer-events:none;
      z-index:2147483646;border:2px solid #4ee6ff;animation:artci-rip .6s ease-out forwards}
    @keyframes artci-rip{to{transform:scale(5);opacity:0}}
    .artci-hl{outline:2px solid #8b7bff !important;outline-offset:5px;border-radius:18px;
      box-shadow:0 0 0 8px rgba(139,123,255,.16),0 0 40px rgba(139,123,255,.25) !important;transition:all .3s ease}
    /* video only: leave room for the caption band under the map */
    section[class*="100vh-160px"]{height:calc(100vh - 236px) !important;min-height:0 !important}
    body{padding-bottom:92px}
  \`;
  const boot = () => {
    if (document.getElementById('artci-band')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const band = document.createElement('div'); band.id = 'artci-band';
    band.innerHTML = '<span class="n">1/5</span><span class="t"></span>';
    document.body.appendChild(band);
    const cur = document.createElement('div'); cur.id = 'artci-cursor'; document.body.appendChild(cur);
    addEventListener('mousemove', e => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', e => {
      cur.classList.add('down');
      const r = document.createElement('div'); r.className = 'artci-ripple';
      r.style.left = e.clientX + 'px'; r.style.top = e.clientY + 'px';
      document.body.appendChild(r); setTimeout(() => r.remove(), 700);
    }, true);
    addEventListener('mouseup', () => cur.classList.remove('down'), true);
    window.__band = (n, total, text) => {
      band.classList.add('swap');
      setTimeout(() => { band.querySelector('.n').textContent = n + '/' + total; band.querySelector('.t').textContent = text;
        band.classList.remove('swap'); }, 180);
    };
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot); else boot();
})();
`;

type Seg = [number, number];
const now = () => Date.now() / 1000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!ffmpegPath) throw new Error("ffmpeg-static binary not found");
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });

  // Pick a fresh Kayseri demo cell from live chain state: medium tier (5x), not locked, no Omori window,
  // no open policies — so the buy shows 5x and the payout settles exactly our policy.
  const st = await (await fetch(`${URL_}/api/pool/state`, { cache: "no-store" })).json();
  if (!st.ok) throw new Error(`pool state: ${st.error}`);
  const nowSec = st.blockTimestamp as number;
  const kayseri = Object.keys(st.cells).slice(0, 19);
  const fresh = kayseri.filter((h) => {
    const c = st.cells[h];
    return c.riskTier === 0 && c.freezeUntil < nowSec && c.aftershockUntil < nowSec && c.policyCount === c.nextSettleIndex;
  });
  if (!fresh.length) throw new Error("no fresh Kayseri cell available (all locked or in Omori window)");
  const target = fresh.find((h) => h !== kayseri[0]) ?? fresh[0];
  const citizenA = st.identity.citizens[0];
  console.log(`target cell ${target} · ${fresh.length} fresh · citizen A exposure ${citizenA.exposureMon} / cap ${st.identity.capMon}`);
  if (Number(citizenA.exposureMon) + 0.05 >= Number(st.identity.capMon)) throw new Error("citizen A too close to the Sybil cap");

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, acceptDownloads: true, locale: "tr-TR" });
  await ctx.addInitScript(OVERLAY);
  const page = await ctx.newPage();

  // Proof log: every API response of the run.
  const proofs: { at: string; route: string; body: unknown }[] = [];
  page.on("response", async (r) => {
    const u = new URL(r.url());
    if (r.request().method() === "POST" && u.pathname.startsWith("/api/")) {
      try {
        proofs.push({ at: new Date().toISOString(), route: u.pathname, body: await r.json() });
      } catch {}
    }
  });

  // Screencast capture.
  const frames: { ts: number; file: string }[] = [];
  const cdp = await ctx.newCDPSession(page);
  cdp.on("Page.screencastFrame", async (f) => {
    const file = join(FRAMES, `${String(frames.length).padStart(6, "0")}.jpg`);
    writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ ts: f.metadata.timestamp ?? now(), file });
    cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });

  const segs: Seg[] = [];
  const keep = async (fn: () => Promise<unknown>) => {
    const a = now();
    await fn();
    segs.push([a, now()]);
  };
  const hold = (ms: number) => keep(() => sleep(ms));
  // Scene budgets (kept seconds, before the explorer insert): 0:00–0:13, 0:13–0:38, 0:38–0:53, 0:53–1:10, closing.
  const SCENES = [13, 25, 15, 17]; // + EXPLORER_SEC inserted after the payout = 0:13–0:45
  let sceneFrom = 0;
  const kept = (from = 0) => segs.slice(from).reduce((x, [a, b]) => x + (b - a), 0);
  const endScene = async (n: number) => {
    const d = kept(sceneFrom);
    const budget = SCENES[n - 1];
    if (d < budget) await hold((budget - d) * 1000); // hold the scene's final state
    else if (d > budget + 0.5) console.warn(`  scene ${n} over budget: ${d.toFixed(2)} s > ${budget} s`);
    console.log(`  scene ${n}: ${kept(sceneFrom).toFixed(2)} s (ends at ${kept().toFixed(2)} s)`);
    sceneFrom = segs.length;
  };
  const band = (n: number, text = BANNERS[n - 1]) => page.evaluate(([i, t]) => (window as unknown as { __band: (a: number, b: number, c: string) => void }).__band(i as number, 5, t as string), [n, text]);
  const hl = (l: Locator, on = true) => l.evaluate((el, v) => el.classList.toggle("artci-hl", v), on).catch(() => {});
  const glide = async (l: Locator) => {
    await l.scrollIntoViewIfNeeded();
    const b = await l.boundingBox();
    if (!b) throw new Error("element not visible");
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 18 });
    await sleep(120);
  };
  const click = async (l: Locator) => {
    await glide(l);
    await page.mouse.down();
    await sleep(70);
    await page.mouse.up();
  };
  const bodyHas = (t: string) => page.evaluate((s) => document.body.innerText.includes(s), t);

  /** Click a real action button, cut the RPC wait, keep the result for `holdMs`. Verifies the outcome. */
  const act = async (btn: Locator, title: string, expect: (text: string) => boolean, holdMs: number, during?: () => Promise<void>) => {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const a = now();
      await click(btn);
      await page.waitForFunction((t) => document.body.innerText.includes(`${t} · Monad Testnet`), title, { timeout: 5000 }).catch(() => {});
      await page.waitForFunction(
        (t) => document.body.innerText.includes(`Son işlem · ${t}`) || document.body.innerText.includes(`${t} · HATA`),
        title,
        { timeout: 90_000 },
      );
      const r = now();
      const card = page.locator("section", { hasText: "Son işlem ·" }).first();
      const text = (await card.count()) ? await card.innerText() : await page.locator("body").innerText();
      if ((await bodyHas(`${title} · HATA`)) || !expect(text)) {
        console.warn(`  ${title}: attempt ${attempt} unexpected → ${text.replace(/\s+/g, " ").slice(0, 160)}`);
        if (attempt === 2) throw new Error(`${title} did not produce the expected on-chain result`);
        await sleep(2500);
        continue;
      }
      segs.push([a, Math.min(r, a + SPINNER_KEEP + 0.25)]); // approach + click + ≤0.8 s of spinner
      const b = now();
      if (during) await during();
      await sleep(Math.max(0, holdMs - (now() - b) * 1000));
      segs.push([r, now()]);
      console.log(`  ✓ ${title} · latency ${(r - a).toFixed(2)} s · ${text.replace(/\s+/g, " ").slice(0, 90)}`);
      return;
    }
  };

  // ── Load (cut) ──────────────────────────────────────────────────────────────
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  await page.goto(URL_, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.body.innerText.includes("Monad Testnet ·") && document.body.innerText.includes("KYC doğrulandı"), null, { timeout: 60_000 });
  await page.waitForFunction(() => document.querySelectorAll(".leaflet-tile-loaded").length > 6, null, { timeout: 30_000 });
  await band(1);
  await page.mouse.move(1500, 160);
  await sleep(1500); // tiles settle (cut)

  // Find the target polygon by its tooltip (hover only, cut from the video).
  const paths = await page.locator(".leaflet-overlay-pane path.leaflet-interactive").elementHandles();
  let targetPath = null as (typeof paths)[number] | null;
  for (const p of paths) {
    await p.hover();
    const tip = await page.locator(".leaflet-tooltip").last().innerText().catch(() => "");
    if (tip.includes(target)) {
      targetPath = p;
      break;
    }
  }
  if (!targetPath) throw new Error(`polygon for ${target} not found`);
  await page.mouse.move(1500, 160);
  await sleep(600);

  // ── Scene 1 · opening (13 s) ────────────────────────────────────────────────
  console.log("scene 1");
  await hold(4200);
  await keep(async () => {
    const b = await targetPath!.boundingBox();
    if (!b) throw new Error("target polygon not visible");
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 24 });
    await sleep(150);
    await page.mouse.down();
    await sleep(70);
    await page.mouse.up();
    await page.waitForFunction((h) => document.body.innerText.includes(h), target);
    await sleep(3000);
  });
  if (!(await bodyHas("Satışa açık"))) throw new Error("target cell is not open for sale");
  await keep(async () => {
    await click(page.getByRole("button", { name: "MMI VII", exact: true }));
    await sleep(2300);
  });
  await keep(() => page.mouse.move(1500, 300, { steps: 12 }).then(() => sleep(1800)));
  await endScene(1);

  // ── Scene 2 · live flow (25 s) ──────────────────────────────────────────────
  console.log("scene 2");
  await band(2);
  await hold(1600);
  const btn = (t: string) => page.locator("button", { hasText: t }).first();
  const mech = page.locator("section", { hasText: "Solvency Guard" }).last();
  const result = () => page.locator("section", { hasText: "Son işlem ·" }).first();

  await act(btn("Poliçe Al"), "Poliçe Al", (t) => t.includes("ONAYLANDI") && t.includes("5x"), 3300, async () => {
    await hl(result());
  });
  await hl(result(), false);
  // Sybil before the P-wave: a frozen cell would revert with CellFrozen first, hiding the Sybil check.
  await act(btn("Sybil dene"), "Sybil Denemesi", (t) => t.includes("REVERT") && t.includes("IdentityCapExceeded"), 3900, async () => {
    await hl(mech);
  });
  await hl(mech, false);
  await act(btn("P-Dalgası Kilidi"), "P-Dalgası Kilidi", (t) => t.includes("ONAYLANDI"), 2700);
  await act(btn("Front-Run Dene"), "Front-Run Denemesi", (t) => t.includes("REVERT") && t.includes("CellFrozen"), 3900, async () => {
    await hl(result());
  });
  await hl(result(), false);
  await act(btn("Raporla & Öde"), "Raporla & Öde", (t) => t.includes("ONAYLANDI") && t.includes("MON ödendi"), 4500, async () => {
    await hl(result());
    const link = result().getByRole("link", { name: /MonadVision/ });
    await sleep(900);
    await glide(link);
  });
  const txUrl = await result().getByRole("link", { name: /MonadVision/ }).getAttribute("href");
  if (!txUrl) throw new Error("payout tx link missing");
  await hl(result(), false);

  // The explorer view of this payout (pool → recipient internal transfer) is inserted here afterwards by
  // insert-explorer.ts from a screenshot: explorers serve headless browsers a bot check, which we do not bypass.
  await endScene(2);
  const insertAt = kept();

  // ── Scene 3 · Feb 6 & MIP-8 (15 s) ──────────────────────────────────────────
  console.log("scene 3");
  await keep(async () => {
    await band(3);
    await click(page.getByRole("tab", { name: "2. 6 Şubat & MIP-8" }));
    await sleep(300);
  });
  await page.waitForFunction(() => document.body.innerText.includes("Daha az gas") && document.querySelectorAll(".leaflet-tile-loaded").length > 6, null, { timeout: 30_000 });
  await sleep(1200); // map tiles + province labels settle (cut)
  const kpis = page.getByText("Daha az gas · poliçe alımı").locator("xpath=ancestor::div[contains(@class,'grid')][1]");
  await keep(async () => {
    await hl(kpis);
    await sleep(3300);
    await hl(kpis, false);
  });
  const bars = page.locator("section", { hasText: "MIP-8 paketli Policy[] vs klasik mapping" }).first();
  await keep(async () => {
    await glide(bars);
    await hl(bars);
    await sleep(3300);
    await hl(bars, false);
  });
  await keep(async () => {
    await page.mouse.move(700, 620, { steps: 16 });
    await sleep(1400);
  });
  const summary = page.locator("summary", { hasText: "eth_estimateGas" });
  await keep(async () => {
    await click(summary);
    await sleep(250);
    await page.evaluate(() => window.scrollBy({ top: 520, behavior: "smooth" }));
    await sleep(3300);
  });
  await endScene(3);

  // ── Scene 4 · reserve & MASAK audit (17 s) ──────────────────────────────────
  console.log("scene 4");
  await keep(async () => {
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    await sleep(500);
    await band(4);
    await click(page.getByRole("tab", { name: "3. Kasa & Denetim" }));
    await sleep(300);
  });
  await page.waitForFunction(() => document.body.innerText.includes("canlı havuz bakiyesi") && document.body.innerText.includes("otomatik ödeme"), null, { timeout: 30_000 });
  await sleep(800);
  for (const name of ["Kasa & Solvency", "Ekonomi Modeli", "Güven & Doğrulama"]) {
    const card = page.locator("section", { hasText: name }).first();
    await keep(async () => {
      await hl(card);
      await page.mouse.move(...(await center(card)), { steps: 14 });
      await sleep(name === "Güven & Doğrulama" ? 2200 : 1800);
      await hl(card, false);
    });
  }
  const audit = page.locator("section", { hasText: "Şeffaf Denetim Defteri" }).first();
  await keep(async () => {
    await audit.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    await sleep(1300);
    await hl(audit);
    await sleep(2800);
  });
  await keep(async () => {
    await click(page.locator("button", { hasText: "CSV İndir" }));
    await sleep(1200);
    await glide(page.locator("button", { hasText: "JSON İndir" }));
    await sleep(1400);
    await hl(audit, false);
  });
  await endScene(4);

  // ── Scene 5 · closing (absorbs the remainder) ───────────────────────────────
  console.log("scene 5");
  const closeStart = now();
  await band(5);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
  await page.mouse.move(960, 700, { steps: 10 });
  await sleep(1400);
  const lim = page.locator("section", { hasText: "Dürüst Sınırlar" }).first();
  await hl(lim);
  await sleep(4000);
  await hl(lim, false);
  await hl(page.locator("section", { hasText: "Yol Haritası" }).first());
  await sleep(14_000);
  const closeEnd = now();

  await cdp.send("Page.stopScreencast");
  await sleep(300);
  await browser.close();

  // ── Cut ─────────────────────────────────────────────────────────────────────
  const before = segs.reduce((s, [a, b]) => s + (b - a), 0);
  const SITE_SEC = TARGET_SEC - EXPLORER_SEC;
  const closing = SITE_SEC - before;
  console.log(`kept before closing ${before.toFixed(2)} s → closing ${closing.toFixed(2)} s`);
  if (closing < 6) throw new Error(`scenes too long (${before.toFixed(1)} s): closing would be ${closing.toFixed(1)} s`);
  if (closing > closeEnd - closeStart) throw new Error("closing scene recording too short");
  segs.push([closeStart, closeStart + closing]);

  frames.sort((x, y) => x.ts - y.ts);
  const list: { file: string; dur: number }[] = [];
  for (const [a, b] of segs) {
    let i = frames.findLastIndex((f) => f.ts <= a);
    if (i < 0) i = 0;
    let t = a;
    while (t < b) {
      const nextTs = i + 1 < frames.length ? frames[i + 1].ts : Infinity;
      const end = Math.min(b, nextTs);
      if (end > t) {
        const last = list[list.length - 1];
        if (last && last.file === frames[i].file) last.dur += end - t;
        else list.push({ file: frames[i].file, dur: end - t });
      }
      t = end;
      i++;
      if (i >= frames.length) i = frames.length - 1;
      if (nextTs === Infinity) break;
    }
  }
  const total = list.reduce((s, x) => s + x.dur, 0);
  const concat =
    "ffconcat version 1.0\n" +
    list.map((x) => `file '${x.file.replace(/\\/g, "/")}'\nduration ${x.dur.toFixed(4)}`).join("\n") +
    `\nfile '${list[list.length - 1].file.replace(/\\/g, "/")}'\n`;
  const listFile = join(OUT_DIR, "frames.ffconcat");
  writeFileSync(listFile, concat);
  console.log(`${frames.length} frames captured · ${list.length} entries · ${total.toFixed(2)} s`);

  execFileSync(
    ffmpegPath as unknown as string,
    [
      "-y", "-loglevel", "error",
      "-f", "concat", "-safe", "0", "-i", listFile,
      "-vf", `fps=30,scale=1920:1080:flags=lanczos,format=yuv420p,fade=t=in:st=0:d=0.5,fade=t=out:st=${(SITE_SEC - 0.8).toFixed(2)}:d=0.8`,
      "-t", String(SITE_SEC),
      "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-r", "30", "-movflags", "+faststart",
      OUT_MP4,
    ],
    { stdio: "inherit" },
  );

  writeFileSync(
    join(OUT_DIR, "demo-run.json"),
    JSON.stringify({ site: URL_, recordedAt: new Date().toISOString(), targetCell: target, targetSec: TARGET_SEC, siteSec: SITE_SEC, explorerSec: EXPLORER_SEC, explorerInsertAt: insertAt, payoutTxUrl: txUrl, apiResponses: proofs }, null, 2),
  );
  console.log(`✓ ${OUT_MP4}`);

  async function center(l: Locator): Promise<[number, number]> {
    const b = await l.boundingBox();
    return b ? [b.x + b.width * 0.6, b.y + b.height * 0.45] : [960, 540];
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

