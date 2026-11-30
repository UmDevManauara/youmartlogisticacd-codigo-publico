import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin, Search, LocateFixed } from "lucide-react";
import { listarLocais, salvarLocal, type ManagedLocation } from "@/lib/driver.functions";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import "leaflet/dist/leaflet.css";
import { CatalogStatus } from "./catalog-status";

function LocationMap({
  latitude,
  longitude,
  onChange,
}: {
  latitude: number;
  longitude: number;
  onChange: (latitude: number, longitude: number) => void;
}) {
  const element = useRef<HTMLDivElement>(null),
    map = useRef<import("leaflet").Map | null>(null),
    marker = useRef<import("leaflet").Marker | null>(null),
    circle = useRef<import("leaflet").Circle | null>(null);
  const callback = useRef(onChange);
  const initialCenter = useRef<[number, number]>([latitude, longitude]);
  callback.current = onChange;
  useEffect(() => {
    let disposed = false;
    void import("leaflet").then((L) => {
      if (disposed || !element.current) return;
      const center = initialCenter.current;
      const m = L.map(element.current).setView(center, 16);
      map.current = m;
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        maxZoom: 19,
      }).addTo(m);
      const point = L.marker(center, {
        draggable: true,
        icon: L.divIcon({
          html: '<div style="background:#087c6b;border:4px solid white;border-radius:50%;width:26px;height:26px;box-shadow:0 2px 10px #0005"></div>',
          className: "",
          iconSize: [26, 26],
        }),
      }).addTo(m);
      marker.current = point;
      circle.current = L.circle(center, {
        radius: 200,
        color: "#07826e",
        fillOpacity: 0.1,
      }).addTo(m);
      m.on("click", (e) => callback.current(e.latlng.lat, e.latlng.lng));
      point.on("dragend", () => {
        const p = point.getLatLng();
        callback.current(p.lat, p.lng);
      });
      setTimeout(() => m.invalidateSize(), 100);
    });
    return () => {
      disposed = true;
      map.current?.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    marker.current?.setLatLng([latitude, longitude]);
    circle.current?.setLatLng([latitude, longitude]);
    map.current?.panTo([latitude, longitude]);
  }, [latitude, longitude]);
  return (
    <div
      ref={element}
      className="h-80 w-full rounded-xl"
      aria-label="Mapa: clique no ponto de descarga ou arraste o marcador"
    />
  );
}
export function ManagedLocations() {
  const list = useServerFn(listarLocais),
    save = useServerFn(salvarLocal);
  const [stores, setStores] = useState<ManagedLocation[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ManagedLocation | null>(null),
    [address, setAddress] = useState(""),
    [latitude, setLatitude] = useState(-3.119),
    [longitude, setLongitude] = useState(-60.0217),
    [positioned, setPositioned] = useState(false),
    [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setStores((await list()).stores);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao consultar lojas");
    } finally {
      setLoading(false);
    }
  }, [list]);
  useEffect(() => {
    void load();
  }, [load]);
  function open(s: ManagedLocation) {
    setSelected(s);
    setAddress(s.address || "");
    setLatitude(s.latitude === null ? -3.119 : Number(s.latitude));
    setLongitude(s.longitude === null ? -60.0217 : Number(s.longitude));
    setPositioned(s.latitude !== null && s.longitude !== null);
    setError("");
  }
  const move = (lat: number, lng: number) => {
    setLatitude(lat);
    setLongitude(lng);
    setPositioned(true);
  };
  async function geocode() {
    setBusy(true);
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=br&limit=5&q=${encodeURIComponent(address)}`,
      );
      if (!r.ok) throw Error("Busca de endereço indisponível");
      const results = (await r.json()) as { lat: string; lon: string; display_name: string }[];
      setSearchResults(results);
      if (!results.length) throw Error("Endereço não encontrado. Selecione diretamente no mapa.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha na busca");
    } finally {
      setBusy(false);
    }
  }
  const [searchResults, setSearchResults] = useState<
    { lat: string; lon: string; display_name: string }[]
  >([]);
  async function submit() {
    if (!selected || !positioned) return;
    setBusy(true);
    try {
      await save({ data: { storeUuid: selected.id, address, latitude, longitude } });
      setSelected(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao salvar");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <CatalogStatus />
      <div className="panel-card rounded-2xl p-4">
        <h2 className="font-semibold">Pontos de descarga das lojas</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Defina a entrada usada pelo caminhão. O aplicativo verifica a entrega em um raio de 200
          metros deste ponto.
        </p>
        <div className="mt-3 flex gap-2">
          <Search className="mt-2 size-5 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar loja ou endereço"
          />
          <Button variant="outline" onClick={() => void load()}>
            Atualizar
          </Button>
        </div>
      </div>
      {error && !selected && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {loading ? (
        <p>Carregando locais…</p>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {stores
            .filter((s) =>
              `${s.name} ${s.address || ""}`.toLowerCase().includes(search.toLowerCase()),
            )
            .map((s) => (
              <article key={s.id} className="panel-card rounded-2xl p-4">
                <div className="flex items-start gap-3">
                  <MapPin className="mt-1 size-5 shrink-0 text-primary" />
                  <div className="flex-1">
                    <h3 className="font-semibold">{s.name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {s.address || "Endereço não cadastrado"}
                    </p>
                    <p
                      className={`mt-2 text-xs ${s.latitude === null || s.longitude === null ? "text-amber-700" : "text-emerald-700"}`}
                    >
                      {s.latitude === null || s.longitude === null
                        ? "Localização pendente"
                        : "Localização cadastrada"}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  className="mt-3 w-full"
                  onClick={() => {
                    setSearchResults([]);
                    open(s);
                  }}
                >
                  Definir localização
                </Button>
              </article>
            ))}
        </div>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(o) => {
          if (!o && !busy) setSelected(null);
        }}
      >
        <DialogContent className="theme-light max-h-[94dvh] overflow-y-auto bg-background sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{selected?.name}</DialogTitle>
            <DialogDescription>
              Selecione a entrada de descarga. O círculo indica os 200 metros usados na entrega.
            </DialogDescription>
          </DialogHeader>
          <label className="space-y-2 text-sm">
            Endereço completo
            <Input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Rua, número, bairro, cidade e CEP"
              maxLength={1000}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy || address.trim().length < 5}
              onClick={() => void geocode()}
            >
              Buscar endereço
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                navigator.geolocation.getCurrentPosition(
                  (p) => move(p.coords.latitude, p.coords.longitude),
                  () => setError("Permita a localização ou selecione o ponto no mapa."),
                  { enableHighAccuracy: true, maximumAge: 0 },
                )
              }
            >
              <LocateFixed className="mr-2 size-4" />
              Usar minha localização
            </Button>
          </div>
          {searchResults.map((r) => (
            <button
              key={`${r.lat},${r.lon}`}
              className="rounded-lg border p-2 text-left text-xs hover:bg-muted"
              onClick={() => {
                move(Number(r.lat), Number(r.lon));
                setSearchResults([]);
              }}
            >
              {r.display_name}
            </button>
          ))}
          {selected && <LocationMap latitude={latitude} longitude={longitude} onChange={move} />}
          <p className="text-xs text-muted-foreground">
            {positioned
              ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`
              : "Clique no mapa para confirmar o ponto da loja."}{" "}
            · Alterações salvas somente no Logística durante os testes.
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button
            disabled={busy || !positioned || address.trim().length < 5}
            onClick={() => void submit()}
          >
            {busy ? "Salvando…" : "Salvar ponto de descarga"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
