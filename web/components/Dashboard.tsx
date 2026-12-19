"use client";

import { useCallback, useEffect, useState } from "react";
import type { PoolState } from "@/lib/types";
import LiveKayseri from "./LiveKayseri";
import Feb6Replay from "./Feb6Replay";
import Reserve from "./Reserve";

const TABS = [
  { key: "live", label: "1. Canlı Kayseri" },
  { key: "feb6", label: "2. 6 Şubat & MIP-8" },
  { key: "reserve", label: "3. Kasa & Denetim" },
] as const;

type Tab = (typeof TABS)[number]["key"];

export default function Dashboard() {
  const [tab, setTab] = useState<Tab>("live");
  const [state, setState] = useState<PoolState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(0); // set on the client only (current time must not be prerendered)

  const refresh = useCallback(async () => {
    try {
      const j = await (await fetch("/api/pool/state", { cache: "no-store" })).json();
      if (j.ok) {
        setState(j);
        setErr(null);
      } else setErr(j.error);
    } catch (e) {
      setErr(String(e));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => {
      setNowSec(Math.floor(Date.now() / 1000));
      refresh();
    }, 0);
    const poll = setInterval(refresh, 6000);
    const tick = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [refresh]);

  return (
    <div className="mx-auto flex w-full max-w-[1520px] flex-col gap-5 px-5 py-5 md:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <h1 className="text-[28px] font-black leading-none tracking-tight">
            ARTÇI<span className="text-quake">.</span>
          </h1>
          <p className="text-[15px] text-white/70">
            DASK evinizi öder. <span className="font-semibold text-white">ARTÇI ilk 72 saatinizi öder.</span>
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[13px] tabular-nums">
          <span className={`h-2 w-2 rounded-full ${state ? "artci-pulse bg-ok shadow-[0_0_10px_var(--color-ok)]" : err ? "bg-quake" : "bg-muted"}`} />
          {state ? (
            <span className="text-white/85">
              Monad Testnet · {state.avgBlockTimeMs} ms · <span className="font-mono">#{state.blockNumber}</span>
            </span>
          ) : (
            <span className="text-muted">{err ? `RPC hatası: ${err.slice(0, 48)}` : "zincire bağlanıyor…"}</span>
          )}
        </div>
      </header>

      <nav
        role="tablist"
        className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-white/10 bg-white/[0.03] p-1"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap rounded-lg px-4 py-1.5 text-sm font-medium transition ${
              tab === t.key
                ? "bg-white/[0.1] text-white shadow-[0_1px_0_rgb(255_255_255/0.08)_inset]"
                : "text-muted hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main>
        {tab === "live" && <LiveKayseri state={state} nowSec={nowSec} refresh={refresh} />}
        {tab === "feb6" && <Feb6Replay state={state} />}
        {tab === "reserve" && <Reserve state={state} />}
      </main>
    </div>
  );
}
