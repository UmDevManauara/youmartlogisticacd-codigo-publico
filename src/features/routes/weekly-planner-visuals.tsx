import { useEffect, useRef, useState } from "react";
import type {
  PlannerData,
  PlannerMember,
  PlannerStore,
  RouteType,
} from "@/lib/weekly-routes-contract";
import { dayDate } from "@/lib/weekly-routes-contract";
import "leaflet/dist/leaflet.css";
const cd: [number, number] = [-3.0988853631974917, -60.013386011123664];
export function PlannerMap({ stores, truck }: { stores: PlannerStore[]; truck: boolean }) {
  const element = useRef<HTMLDivElement>(null);
  const [distance, setDistance] = useState<string>("");
  useEffect(() => {
    let disposed = false;
    let map: import("leaflet").Map | null = null;
    const abort = new AbortController();
    void import("leaflet").then(async (L) => {
      if (disposed || !element.current) return;
      map = L.map(element.current).setView(cd, 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap contributors",
        maxZoom: 19,
      }).addTo(map);
      const coords: [number, number][] = [];
      if (truck) {
        coords.push(cd);
        L.marker(cd, {
          icon: L.divIcon({
            className: "",
            html: '<div style="background:#263e3b;color:white;border-radius:50%;padding:5px;width:32px;text-align:center">CD</div>',
          }),
        })
          .addTo(map)
          .bindTooltip("Youmart CD");
      }
      stores.forEach((s, i) => {
        if (s.latitude === null || s.longitude === null) return;
        const point: [number, number] = [s.latitude, s.longitude];
        coords.push(point);
        const marker = L.marker(point, {
          icon: L.divIcon({
            className: "",
            html: `<div style="background:#087c6b;color:white;border:2px solid white;border-radius:50%;width:30px;height:30px;text-align:center;line-height:26px">${i + 1}</div>`,
          }),
        }).addTo(map!);
        const label = document.createElement("span");
        label.textContent = `${i + 1}. ${s.nome}`;
        marker.bindTooltip(label);
      });
      if (coords.length) map.fitBounds(L.latLngBounds(coords), { padding: [30, 30], maxZoom: 16 });
      if (coords.length > 1) {
        const line = L.polyline(coords, { color: "#087c6b", dashArray: "6 6" }).addTo(map);
        setDistance("Traçado em linha reta; calculando percurso…");
        try {
          const response = await fetch(
            `https://router.project-osrm.org/route/v1/driving/${coords.map(([lat, lng]) => `${lng},${lat}`).join(";")}?overview=full&geometries=geojson`,
            { signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10000)]) },
          );
          if (!response.ok) throw Error();
          const data = await response.json();
          if (disposed) return;
          const route = data.routes?.[0];
          if (!route) throw Error();
          line.setLatLngs(route.geometry.coordinates.map(([lng, lat]: number[]) => [lat, lng]));
          line.setStyle({ dashArray: "" });
          setDistance(`Percurso estimado: ${(route.distance / 1000).toFixed(1)} km`);
        } catch {
          if (!disposed)
            setDistance(
              "Serviço de percurso indisponível. O mapa mostra linhas retas entre os pontos.",
            );
        }
      } else
        setDistance("Cadastre coordenadas das lojas em Gestão de locais para traçar o percurso.");
    });
    return () => {
      disposed = true;
      abort.abort();
      map?.remove();
    };
  }, [stores, truck]);
  return (
    <div className="space-y-3">
      <div ref={element} className="h-96 rounded-xl border" />
      <p className="text-sm text-muted-foreground">{distance}</p>
      <ol className="space-y-1 text-sm">
        {stores.map((s, i) => (
          <li key={s.id}>
            {i + 1}. {s.nome}
            {s.latitude === null || s.longitude === null ? " · Sem coordenadas" : ""}
          </li>
        ))}
      </ol>
    </div>
  );
}
export async function exportPlannerImage(
  data: PlannerData,
  members: PlannerMember[],
  day: number,
  week: string,
  type: RouteType,
) {
  const columns = members.map((member) => ({
    member,
    stops:
      data.routes
        .find((r) => r.responsavel_id === member.id)
        ?.stops.filter((s) => s.dia_semana === day)
        .sort((a, b) => a.ordem - b.ordem) || [],
  }));
  const canvas = document.createElement("canvas");
  const rows = Math.max(1, ...columns.map((c) => c.stops.length));
  const perRow = 3,
    colWidth = 420,
    rowHeight = 110 + rows * 60;
  canvas.width = perRow * colWidth + 80;
  canvas.height = 160 + Math.ceil(columns.length / perRow) * rowHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f3f7f5";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#123b32";
  ctx.font = "bold 30px sans-serif";
  ctx.fillText(
    `Youmart · ${type === "caminhao" ? "Caminhão" : "Repositores"} · ${dayDate(week, day).split("-").reverse().join("/")}`,
    35,
    55,
  );
  ctx.font = "16px sans-serif";
  ctx.fillText("Programação local · Visitas e abastecimentos na ordem planejada", 35, 85);
  columns.forEach((c, i) => {
    const x = 35 + (i % perRow) * colWidth,
      y = 120 + Math.floor(i / perRow) * rowHeight;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(x, y, colWidth - 15, rowHeight - 20);
    ctx.fillStyle = "#123b32";
    ctx.font = "bold 20px sans-serif";
    ctx.fillText(
      c.member.nome + (c.member.placa ? " · " + c.member.placa : ""),
      x + 15,
      y + 35,
      colWidth - 45,
    );
    c.stops.forEach((s, n) => {
      ctx.font = "18px sans-serif";
      ctx.fillText(
        `${n + 1}. ${data.stores.find((l) => l.id === s.store_id)?.nome || "Loja"}`,
        x + 15,
        y + 75 + n * 60,
        colWidth - 45,
      );
      ctx.font = "14px sans-serif";
      ctx.fillText(
        s.tipo_servico === "visita" ? "Visita" : "Abastecimento",
        x + 15,
        y + 96 + n * 60,
      );
    });
    if (!c.stops.length) {
      ctx.font = "16px sans-serif";
      ctx.fillText("Sem lojas programadas", x + 15, y + 75);
    }
  });
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(Error("Não foi possível gerar a imagem."))),
      "image/png",
    ),
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `rotas-${type}-${dayDate(week, day)}.png`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
