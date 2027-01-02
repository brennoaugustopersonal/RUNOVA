import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  getStoredRuns,
  getSettings,
  saveRunWithResult,
  deleteRun as deleteRunFromStorage,
  updateRun as updateRunInStorage,
  importRuns,
  clearStoredRuns,
} from '../services/storageService';
import { computeStats } from '../services/statsService';
import { calculatePace, calculateSpeed } from '../utils/calculations';
import { isPaceReliable } from '../services/runEngine';
import { fetchElevationGain } from '../services/elevationService';
import { reverseGeocode } from '../services/weatherService';
import type { RunRecord, RunState, RunStats } from '../types/domain';

export interface UseRunHistoryResult {
  runs: RunRecord[];
  stats: RunStats;
  addRun: (activeRunState: RunState) => RunRecord;
  updateRun: (runId: string, patch: Partial<RunRecord>) => RunRecord | null;
  deleteRun: (runId: string) => void;
  importHistory: (incoming: RunRecord[]) => void;
  clearHistory: () => void;
  storageError: string | null;
  dismissStorageError: () => void;
}

export function useRunHistory(): UseRunHistoryResult {
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [storageError, setStorageError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    setRuns(getStoredRuns());
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const addRun = useCallback((activeRunState: RunState): RunRecord => {
    // Tempo em movimento é a base honesta de ritmo e velocidade médios:
    // usar o tempo total transformaria uma pausa longa em ritmo de 60'/km.
    const movingSeconds = Math.round(
      activeRunState.movingSeconds > 0 ? activeRunState.movingSeconds : 0
    );
    const distanceKm = activeRunState.currentDistanceKm;
    // Ritmo fantasma: 50 m em 4 s daria 1'20"/km. Abaixo de 100 m + 30 s
    // em movimento o ritmo exibe "--" em vez de recorde mundial.
    const reliable = isPaceReliable(distanceKm, movingSeconds);

    const settings = getSettings();
    const runData = {
      distanceKm,
      targetDistanceKm: activeRunState.targetDistanceKm,
      durationSeconds: Math.round(activeRunState.elapsedSeconds),
      movingSeconds,
      targetDurationSeconds: activeRunState.targetDurationSeconds,
      paceMinKm: reliable ? calculatePace(distanceKm, movingSeconds) : 0,
      targetPaceMinKm: activeRunState.targetPaceMinKm,
      speedKmh: reliable ? calculateSpeed(distanceKm, movingSeconds) : 0,
      calories: activeRunState.calories,
      completedGoal: activeRunState.isFreeRun
        ? distanceKm >= 0.5
        : activeRunState.targetDistanceKm > 0 &&
          activeRunState.currentDistanceKm >= activeRunState.targetDistanceKm,
      routePoints: activeRunState.routePoints || [],
      waypoints: activeRunState.waypoints || [],
      pauseEvents: activeRunState.pauseEvents || [],
      metricSamples: activeRunState.metricSamples || [],
      splits: activeRunState.splits || [],
      heartRateHistory: activeRunState.heartRateHistory || [],
      mode: activeRunState.mode || 'gps',
      speedMultiplier: activeRunState.speedMultiplier || 1,
      elevationGainM: activeRunState.elevationGainM || 0,
      workoutType: activeRunState.workoutType,
      workoutTitle: activeRunState.workoutTitle ?? null,
      isFreeRun: Boolean(activeRunState.isFreeRun),
      ghostRunId: activeRunState.ghostPacer?.runId ?? null,
      shoeId: settings.defaultShoeId ?? null,
    };

    const result = saveRunWithResult(runData);
    if (result.error === 'zero_run') return result.run;
    setRuns(result.runs.length > 0 ? result.runs : [result.run]);

    if (!result.ok) {
      setStorageError(
        'Não foi possível salvar no armazenamento local. Libere espaço ou exporte seu histórico.'
      );
    } else if (result.warning === 'storage_trimmed') {
      setStorageError('Espaço quase cheio — rotas antigas foram reduzidas para liberar memória.');
    }

    // Enriquecimento em segundo plano com APIs gratuitas (elevação + local).
    const saved = result.run;
    if (result.ok && saved && runData.mode === 'gps' && runData.routePoints.length >= 2) {
      void (async () => {
        try {
          const [firstLat, firstLon] = runData.routePoints[0];
          const [gain, geo] = await Promise.all([
            runData.elevationGainM > 0
              ? Promise.resolve(runData.elevationGainM)
              : fetchElevationGain(runData.routePoints),
            firstLat != null ? reverseGeocode(firstLat, firstLon) : Promise.resolve(null),
          ]);

          if (!mountedRef.current) return;
          if (gain > 0 || geo?.label) {
            const updated = updateRunInStorage(saved.id, {
              ...(gain > 0 ? { elevationGainM: gain } : {}),
              ...(geo?.label ? { locationLabel: geo.label } : {}),
            });
            setRuns(updated);
          }
        } catch {
          // enriquecimento é best-effort — nunca compromete a corrida salva
        }
      })();
    }

    return saved;
  }, []);

  const updateRun = useCallback((runId: string, patch: Partial<RunRecord>): RunRecord | null => {
    const updatedList = updateRunInStorage(runId, patch);
    setRuns(updatedList);
    return updatedList.find((r) => r.id === runId) ?? null;
  }, []);

  const deleteRun = useCallback((runId: string) => {
    setRuns(deleteRunFromStorage(runId));
  }, []);

  const importHistory = useCallback((incoming: RunRecord[]) => {
    setRuns(importRuns(incoming));
  }, []);

  const clearHistory = useCallback(() => {
    setRuns(clearStoredRuns());
  }, []);

  const dismissStorageError = useCallback(() => setStorageError(null), []);

  const stats = useMemo(() => computeStats(runs), [runs]);

  return {
    runs,
    stats,
    addRun,
    updateRun,
    deleteRun,
    importHistory,
    clearHistory,
    storageError,
    dismissStorageError,
  };
}
