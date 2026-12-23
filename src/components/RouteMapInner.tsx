import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { syncRoutePolyline } from '../utils/routeSync';
import type { GeoPosition, RoutePoint } from '../types/domain';

/**
 * Apenas OpenStreetMap — 100 % gratuito, sem chave nem limite comercial.
 * O tema escuro vem de um filtro CSS (ver .dark-map-container em index.css),
 * evitando depender de provedores pagos de tiles escuros.
 */
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_OPTIONS: L.TileLayerOptions = {
  maxZoom: 19,
  subdomains: 'abc',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
};

const FIT_THROTTLE_MS = 2500;

interface RouteMapInnerProps {
  routePoints?: RoutePoint[];
  currentPos?: GeoPosition | null;
  height?: string;
  live?: boolean;
}

function createUserDotIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: '<span style="display:block;width:16px;height:16px;border-radius:50%;background:linear-gradient(135deg,#ff6d2e,#ffb800);border:2px solid #fff;box-shadow:0 0 10px rgba(255,109,46,0.75);"></span>',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function RouteMapInner({
  routePoints = [],
  currentPos = null,
  height = '200px',
  live = false,
}: RouteMapInnerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const polylineRef = useRef<L.Polyline | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const boundsRef = useRef<L.LatLngBounds | null>(null);
  const lastFitRef = useRef(0);
  const lastPointCountRef = useRef(0);
  const hasCenteredRef = useRef(false);
  const [tileError, setTileError] = useState(false);

  const hasRealFix = Boolean(currentPos) || routePoints.length > 0;

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return undefined;

    const first = routePoints[0];
    const initialCenter: RoutePoint | null = currentPos
      ? [currentPos.lat, currentPos.lon]
      : first ?? null;

    // Nunca centraliza nem coloca marcador em uma cidade fictícia antes de um fix real.
    const map = L.map(container, {
      center: initialCenter ?? [0, 0],
      zoom: initialCenter ? 16 : 2,
      zoomControl: false,
      attributionControl: true,
      preferCanvas: true,
    });

    if (initialCenter) hasCenteredRef.current = true;

    const layer = L.tileLayer(TILE_URL, TILE_OPTIONS).addTo(map);
    let errorCount = 0;
    layer.on('tileerror', () => {
      errorCount += 1;
      if (errorCount >= 6) setTileError(true);
    });
    layer.on('tileload', () => {
      errorCount = 0;
      setTileError(false);
    });

    polylineRef.current = L.polyline([], {
      color: '#ff6d2e',
      weight: 5,
      opacity: 0.9,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    mapRef.current = map;

    const observer = new ResizeObserver(() => map.invalidateSize({ animate: false }));
    observer.observe(container);
    const initialFix = setTimeout(() => map.invalidateSize({ animate: false }), 250);

    return () => {
      clearTimeout(initialFix);
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      polylineRef.current = null;
      markerRef.current = null;
      accuracyCircleRef.current = null;
      boundsRef.current = null;
      lastPointCountRef.current = 0;
      hasCenteredRef.current = false;
    };
    // Executa uma única vez: as atualizações vivem no efeito abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const polyline = polylineRef.current;
    if (!map || !polyline) return;

    const sync = syncRoutePolyline(polyline, routePoints, lastPointCountRef.current);
    lastPointCountRef.current = sync.syncedCount;

    if (routePoints.length === 0) {
      boundsRef.current = null;
    } else if (sync.rebuilt || !boundsRef.current) {
      boundsRef.current = L.latLngBounds(routePoints);
    } else {
      const firstAppended = routePoints.length - sync.appendedCount;
      for (let index = firstAppended; index < routePoints.length; index += 1) {
        boundsRef.current.extend(routePoints[index]);
      }
    }

    if (routePoints.length > 0) {
      const now = Date.now();
      const grew = sync.appendedCount > 0;

      if (routePoints.length >= 2 && boundsRef.current) {
        if (!grew || now - lastFitRef.current > FIT_THROTTLE_MS) {
          map.fitBounds(boundsRef.current, {
            padding: [20, 20],
            maxZoom: 17,
            animate: true,
          });
          lastFitRef.current = now;
        } else if (currentPos) {
          map.panTo([currentPos.lat, currentPos.lon], { animate: true });
        }
      } else {
        map.setView(routePoints[0], 16);
        hasCenteredRef.current = true;
      }
    }

    if (currentPos) {
      const latLng: RoutePoint = [currentPos.lat, currentPos.lon];

      // Só cria o marcador de posição depois de receber um fix GPS real.
      if (!markerRef.current) {
        markerRef.current = L.marker(latLng, {
          icon: createUserDotIcon(),
          keyboard: false,
        }).addTo(map);
      } else {
        markerRef.current.setLatLng(latLng);
      }

      // Círculo de precisão real (±metros) reportada pelo sensor GPS.
      const acc = currentPos.accuracy;
      if (acc != null && Number.isFinite(acc) && acc > 0) {
        if (!accuracyCircleRef.current) {
          accuracyCircleRef.current = L.circle(latLng, {
            radius: acc,
            color: '#ff6d2e',
            weight: 1,
            opacity: 0.45,
            fillColor: '#ff6d2e',
            fillOpacity: 0.12,
            interactive: false,
          }).addTo(map);
        } else {
          accuracyCircleRef.current.setLatLng(latLng);
          accuracyCircleRef.current.setRadius(acc);
        }
      } else if (accuracyCircleRef.current) {
        accuracyCircleRef.current.remove();
        accuracyCircleRef.current = null;
      }

      if (!hasCenteredRef.current) {
        map.setView(latLng, 16);
        hasCenteredRef.current = true;
      } else if (routePoints.length <= 1) {
        map.panTo(latLng, { animate: true });
      }
    } else {
      // Sem posição real: garante que nenhum pino ou círculo fantasma fique visível.
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      if (accuracyCircleRef.current) {
        accuracyCircleRef.current.remove();
        accuracyCircleRef.current = null;
      }
    }
  }, [routePoints, currentPos]);

  return (
    <div className="relative w-full rounded-2xl overflow-hidden border border-white/10 glass-panel shadow-card">
      <div className="dark-map-container">
        <div
          ref={containerRef}
          style={{ height }}
          className="relative w-full z-0 bg-[#0a0a0f]"
          role="img"
          aria-label={
            hasRealFix
              ? `Mapa da rota com ${routePoints.length} pontos registrados`
              : 'Mapa aguardando sinal GPS real'
          }
        />
      </div>

      {!hasRealFix && !tileError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0a0a0f]/92 backdrop-blur-sm z-[500] px-6 text-center pointer-events-none">
          <span className="w-8 h-8 rounded-full border-2 border-[#ff6d2e]/30 border-t-[#ff6d2e] animate-spin" />
          <span className="text-white text-sm font-bold">Aguardando sinal GPS real…</span>
          <span className="text-slate-400 text-[11px] leading-relaxed">
            O marcador só aparece depois que o aparelho confirmar sua localização real.
          </span>
        </div>
      )}

      {tileError && hasRealFix && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-[#0a0a0f]/95 z-[500] pointer-events-none">
          <span className="text-white text-sm font-semibold">Mapa indisponível offline</span>
          <span className="text-slate-400 text-xs">A rota continua sendo gravada normalmente</span>
        </div>
      )}

      {live && hasRealFix && (
        <div className="absolute top-2 right-2 z-[500] px-2.5 py-1 rounded-full bg-black/75 backdrop-blur-md border border-white/10 text-[10px] font-bold text-[#ff6d2e] flex items-center gap-1.5 pointer-events-none">
          <span className="w-1.5 h-1.5 rounded-full bg-[#ff6d2e] animate-ping" aria-hidden="true" />
          <span>
            GPS ao vivo
            {currentPos?.accuracy != null ? ` · ±${Math.round(currentPos.accuracy)} m` : ''}
          </span>
        </div>
      )}
    </div>
  );
}

export default RouteMapInner;
