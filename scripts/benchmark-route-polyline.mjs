import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  pretendToBeVisual: true,
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', {
  value: dom.window.navigator,
  configurable: true,
});

const L = (await import('leaflet')).default;
const POINTS = Array.from({ length: 3000 }, (_, index) => [
  -23.5874 + index * 0.00001,
  -46.6576 + index * 0.00001,
]);

function time(label, fn) {
  const start = performance.now();
  fn();
  return { label, ms: Number((performance.now() - start).toFixed(2)) };
}

const legacyPolyline = time('legacy_setLatLngs_cumulative', () => {
  const line = L.polyline([], {});
  for (let count = 1; count <= POINTS.length; count += 1) {
    line.setLatLngs(POINTS.slice(0, count));
  }
});

const incrementalPolyline = time('incremental_addLatLng_cumulative', () => {
  const line = L.polyline([], {});
  for (const point of POINTS) line.addLatLng(point);
});

const legacyBounds = time('legacy_bounds_cumulative', () => {
  for (let count = 1; count <= POINTS.length; count += 1) {
    L.latLngBounds(POINTS.slice(0, count));
  }
});

const incrementalBounds = time('incremental_bounds_cumulative', () => {
  const bounds = L.latLngBounds([POINTS[0]]);
  for (const point of POINTS.slice(1)) bounds.extend(point);
});

const results = [legacyPolyline, incrementalPolyline, legacyBounds, incrementalBounds];
console.log(JSON.stringify({
  points: POINTS.length,
  results,
  ratios: {
    polyline: Number((legacyPolyline.ms / Math.max(incrementalPolyline.ms, 0.01)).toFixed(1)),
    bounds: Number((legacyBounds.ms / Math.max(incrementalBounds.ms, 0.01)).toFixed(1)),
  },
}, null, 2));
