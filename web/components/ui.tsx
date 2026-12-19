import type { ReactNode } from "react";
import { ChevronRight, ExternalLink } from "lucide-react";

export function Card({
  title,
  right,
  children,
  className = "",
}: {
  title?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-2xl border border-white/10 bg-[#0e131b]/90 p-5 shadow-[0_1px_0_rgb(255_255_255/0.04)_inset,0_20px_40px_-24px_rgb(0_0_0/0.8)] ${className}`}
    >
      {(title || right) && (
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          {title && <h3 className="text-[13px] font-semibold tracking-wide text-white/70">{title}</h3>}
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

const TONES = {
  default: "text-white",
  ok: "text-ok",
  quake: "text-quake",
  amber: "text-amber",
  cyan: "text-cyan",
  violet: "text-violet",
} as const;
export type Tone = keyof typeof TONES;

export function Metric({
  label,
  value,
  unit,
  sub,
  tone = "default",
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${TONES[tone]}`}>
        {value}
        {unit && <span className="ml-1 text-sm font-medium text-muted">{unit}</span>}
      </div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

const BADGE_TONES = {
  default: "border-white/10 bg-white/[0.04] text-white/85",
  ok: "border-ok/30 bg-ok/10 text-ok",
  quake: "border-quake/40 bg-quake/10 text-quake",
  amber: "border-amber/35 bg-amber/10 text-amber",
  cyan: "border-cyan/35 bg-cyan/10 text-cyan",
  violet: "border-violet/40 bg-violet/10 text-violet",
  emerald: "border-ok/30 bg-ok/10 text-ok",
  red: "border-quake/40 bg-quake/10 text-quake",
} as const;
export type BadgeTone = keyof typeof BADGE_TONES;

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${BADGE_TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function Ext({ href, children, className = "" }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-center gap-1 text-cyan underline-offset-2 hover:underline ${className}`}
    >
      {children}
      <ExternalLink className="h-3 w-3" aria-hidden />
    </a>
  );
}

/** Collapsible section: keeps the main view calm, full detail one click away. */
export function Disclosure({
  title,
  right,
  children,
  className = "",
}: {
  title: ReactNode;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={`group rounded-2xl border border-white/10 bg-[#0e131b]/90 ${className}`}>
      <summary className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm font-medium text-white/80 hover:text-white">
        <span className="flex items-center gap-2">
          <ChevronRight className="artci-chevron h-4 w-4 text-muted" />
          {title}
        </span>
        {right}
      </summary>
      <div className="border-t border-white/10 px-5 py-4">{children}</div>
    </details>
  );
}

export const short = (h: string, n = 6) => (h.length > 2 * n + 2 ? `${h.slice(0, n + 2)}…${h.slice(-n)}` : h);

export const fmt = (n: number, d = 0) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
