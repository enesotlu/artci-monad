/**
 * Insert the explorer view of the recorded payout into the demo video.
 *
 *   cd scripts && npx tsx insert-explorer.ts [../demo/monadvision-payout.png] [--focus x,y,w,h]
 *
 * Block explorers (MonadVision, MonadScan) show headless browsers a bot check, which we do not bypass, so the
 * explorer page of the payout tx (demo-run.json → payoutTxUrl, tab "Internal Txns") is captured as a normal
 * screenshot in a regular browser. This script turns it into a 7 s clip: slow zoom toward the transfer row,
 * a highlight ring and the same caption band as the rest of the video, then splices it in right after the
 * payout (demo-run.json → explorerInsertAt):
 *
 *   demo/artci-demo-site.mp4 (81 s) + clip (7 s) → demo/artci-demo-90s.mp4 (88 s)
 *
 * --focus is the transfer row in screenshot pixels (x,y,width,height); without it the zoom aims at the
 * upper middle of the page, where the Internal Txns table sits.
 */
import { chromium } from "playwright-core";
import ffmpegPath from "ffmpeg-static";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEMO = join(ROOT, "demo");
const args = process.argv.slice(2);
const fi = args.indexOf("--focus");
const focusArg = fi >= 0 ? args.splice(fi, 2)[1] : undefined;
const SHOT = resolve(args[0] ?? join(DEMO, "monadvision-payout.png"));
const FPS = 30;

const run = JSON.parse(readFileSync(join(DEMO, "demo-run.json"), "utf8")) as {
  explorerInsertAt: number;
  explorerSec: number;
  siteSec: number;
  payoutTxUrl: string;
  apiResponses: { route: string; body: { settle?: { paidMon?: string } } }[];
};
if (!existsSync(SHOT)) throw new Error(`screenshot not found: ${SHOT}\nopen ${run.payoutTxUrl}?tab=Internal+Txns and save a full-window screenshot there`);
const site = join(DEMO, "artci-demo-site.mp4");
if (!existsSync(site)) throw new Error("demo/artci-demo-site.mp4 missing: run record-demo-video.ts first");

const ffmpeg = ffmpegPath as unknown as string;
const tx = run.payoutTxUrl.split("/tx/")[1] ?? "";
const caption = `Ödeme cüzdana düştü · ArtciPool → alıcı cüzdan · MonadVision iç işlem · tx ${tx.slice(0, 6)}…${tx.slice(-4)}`;

async function main() {
  // Normalise any screenshot format (png/jpg/webp) to PNG so its size can be read from the header.
  const norm = join(DEMO, "explorer-shot.png");
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-i", SHOT, "-frames:v", "1", norm]);
  const png = readFileSync(norm);
  const w = png.readUInt32BE(16);
  const h = png.readUInt32BE(20);
  const scale = 1920 / w;
  const dispH = h * scale;
  const offY = dispH < 1080 ? (1080 - dispH) / 2 : 0;
  const [fx, fy, fw, fh] = focusArg ? focusArg.split(",").map(Number) : [w * 0.25, h * 0.2, w * 0.5, h * 0.12];
  const box = { x: fx * scale, y: fy * scale + offY, w: fw * scale, h: fh * scale };
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const zoom = Math.min(1.7, 1500 / box.w);

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#07090d}
    #stage{position:absolute;inset:0;transform-origin:${cx}px ${cy}px;animation:z ${run.explorerSec}s cubic-bezier(.33,0,.2,1) forwards}
    #stage img{position:absolute;left:0;top:${offY}px;width:1920px}
    #ring{position:absolute;left:${box.x - 10}px;top:${box.y - 8}px;width:${box.w + 20}px;height:${box.h + 16}px;border-radius:14px;
      border:3px solid #8b7bff;box-shadow:0 0 0 10px rgba(139,123,255,.18),0 0 50px rgba(139,123,255,.35);opacity:0;animation:r .5s ease 1.4s forwards}
    @keyframes z{from{transform:scale(1)}to{transform:scale(${zoom})}}
    @keyframes r{to{opacity:1}}
    #band{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:14px;padding:12px 22px 12px 12px;
      border-radius:16px;background:rgba(7,9,13,.82);border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 40px -12px rgba(0,0,0,.7);
      font:500 19px/1.25 system-ui,"Segoe UI",sans-serif;color:#f3f6fa;white-space:nowrap}
    #band .n{display:inline-flex;align-items:center;justify-content:center;min-width:46px;height:30px;border-radius:10px;
      background:linear-gradient(135deg,#8b7bff,#4ee6ff);color:#07090d;font-weight:800;font-size:15px}
  </style></head><body>
    <div id="stage"><img src="data:image/png;base64,${png.toString("base64")}"><div id="ring"></div></div>
    <div id="band"><span class="n">2/5</span><span>${caption}</span></div>
  </body></html>`;

  const frames = join(DEMO, "explorer-frames");
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.getAnimations().forEach((a) => a.pause()));
  const n = Math.round(run.explorerSec * FPS);
  for (let i = 0; i < n; i++) {
    const t = (i / FPS) * 1000;
    await page.evaluate((ms) => document.getAnimations().forEach((a) => (a.currentTime = ms)), t);
    await page.screenshot({ path: join(frames, `${String(i).padStart(4, "0")}.png`) });
  }
  await browser.close();

  const clip = join(DEMO, "explorer-clip.mp4");
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(frames, "%04d.png"),
    "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-pix_fmt", "yuv420p", "-r", String(FPS), clip], { stdio: "inherit" });

  const at = run.explorerInsertAt.toFixed(3);
  const out = join(DEMO, "artci-demo-90s.mp4");
  execFileSync(ffmpeg, ["-y", "-loglevel", "error", "-i", site, "-i", clip, "-filter_complex",
    `[0:v]trim=0:${at},setpts=PTS-STARTPTS[a];[0:v]trim=start=${at},setpts=PTS-STARTPTS[b];[1:v]setpts=PTS-STARTPTS[c];` +
    `[a][c][b]concat=n=3:v=1:a=0,fps=${FPS},format=yuv420p[v]`,
    "-map", "[v]", "-c:v", "libx264", "-preset", "slow", "-crf", "16", "-r", String(FPS), "-movflags", "+faststart", out], { stdio: "inherit" });
  rmSync(frames, { recursive: true, force: true });
  rmSync(norm, { force: true });
  writeFileSync(join(DEMO, "demo-run.json"), JSON.stringify({ ...run, explorerScreenshot: SHOT.split(/[\\/]/).pop() }, null, 2));
  console.log(`✓ ${out} · explorer clip at ${at} s · tx ${run.payoutTxUrl}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
