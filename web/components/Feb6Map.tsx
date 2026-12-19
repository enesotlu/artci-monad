"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef } from "react";
import { cellToBoundary } from "h3-js";

import { mmiColor, roman, type Province, type ShakeCell } from "@/lib/mmi";

export default function Feb6Map({
  cells,
  provinces,
  replayCells,
}: {
  cells: ShakeCell[];
  provinces: Province[];
  replayCells: string[];
}) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { preferCanvas: true }).setView([37.6, 37.2], 7);
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}", {
      attribution: "Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors · ShakeMap © USGS",
      maxZoom: 12,
    }).addTo(m);
    // City / place labels on top of the dark base.
    L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}", {
      maxZoom: 12,
      pane: "shadowPane",
    }).addTo(m);
    const renderer = L.canvas();
    for (const c of cells) {
      L.polygon(cellToBoundary(c.h3) as [number, number][], {
        renderer,
        stroke: false,
        fillColor: mmiColor(c.mmiClass),
        fillOpacity: c.mmiClass >= 6 ? 0.75 : 0.35,
      })
        .bindTooltip(`${c.h3} · MMI ${c.mmi} (${roman(c.mmiClass)})`, { sticky: true })
        .addTo(m);
    }
    for (const h3 of replayCells) {
      L.polygon(cellToBoundary(h3) as [number, number][], { renderer, color: "#2ee6ff", weight: 2.5, fill: false })
        .bindTooltip(`${h3} · canlı testnet replay hücresi`, { sticky: true })
        .addTo(m);
    }
    for (const p of provinces) {
      L.circleMarker([p.lat, p.lng], { renderer, radius: 5, color: "#fff", weight: 2, fillColor: "#06080b", fillOpacity: 1 })
        .bindTooltip(`${p.name} · ${roman(p.centerMmiClass)}`, {
          permanent: true,
          direction: "right",
          offset: [6, 0],
          className: "font-semibold",
        })
        .addTo(m);
    }
    return () => {
      m.remove();
    };
  }, [cells, provinces, replayCells]);

  return <div ref={el} className="h-full min-h-[520px] w-full rounded-lg" aria-label="6 Şubat 2023 USGS ShakeMap H3 haritası" />;
}
