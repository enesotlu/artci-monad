"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { cellToBoundary } from "h3-js";
import { KAYSERI_CELLS, KAYSERI_CENTER, KAYSERI_CENTER_CELL } from "@/lib/config";
import type { CellState } from "@/lib/types";

type Props = {
  selected: string;
  onSelect: (h3: string) => void;
  cells: Record<string, CellState> | undefined;
  nowSec: number;
};

function style(h3: string, selected: string, st: CellState | undefined, nowSec: number): L.PathOptions {
  const frozen = st && st.freezeUntil > nowSec;
  const insured = st && st.policyCount > st.nextSettleIndex;
  const fill = frozen ? "#ff4d4f" : insured ? "#ffb020" : "#4ee6ff";
  return {
    color: h3 === selected ? "#ffffff" : frozen ? "#ff4d4f" : insured ? "#ffb020" : "#4ee6ff",
    weight: h3 === selected ? 3 : 1,
    opacity: h3 === selected ? 1 : 0.7,
    fillColor: fill,
    fillOpacity: frozen ? 0.5 : insured ? 0.38 : h3 === selected ? 0.22 : 0.06,
  };
}

export default function KayseriMap({ selected, onSelect, cells, nowSec }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const polys = useRef<Record<string, L.Polygon>>({});
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView(KAYSERI_CENTER, 9);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors",
      maxZoom: 13,
    }).addTo(m);
    // City / place labels on top of the dark base.
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 13,
      pane: "shadowPane",
    }).addTo(m);
    for (const h3 of KAYSERI_CELLS) {
      const p = L.polygon(cellToBoundary(h3) as [number, number][], { color: "#4ee6ff", weight: 1 })
        .addTo(m)
        .on("click", () => onSelectRef.current(h3));
      p.bindTooltip(`${h3}${h3 === KAYSERI_CENTER_CELL ? " · Kayseri merkez" : ""}`, { sticky: true });
      polys.current[h3] = p;
    }
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      polys.current = {};
    };
  }, []);

  useEffect(() => {
    for (const [h3, p] of Object.entries(polys.current)) {
      p.setStyle(style(h3, selected, cells?.[h3], nowSec));
      if (h3 === selected) p.bringToFront();
    }
  }, [selected, cells, nowSec]);

  return <div ref={el} className="h-full w-full" aria-label="Kayseri H3 hücre haritası" />;
}
