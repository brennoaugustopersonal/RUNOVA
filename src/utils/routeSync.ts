import type { RoutePoint } from '../types/domain';

export interface RoutePolylineLike {
  setLatLngs: (points: RoutePoint[]) => unknown;
  addLatLng: (point: RoutePoint) => unknown;
}

export interface RouteSyncResult {
  syncedCount: number;
  appendedCount: number;
  rebuilt: boolean;
}

/**
 * Sincroniza uma polyline com o histórico imutável de pontos da corrida.
 *
 * Invariante do RunState: pontos já gravados nunca são editados em-place;
 * compressão/troca de rota reduz o comprimento ou substitui o array. Quando
 * o array só cresceu, portanto, basta anexar o delta em vez de reprocessar
 * milhares de coordenadas a cada fix de GPS.
 */
export function syncRoutePolyline(
  polyline: RoutePolylineLike,
  routePoints: RoutePoint[],
  previousCount: number
): RouteSyncResult {
  const canAppend = previousCount > 0 && routePoints.length > previousCount;

  if (canAppend) {
    for (let index = previousCount; index < routePoints.length; index += 1) {
      polyline.addLatLng(routePoints[index]);
    }
    return { syncedCount: routePoints.length, appendedCount: routePoints.length - previousCount, rebuilt: false };
  }

  polyline.setLatLngs(routePoints);
  return { syncedCount: routePoints.length, appendedCount: 0, rebuilt: true };
}
