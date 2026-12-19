"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity } from "lucide-react";
import type { PoolState } from "@/lib/types";
import LiveKayseri from "./LiveKayseri";
import Feb6Replay from "./Feb6Replay";
import Reserve from "./Reserve";

const TABS = [
  { key: "live", label: "1 · Canlı Kayseri", sub: "300ms front-run kilidi & ödeme" },
  { key: "feb6", label: "2 · 6 Şubat Replay & MIP-8", sub: "gerçek USGS + 91 testnet tx" },
  { key: "reserve", label: "3 · Şeffaf Rezerv & Gelecek", sub: "ownerless · MASAK denetim defteri · sınırlar" },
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
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 px-4 py-5 md:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-black tracking-tight md:text-5xl">
            ARTÇI<span className="text-quake">.</span>
          </h1>
          <p className="mt-1 text-lg font-semibold md:text-xl">
            DASK evinizi öder. <span className="text-quake">ARTÇI ilk 72 saatinizi öder.</span>
          </p>
          <p className="text-sm text-muted">Sahipsiz parametrik deprem acil nakit protokolü · ölçülen sarsıntıya (MMI) göre aynı blokta ödeme</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 font-mono text-sm">
          <Activity className={`h-4 w-4 ${state ? "artci-pulse text-ok" : "text-muted"}`} />
          {state ? (
            <span>
              Monad Testnet · 10143 · blok <b>#{state.blockNumber}</b>
            </span>
          ) : (
            <span className="text-muted">{err ? `RPC hatası: ${err.slice(0, 60)}` : "zincire bağlanıyor…"}</span>
          )}
        </div>
      </header>

      <nav className="grid grid-cols-1 gap-2 md:grid-cols-3" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-xl border-2 px-4 py-3 text-left transition ${
              tab === t.key ? "border-white bg-panel-2" : "border-line bg-panel hover:border-muted"
            }`}
          >
            <div className="text-lg font-bold">{t.label}</div>
            <div className="text-xs text-muted">{t.sub}</div>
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
