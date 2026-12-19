/**
 * Narration → Turkish subtitles for the 88 s demo video.
 *
 *   cd scripts && npx tsx make-subtitles.ts     # → demo/artci-demo-90s.tr.srt + demo/artci-demo-90s.tr.ass
 *
 * Windows follow the recorded timeline: 0:00–0:13 opening · 0:13–0:38 live flow · 0:38–0:45 payout on
 * MonadVision · 0:45–1:00 Feb 6 & MIP-8 · 1:00–1:17 reserve & audit · 1:17–1:28 closing. A window with several
 * lines is split in proportion to line length. The same text is the voice-over script (demo/seslendirme.md).
 */
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEMO = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "demo");

export const WINDOWS: { from: number; to: number; scene: string; lines: string[] }[] = [
  { from: 0.4, to: 13.0, scene: "1 · Açılış (0:00–0:13)", lines: [
    "6 Şubat'ta 11 ilde 14 milyon insan depremin içindeydi.",
    "DASK evinizi öder; ama ilk 72 saatte çadır, ilaç ve yol parası için nakit gerekir.",
    "ARTÇI bu boşluğu dolduruyor. Kayseri'de orta riskli bir hücre seçiyoruz.",
  ] },
  { from: 13.0, to: 18.6, scene: "2 · Canlı akış (0:13–0:38)", lines: [
    "Kimliği KVKK uyumlu bir hash ile doğrulanan vatandaş,",
    "0,01 MON prime beş kat teminatlı poliçe alıyor.",
  ] },
  { from: 18.6, to: 23.7, scene: "", lines: ["Aynı kimlikle başka bir cüzdandan alım denemesi", "zincirde reddediliyor: Sybil limiti."] },
  { from: 23.7, to: 27.6, scene: "", lines: ["Deprem başlıyor; P-dalgası kilidi hücreyi yeni alımlara kapatıyor."] },
  { from: 27.6, to: 32.7, scene: "", lines: ["Sarsıntıyı önceden gören biri son anda poliçe almaya çalışıyor:", "CellFrozen hatasıyla reddedildi."] },
  { from: 32.7, to: 38.0, scene: "", lines: ["Üç oracle'dan ikisi MMI VII'yi imzalıyor", "ve ödeme yaklaşık bir saniyede gönderiliyor."] },
  { from: 38.0, to: 45.0, scene: "3 · Para cüzdanda (0:38–0:45)", lines: [
    "Ve para cüzdanda: MonadVision'da havuzdan vatandaşın cüzdanına",
    "giden 0,05 MON transferi görünüyor. Form yok, ekspertiz yok.",
  ] },
  { from: 45.0, to: 60.0, scene: "4 · 6 Şubat & MIP-8 (0:45–1:00)", lines: [
    "Neden Monad? Gerçek 6 Şubat USGS verisini 1.239 H3 hücresine böldük.",
    "193 gerçek testnet işlemiyle ölçtük: poliçe alımında %44, uçtan uca %42,8 daha az gas.",
    "Ölçerken bulduğumuz eth_estimateGas davranışını da belgeledik.",
  ] },
  { from: 60.0, to: 77.0, scene: "5 · Kasa & denetim (1:00–1:17)", lines: [
    "Kasa şeffaf: Solvency Guard, maruziyet %85'i geçerse satışı durduruyor.",
    "Primin %98'i likidite sağlayıcıya, %2'si protokole; sponsorlu alımda komisyon sıfır.",
    "Kontratın sahibi yok, admin para çekemiyor.",
    "Her ödeme zincirde makbuz bırakıyor; MASAK bunu CSV ya da JSON olarak indirebiliyor.",
  ] },
  { from: 77.0, to: 87.4, scene: "6 · Kapanış (1:17–1:28)", lines: [
    "Bu bir testnet prototipi ve sınırlarını açıkça yazdık.",
    "Sahipsiz kontrat, 35 Foundry testi, Sourcify doğrulaması.",
    "DASK evinizi öder; ARTÇI ilk 72 saatinizi öder.",
  ] },
];

const cues: { s: number; e: number; text: string }[] = [];
for (const w of WINDOWS) {
  const total = w.lines.reduce((n, l) => n + l.length + 12, 0);
  let t = w.from;
  for (const l of w.lines) {
    const d = ((w.to - w.from) * (l.length + 12)) / total;
    cues.push({ s: t, e: t + d - 0.08, text: l });
    t += d;
  }
}

const srtTime = (t: number) => {
  const ms = Math.round(t * 1000);
  const p = (n: number, k = 2) => String(n).padStart(k, "0");
  return `${p(Math.floor(ms / 3_600_000))}:${p(Math.floor(ms / 60_000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const assTime = (t: number) => {
  const cs = Math.round(t * 100);
  return `${Math.floor(cs / 360_000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, "0")}:${String(Math.floor(cs / 100) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
};

writeFileSync(join(DEMO, "artci-demo-90s.tr.srt"), cues.map((c, i) => `${i + 1}\n${srtTime(c.s)} --> ${srtTime(c.e)}\n${c.text}\n`).join("\n"));

const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Arial,36,&H00FFFFFF,&H00FFFFFF,&H3007090D,&H00000000,-1,0,0,0,100,100,0,0,3,12,0,2,160,160,100,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${cues.map((c) => `Dialogue: 0,${assTime(c.s)},${assTime(c.e)},Sub,,0,0,0,,${c.text}`).join("\n")}
`;
writeFileSync(join(DEMO, "artci-demo-90s.tr.ass"), "\uFEFF" + ass);

const md = `# ARTÇI · 88 sn demo seslendirme metni

Videonun zaman çizelgesine göre yazıldı; aynı metin altyazı olarak videoya yakılır (\`scripts/make-subtitles.ts\`).

${WINDOWS.reduce((out, w) => out + (w.scene ? `\n## ${w.scene}\n\n` : "") + w.lines.join(" ") + "\n", "")}`;
writeFileSync(join(DEMO, "seslendirme.md"), md);
console.log(`${cues.length} cues → demo/artci-demo-90s.tr.srt · .ass · seslendirme.md`);
