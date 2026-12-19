import type { ReactNode } from "react";
import { ExternalLink } from "lucide-react";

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
    <section className={`rounded-xl border border-line bg-panel p-4 ${className}`}>
      {(title || right) && (
        <header className="mb-3 flex items-center justify-between gap-3">
          {title && <h3 className="text-sm font-semibold uppercase tracking-wider text-muted">{title}</h3>}
          {right}
        </header>
      )}
      {children}
    </section>
  );
}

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
  tone?: "default" | "ok" | "quake" | "amber" | "cyan";
}) {
  const color = {
    default: "text-white",
    ok: "text-ok",
    quake: "text-quake",
    amber: "text-amber",
    cyan: "text-cyan",
  }[tone];
  return (
    <div className="rounded-xl border border-line bg-panel-2 p-4">
      <div className="text-xs font-medium uppercase tracking-wider text-muted">{label}</div>
      <div className={`mt-1 font-mono text-3xl font-bold tabular-nums ${color}`}>
        {value}
        {unit && <span className="ml-1 text-base font-semibold text-muted">{unit}</span>}
      </div>
      {sub && <div className="mt-1 text-xs text-muted">{sub}</div>}
    </div>
  );
}

const BADGE_TONES = {
  default: "border-line bg-panel-2 text-white",
  ok: "border-ok/50 bg-ok/10 text-ok",
  quake: "border-quake/60 bg-quake/10 text-quake",
  amber: "border-amber/60 bg-amber/10 text-amber",
  cyan: "border-cyan/60 bg-cyan/10 text-cyan",
  emerald: "border-ok/50 bg-ok/10 text-ok",
  red: "border-quake/60 bg-quake/10 text-quake",
} as const;

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: keyof typeof BADGE_TONES }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${BADGE_TONES[tone]}`}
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

export const short = (h: string, n = 6) => (h.length > 2 * n + 2 ? `${h.slice(0, n + 2)}…${h.slice(-n)}` : h);

export const fmt = (n: number, d = 0) =>
  n.toLocaleString("tr-TR", { minimumFractionDigits: d, maximumFractionDigits: d });
