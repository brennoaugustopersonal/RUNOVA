import { describe, expect, it, vi } from 'vitest';
import { syncRoutePolyline } from '../utils/routeSync';
import type { RoutePoint } from '../types/domain';

function makePolyline() {
  return {
    setLatLngs: vi.fn(),
    addLatLng: vi.fn(),
  };
}

describe('syncRoutePolyline', () => {
  it('faz sincronização completa na primeira rota', () => {
    const polyline = makePolyline();
    const points: RoutePoint[] = [[-23.1, -46.1], [-23.2, -46.2]];

    const result = syncRoutePolyline(polyline, points, 0);

    expect(polyline.setLatLngs).toHaveBeenCalledWith(points);
    expect(polyline.addLatLng).not.toHaveBeenCalled();
    expect(result).toEqual({ syncedCount: 2, appendedCount: 0, rebuilt: true });
  });

  it('anexa apenas o delta quando a rota cresce de forma append-only', () => {
    const polyline = makePolyline();
    const points = Array.from({ length: 3002 }, (_, index) => [
      -23 + index * 0.00001,
      -46 + index * 0.00001,
    ] as RoutePoint);

    const result = syncRoutePolyline(polyline, points, 3000);

    expect(polyline.setLatLngs).not.toHaveBeenCalled();
    expect(polyline.addLatLng).toHaveBeenCalledTimes(2);
    expect(polyline.addLatLng).toHaveBeenNthCalledWith(1, points[3000]);
    expect(polyline.addLatLng).toHaveBeenNthCalledWith(2, points[3001]);
    expect(result).toEqual({ syncedCount: 3002, appendedCount: 2, rebuilt: false });
  });

  it('reconstrói quando compressão ou substituição quebra o invariante append-only', () => {
    const polyline = makePolyline();
    const compressed: RoutePoint[] = [[-23.1, -46.1]];

    const result = syncRoutePolyline(polyline, compressed, 3000);

    expect(polyline.setLatLngs).toHaveBeenCalledWith(compressed);
    expect(polyline.addLatLng).not.toHaveBeenCalled();
    expect(result.rebuilt).toBe(true);
  });
});
