import type { RoutePoint, RunRecord, Split } from '../types/domain';
import {
  calculateCalories,
  calculateHaversineDistance,
  calculatePace,
  calculateSpeed,
} from '../utils/calculations';
import { getSettings } from './storageService';

export interface GpxParseResult {
  runs: RunRecord[];
  error?: string;
}

const MAX_GPX_POINTS = 5000;

function computeSplitsFromTrack(
  cumulativeKm: number[],
  timestampsMs: number[]
): Split[] {
  const splits: Split[] = [];
  if (cumulativeKm.length < 2) return splits;
  const startMs = timestampsMs[0];
  let prevSplitMs = startMs;
  let nextKm = 1;

  for (let i = 1; i < cumulativeKm.length; i++) {
    while (cumulativeKm[i] >= nextKm) {
      const durationSeconds = Math.max(1, Math.round((timestampsMs[i] - prevSplitMs) / 1000));
      splits.push({
        km: nextKm,
        durationSeconds,
        paceMinKm: calculatePace(1, durationSeconds),
        isBest: false,
      });
      prevSplitMs = timestampsMs[i];
      nextKm++;
    }
  }

  const paces = splits.map((s) => s.paceMinKm).filter((p) => p > 0);
  const best = paces.length > 0 ? Math.min(...paces) : 0;
  return splits.map((s) => ({ ...s, isBest: s.paceMinKm > 0 && s.paceMinKm === best }));
}

/**
 * Converte um arquivo GPX em registro(s) RUNOVA usando DOMParser em modo XML
 * seguro (sem execução de scripts nem injeção HTML).
 */
export function parseGpxToRuns(xmlText: string, fallbackName = 'Importação GPX'): GpxParseResult {
  if (!xmlText || !xmlText.trim()) {
    return { runs: [], error: 'Arquivo GPX vazio.' };
  }

  if (typeof DOMParser === 'undefined') {
    return { runs: [], error: 'Leitura de GPX não suportada neste ambiente.' };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    return { runs: [], error: 'Arquivo GPX inválido ou corrompido.' };
  }

  const tracks = Array.from(doc.getElementsByTagName('trk'));
  const trackNodes = tracks.length > 0 ? tracks : [doc.documentElement];
  const weightKg = getSettings().weightKg || 72;
  const runs: RunRecord[] = [];

  for (let t = 0; t < trackNodes.length; t++) {
    const trk = trackNodes[t];
    const nameNode = trk.getElementsByTagName('name')[0];
    const trackName = (nameNode?.textContent || fallbackName).trim().slice(0, 80);
    const pointNodes = Array.from(trk.getElementsByTagName('trkpt'));
    if (pointNodes.length < 2) continue;

    const routePoints: RoutePoint[] = [];
    const cumulativeKm: number[] = [];
    const timestampsMs: number[] = [];
    let totalKm = 0;
    let elevationGainM = 0;
    let prevLat: number | null = null;
    let prevLon: number | null = null;
    let prevEle: number | null = null;
    let validTimestamps = 0;

    for (const pt of pointNodes) {
      const lat = Number(pt.getAttribute('lat'));
      const lon = Number(pt.getAttribute('lon'));
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;

      if (prevLat !== null && prevLon !== null) {
        const segKm = calculateHaversineDistance(prevLat, prevLon, lat, lon);
        if (segKm >= 0 && segKm < 2) {
          totalKm += segKm;
        }
      }

      const eleNode = pt.getElementsByTagName('ele')[0];
      const eleVal = eleNode ? Number(eleNode.textContent) : NaN;
      if (Number.isFinite(eleVal)) {
        if (prevEle !== null && eleVal > prevEle && eleVal - prevEle < 30) {
          elevationGainM += eleVal - prevEle;
        }
        prevEle = eleVal;
      }

      const timeNode = pt.getElementsByTagName('time')[0];
      const ts = timeNode?.textContent ? Date.parse(timeNode.textContent) : NaN;
      if (!Number.isNaN(ts)) validTimestamps++;
      timestampsMs.push(Number.isNaN(ts) ? 0 : ts);

      routePoints.push([lat, lon]);
      cumulativeKm.push(totalKm);
      prevLat = lat;
      prevLon = lon;
    }

    if (routePoints.length < 2 || totalKm <= 0.01) continue;

    const hasTimestamps =
      validTimestamps >= 2 && timestampsMs[0] > 0 && timestampsMs[timestampsMs.length - 1] > timestampsMs[0];
    const durationSeconds = hasTimestamps
      ? Math.max(1, Math.round((timestampsMs[timestampsMs.length - 1] - timestampsMs[0]) / 1000))
      : Math.max(60, Math.round(totalKm * 6 * 60));

    const dateIso =
      hasTimestamps && timestampsMs[0] > 0
        ? new Date(timestampsMs[0]).toISOString()
        : new Date().toISOString();

    const step = routePoints.length > MAX_GPX_POINTS ? Math.ceil(routePoints.length / MAX_GPX_POINTS) : 1;
    const trimmedRoute =
      step > 1
        ? routePoints.filter((_, idx) => idx % step === 0 || idx === routePoints.length - 1)
        : routePoints;

    const splits = hasTimestamps ? computeSplitsFromTrack(cumulativeKm, timestampsMs) : [];
    const paceMinKm = calculatePace(totalKm, durationSeconds);
    const speedKmh = calculateSpeed(totalKm, durationSeconds);
    const calories = Math.round(calculateCalories(totalKm, durationSeconds, weightKg, 1));

    runs.push({
      id: `gpx-${Date.now()}-${t}-${Math.random().toString(36).slice(2, 6)}`,
      schemaVersion: 2,
      date: dateIso,
      distanceKm: totalKm,
      targetDistanceKm: totalKm,
      durationSeconds,
      movingSeconds: durationSeconds,
      targetDurationSeconds: durationSeconds,
      paceMinKm,
      targetPaceMinKm: paceMinKm,
      speedKmh,
      calories,
      completedGoal: true,
      routePoints: trimmedRoute,
      splits,
      heartRateHistory: [],
      mode: 'gps',
      speedMultiplier: 1,
      elevationGainM: Math.round(elevationGainM),
      weather: null,
      locationLabel: trackName,
      workoutType: 'free',
      workoutTitle: trackName,
      source: 'gpx',
    });
  }

  if (runs.length === 0) {
    return { runs: [], error: 'Nenhuma rota válida encontrada no arquivo GPX.' };
  }

  return { runs };
}
