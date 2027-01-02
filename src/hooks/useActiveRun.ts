import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createInitialRunState,
  tickGpsRun,
  processGpsUpdate,
  type RunStartOptions,
} from '../services/runEngine';
import { soundService } from '../services/soundService';
import { voiceService } from '../services/voiceService';
import { triggerHaptic } from '../services/hapticService';
import { bluetoothHrService } from '../services/bluetoothHrService';
import { getActiveWorkoutStep } from '../services/workoutService';
import { markPlanWorkoutCompleted } from '../services/trainingPlans';
import {
  saveActiveRunSnapshot,
  loadActiveRunSnapshot,
  clearActiveRunSnapshot,
  getSettings,
} from '../services/storageService';
import { motionService } from '../services/motionService';
import type { ActiveRunSnapshot, RunMode, RunState } from '../types/domain';

const SPEED_OPTIONS = [1, 2, 3, 5, 10];
const SNAPSHOT_INTERVAL_MS = 5000;
const PACE_ALERT_INTERVAL_MS = 120000;

/**
 * Zera o rastreamento de GPS: usado ao retomar uma corrida, quando a posição
 * antiga não pode servir de referência — o salto até a posição atual não é
 * distância percorrida.
 */
function resetGpsTracking(state: RunState): RunState {
  return {
    ...state,
    lastPosition: null,
    displayPosition: null,
    lastGpsTimestamp: null,
    lastGpsFixTs: null,
    lastMovementTs: null,
    gpsFixCount: 0,
    gpsPositionWindow: [],
    gpsReanchorPending: false,
    isStationary: true,
    speedKmh: 0,
    currentPaceMinKm: 0,
    rollingPaces: [],
    speedEvidence: [],
    currentSpeedMps: 0,
    paceBand: 'unknown',
    gpsDegraded: false,
    gpsErrorCode: null,
    gpsErrorMessage: null,
  };
}

type RunCompletedHandler = (state: RunState) => void;

export interface UseActiveRunResult {
  runState: RunState | null;
  showCountdown: boolean;
  resumeAvailable: ActiveRunSnapshot | null;
  requestStartRun: (
    targetDistanceKm: number,
    targetDurationMinutes: number,
    mode?: RunMode,
    options?: RunStartOptions
  ) => void;
  handleCountdownComplete: () => void;
  resumeInterruptedRun: () => void;
  discardInterruptedRun: () => void;
  pauseRun: () => void;
  resumeRun: () => void;
  toggleSpeedMultiplier: () => void;
  finishRun: () => void;
  resetRun: () => void;
  connectBluetoothHr: () => Promise<boolean>;
  disconnectBluetoothHr: () => Promise<void>;
}

export function useActiveRun(onRunCompleted?: RunCompletedHandler): UseActiveRunResult {
  const [runState, setRunState] = useState<RunState | null>(null);
  const [showCountdown, setShowCountdown] = useState(false);
  const [resumeAvailable, setResumeAvailable] = useState<ActiveRunSnapshot | null>(null);

  const pendingConfigRef = useRef<{
    targetDistanceKm: number;
    targetDurationMinutes: number;
    mode: RunMode;
    options?: RunStartOptions;
  } | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const watchGpsRef = useRef<number | null>(null);
  const completedRef = useRef(false);
  const onRunCompletedRef = useRef(onRunCompleted);
  const completeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSplitCountRef = useRef(0);
  const prevWorkoutStepRef = useRef(-1);
  const lastSnapshotSigRef = useRef('');
  const gpsSignalStateRef = useRef<'ok' | 'degraded'>('ok');
  const runStateRef = useRef<RunState | null>(runState);
  const lastTickTsRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const snapshotTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastPaceAlertRef = useRef(0);
  const motionStoppedStreakRef = useRef(0);
  const motionMovingStreakRef = useRef(0);
  const lastAutoResumeTsRef = useRef(0);
  const lastPaceBandRef = useRef<'fast' | 'slow' | 'on-pace' | 'unknown' | null>(null);

  onRunCompletedRef.current = onRunCompleted;
  runStateRef.current = runState;

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
      }
    } catch {
      // sentinel já pode ter sido liberado pelo sistema
    } finally {
      wakeLockRef.current = null;
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      if (navigator.wakeLock && !wakeLockRef.current) {
        const sentinel = await navigator.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
        sentinel.addEventListener('release', () => {
          wakeLockRef.current = null;
        });
      }
    } catch {
      // Wake Lock pode falhar em navegadores sem suporte ou com bateria baixa
    }
  }, []);

  // Restaura corrida incompleta após queda ou recarregamento
  useEffect(() => {
    const snap = loadActiveRunSnapshot();
    if (
      snap?.runState &&
      (snap.runState.status === 'running' || snap.runState.status === 'paused')
    ) {
      setResumeAvailable(snap);
    }
  }, []);

  useEffect(
    () => () => {
      if (completeTimeoutRef.current) clearTimeout(completeTimeoutRef.current);
      if (snapshotTimerRef.current) clearInterval(snapshotTimerRef.current);
      if (timerRef.current) clearInterval(timerRef.current);
      if (watchGpsRef.current != null && 'geolocation' in navigator) {
        try {
          navigator.geolocation.clearWatch(watchGpsRef.current);
        } catch {
          // limpeza best-effort no unmount
        }
        watchGpsRef.current = null;
      }
      void releaseWakeLock();
    },
    [releaseWakeLock]
  );

  // Reobtém o wake lock ao voltar para a aba e ressincroniza o relógio
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (runStateRef.current?.status === 'running') {
          void requestWakeLock();
          lastTickTsRef.current = performance.now();
        }
      } else if (runStateRef.current) {
        // Salva imediatamente ao sair — celular pode encerrar a aba a qualquer momento
        saveActiveRunSnapshot(runStateRef.current);
      }
    };
    const onPageHide = () => {
      if (runStateRef.current) saveActiveRunSnapshot(runStateRef.current);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [requestWakeLock]);

  // Confirma antes de sair durante uma corrida ativa
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      const status = runStateRef.current?.status;
      if (status === 'running' || status === 'paused') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  // Persiste periodicamente a corrida em andamento (com throttle por delta real)
  const runStatus = runState?.status;
  useEffect(() => {
    const isActive = runStatus === 'running' || runStatus === 'paused';
    if (!isActive) return undefined;

    const persistIfChanged = () => {
      const current = runStateRef.current;
      if (!current) return;
      const sig = `${current.status}|${Math.floor(current.elapsedSeconds)}|${current.currentDistanceKm.toFixed(3)}|${current.splits.length}`;
      if (sig === lastSnapshotSigRef.current) return;
      lastSnapshotSigRef.current = sig;
      saveActiveRunSnapshot(current);
    };

    persistIfChanged();
    snapshotTimerRef.current = setInterval(persistIfChanged, SNAPSHOT_INTERVAL_MS);

    return () => {
      if (snapshotTimerRef.current) {
        clearInterval(snapshotTimerRef.current);
        snapshotTimerRef.current = null;
      }
    };
  }, [runStatus]);

  const requestStartRun = useCallback(
    (
      targetDistanceKm: number,
      targetDurationMinutes: number,
      mode: RunMode = 'gps',
      options?: RunStartOptions
    ) => {
      pendingConfigRef.current = { targetDistanceKm, targetDurationMinutes, mode, options };
      setShowCountdown(true);
    },
    []
  );

  const handleCountdownComplete = useCallback(() => {
    setShowCountdown(false);
    if (!pendingConfigRef.current) return;
    const { targetDistanceKm, targetDurationMinutes, mode, options } = pendingConfigRef.current;

    completedRef.current = false;
    prevSplitCountRef.current = 0;
    prevWorkoutStepRef.current = options?.intervalSteps?.length ? 0 : -1;
    lastSnapshotSigRef.current = '';
    gpsSignalStateRef.current = 'ok';
    lastPaceAlertRef.current = Date.now();
    lastPaceBandRef.current = null;
    lastTickTsRef.current = performance.now();

    soundService.playStartSound();
    voiceService.speakStart();
    triggerHaptic('success');

    const settings = getSettings();
    const mergedOptions: RunStartOptions = {
      ...(options || {}),
      startOnMotion: options?.startOnMotion ?? settings.startOnMotionEnabled ?? false,
      autoPause: options?.autoPause ?? settings.autoPauseEnabled ?? false,
    };
    const needsMergedOptions = Boolean(
      options || mergedOptions.startOnMotion || mergedOptions.autoPause
    );
    const initialState = needsMergedOptions
      ? createInitialRunState(targetDistanceKm, targetDurationMinutes, mode, mergedOptions)
      : createInitialRunState(targetDistanceKm, targetDurationMinutes, mode);
    initialState.status = 'running';
    initialState.startedAt = Date.now();
    setRunState(initialState);
    setResumeAvailable(null);
    void requestWakeLock();
  }, [requestWakeLock]);

  const resumeInterruptedRun = useCallback(() => {
    if (!resumeAvailable?.runState) return;
    completedRef.current = false;
    prevSplitCountRef.current = resumeAvailable.runState.splits?.length || 0;
    gpsSignalStateRef.current = 'ok';
    lastTickTsRef.current = performance.now();

    const restored = resumeAvailable.runState;
    const now = Date.now();
    setRunState(
      resetGpsTracking({
        ...restored,
        status: 'paused', // retoma pausada para o usuário decidir quando continuar
        // Recalibra o relógio de parede: o tempo entre a queda e a restauração
        // não é corrida, e o startedAt original produziria um tempo inflado.
        startedAt: now - Math.max(0, restored.elapsedSeconds) * 1000,
        pausedAccumMs: 0,
        pausedAtMs: now,
      })
    );
    setResumeAvailable(null);
    voiceService.speak('Corrida restaurada. Toque em continuar quando estiver pronto.');
    triggerHaptic('medium');
  }, [resumeAvailable]);

  const discardInterruptedRun = useCallback(() => {
    clearActiveRunSnapshot();
    setResumeAvailable(null);
  }, []);

  const pauseRun = useCallback((source: 'manual' | 'auto' = 'manual') => {
    // Handlers React passam o MouseEvent como primeiro argumento; só valores
    // explícitos vindos da máquina de movimento podem marcar pausa automática.
    const pauseOrigin: 'manual' | 'auto' = source === 'auto' ? 'auto' : 'manual';
    soundService.playPauseSound();
    if (pauseOrigin !== 'auto') voiceService.speakPause();
    triggerHaptic('medium');
    lastTickTsRef.current = null;
    void releaseWakeLock();
    setRunState((prev) => {
      if (!prev || prev.status === 'paused') return prev;
      const now = Date.now();
      return {
        ...prev,
        status: 'paused',
        pausedAtMs: now,
        isStationary: true,
        speedKmh: 0,
        currentPaceMinKm: 0,
        currentSpeedMps: 0,
        pauseSource: pauseOrigin,
        pauseEvents: [
          ...(prev.pauseEvents || []),
          {
            type: pauseOrigin === 'auto' ? ('auto_pause' as const) : ('manual_pause' as const),
            timestampMs: now,
            elapsedSeconds: prev.elapsedSeconds,
          },
        ],
      };
    });
  }, [releaseWakeLock]);

  const resumeRun = useCallback(() => {
    soundService.playStartSound();
    voiceService.speakResume();
    triggerHaptic('medium');
    lastTickTsRef.current = performance.now();
    void requestWakeLock();
    setRunState((prev) => {
      if (!prev || prev.status === 'running') return prev;
      const pausedFor = prev.pausedAtMs != null ? Math.max(0, Date.now() - prev.pausedAtMs) : 0;
      const now = Date.now();
      return resetGpsTracking({
        ...prev,
        status: 'running',
        pausedAccumMs: (prev.pausedAccumMs || 0) + pausedFor,
        pausedAtMs: null,
        pauseSource: null,
        pauseEvents: [
          ...(prev.pauseEvents || []),
          {
            type: prev.pauseSource === 'auto' ? ('auto_resume' as const) : ('manual_resume' as const),
            timestampMs: now,
            elapsedSeconds: prev.elapsedSeconds,
          },
        ],
      });
    });
  }, [requestWakeLock]);

  const toggleSpeedMultiplier = useCallback(() => {
    triggerHaptic('light');
    setRunState((prev) => {
      if (!prev) return null;
      const idx = SPEED_OPTIONS.indexOf(prev.speedMultiplier);
      return { ...prev, speedMultiplier: SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] };
    });
  }, []);

  const completeRun = useCallback(
    (stateToSave: RunState | null) => {
      if (completedRef.current || !stateToSave) return;
      completedRef.current = true;
      clearActiveRunSnapshot();
      lastSnapshotSigRef.current = '';
      if (stateToSave.planWorkoutId) {
        markPlanWorkoutCompleted(stateToSave.planWorkoutId);
      }
      void releaseWakeLock();
      soundService.playCelebrationSound();
      voiceService.speakFinish(stateToSave.currentDistanceKm ?? 0);
      triggerHaptic('heavy');

      const completedState: RunState = {
        ...stateToSave,
        status: 'completed',
        progressPercent: 100,
      };
      onRunCompletedRef.current?.(completedState);
      setRunState(completedState);
    },
    [releaseWakeLock]
  );

  const finishRun = useCallback(() => {
    if (completedRef.current) return;
    completeRun(runStateRef.current);
  }, [completeRun]);

  const resetRun = useCallback(() => {
    completedRef.current = false;
    prevSplitCountRef.current = 0;
    gpsSignalStateRef.current = 'ok';
    lastTickTsRef.current = null;
    if (completeTimeoutRef.current) {
      clearTimeout(completeTimeoutRef.current);
      completeTimeoutRef.current = null;
    }
    clearActiveRunSnapshot();
    void releaseWakeLock();
    setRunState(null);
    setShowCountdown(false);
  }, [releaseWakeLock]);

  const connectBluetoothHr = useCallback(async () => {
    if (!bluetoothHrService.isSupported()) {
      throw new Error('Bluetooth não suportado');
    }
    await bluetoothHrService.requestDevice();
    bluetoothHrService.onHeartRate = (hr: number) => {
      setRunState((prev) => (prev ? { ...prev, heartRateBpm: hr, bluetoothHrConnected: true } : prev));
    };
    bluetoothHrService.onDisconnect = () => {
      setRunState((prev) =>
        prev ? { ...prev, bluetoothHrConnected: false, heartRateBpm: 0 } : prev
      );
    };
    await bluetoothHrService.connect();
    return true;
  }, []);

  const disconnectBluetoothHr = useCallback(async () => {
    await bluetoothHrService.disconnect();
    setRunState((prev) =>
      prev ? { ...prev, bluetoothHrConnected: false, heartRateBpm: 0 } : prev
    );
  }, []);

  // Observador de GPS — ativo apenas quando o modo é explicitamente 'gps'
  const runMode = runState?.mode;
  useEffect(() => {
    if (runStatus !== 'running' || runMode !== 'gps' || !('geolocation' in navigator)) {
      return undefined;
    }

    watchGpsRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed } = pos.coords;

        setRunState((prev) => {
          if (!prev || prev.status !== 'running' || prev.mode !== 'gps') return prev;
          // Toda a filtragem (precisão, jitter, parada) vive no motor —
          // aqui só repassamos o fix bruto, inclusive a velocidade Doppler.
          return (
            processGpsUpdate(prev, latitude, longitude, accuracy, pos.timestamp, speed) ?? prev
          );
        });
      },
      (err: GeolocationPositionError) => {
        // Nunca cai para simulação: sinaliza o motivo exato para a UI orientar.
        const code = typeof err?.code === 'number' ? err.code : 0;
        const message =
          code === 1
            ? 'Permissão de localização negada. Libere nas configurações do navegador.'
            : code === 2
              ? 'GPS indisponível (indoor/sem sinal). Vá para área aberta.'
              : code === 3
                ? 'Tempo esgotado aguardando GPS. Tentando novamente…'
                : 'Sinal GPS fraco. Continuando com precisão reduzida.';
        setRunState((prev) =>
          prev?.mode === 'gps'
            ? { ...prev, gpsDegraded: true, gpsErrorCode: code, gpsErrorMessage: message }
            : prev
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 1000 }
    );

    return () => {
      if (watchGpsRef.current != null) {
        navigator.geolocation.clearWatch(watchGpsRef.current);
        watchGpsRef.current = null;
      }
    };
  }, [runStatus, runMode]);

  // Sensores de movimento: auto-pausa com histerese e apoio ao start-on-motion.
  // O GPS continua sendo a fonte de verdade para iniciar distância/tempo.
  const motionRelevant = Boolean(runState?.autoPauseEnabled || runState?.waitingForMotion);
  useEffect(() => {
    if (!motionRelevant || !motionService.isSupported()) return undefined;
    motionStoppedStreakRef.current = 0;
    motionMovingStreakRef.current = 0;

    const started = motionService.start((event) => {
      if (event.kind === 'moving') {
        motionMovingStreakRef.current += 1;
        motionStoppedStreakRef.current = 0;
      } else if (event.kind === 'stationary') {
        motionStoppedStreakRef.current += 1;
        motionMovingStreakRef.current = 0;
      }

      setRunState((prev) => {
        if (!prev) return prev;

        // Retomada automática: 3 evidências consecutivas de movimento.
        if (
          prev.status === 'paused' &&
          prev.pauseSource === 'auto' &&
          event.kind === 'moving' &&
          motionMovingStreakRef.current >= 3
        ) {
          const now = Date.now();
          const pausedFor = prev.pausedAtMs != null ? Math.max(0, now - prev.pausedAtMs) : 0;
          lastTickTsRef.current = performance.now();
          void requestWakeLock();
          return resetGpsTracking({
            ...prev,
            status: 'running',
            pausedAccumMs: (prev.pausedAccumMs || 0) + pausedFor,
            pausedAtMs: null,
            pauseSource: null,
            pauseEvents: [
              ...(prev.pauseEvents || []),
              { type: 'auto_resume' as const, timestampMs: now, elapsedSeconds: prev.elapsedSeconds },
            ],
          });
        }

        // Pausa automática: 10 evidências paradas + GPS parado há pelo menos 8 s.
        const now = Date.now();
        const stoppedForMs = prev.lastMovementTs != null ? now - prev.lastMovementTs : Infinity;
        if (
          prev.status === 'running' &&
          prev.autoPauseEnabled &&
          !prev.waitingForMotion &&
          event.kind === 'stationary' &&
          motionStoppedStreakRef.current >= 10 &&
          stoppedForMs >= 8000
        ) {
          lastTickTsRef.current = null;
          void releaseWakeLock();
          return {
            ...prev,
            status: 'paused',
            pausedAtMs: now,
            isStationary: true,
            speedKmh: 0,
            currentPaceMinKm: 0,
            currentSpeedMps: 0,
            pauseSource: 'auto',
            pauseEvents: [
              ...(prev.pauseEvents || []),
              { type: 'auto_pause' as const, timestampMs: now, elapsedSeconds: prev.elapsedSeconds },
            ],
          };
        }

        return prev;
      });
    });

    if (!started) return undefined;
    return () => motionService.stop();
  }, [motionRelevant, releaseWakeLock, requestWakeLock]);

  // Timer baseado em relógio real — resistente ao throttling em segundo plano
  useEffect(() => {
    if (runStatus !== 'running') {
      lastTickTsRef.current = null;
      return undefined;
    }

    lastTickTsRef.current = performance.now();
    timerRef.current = setInterval(() => {
      setRunState((prev) => {
        if (!prev || prev.status !== 'running') return prev;
        const now = performance.now();
        const last = lastTickTsRef.current ?? now;
        let deltaSec = (now - last) / 1000;
        lastTickTsRef.current = now;
        if (!Number.isFinite(deltaSec) || deltaSec < 0) deltaSec = 1;

        // Relógio de parede: o tempo de uma corrida real não pode encolher
        // porque o navegador suspendeu a aba em segundo plano.
        const wallElapsed =
          prev.startedAt != null
            ? (Date.now() - prev.startedAt - (prev.pausedAccumMs || 0)) / 1000
            : prev.elapsedSeconds + deltaSec;
        return tickGpsRun(prev, Math.max(0, wallElapsed - prev.elapsedSeconds));
      });
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [runStatus]);

  // Conclusão automática quando o motor marca a corrida como completa
  useEffect(() => {
    if (runStatus !== 'completed' || completedRef.current) return undefined;
    completeTimeoutRef.current = setTimeout(() => {
      completeRun(runStateRef.current);
    }, 100);
    return () => {
      if (completeTimeoutRef.current) {
        clearTimeout(completeTimeoutRef.current);
        completeTimeoutRef.current = null;
      }
    };
  }, [runStatus, completeRun]);

  // Anúncio de voz a cada quilômetro completado
  const splitCount = runState?.splits?.length ?? 0;
  useEffect(() => {
    if (runStatus !== 'running') return;
    const splits = runStateRef.current?.splits;
    if (!splits || splitCount <= prevSplitCountRef.current || splitCount === 0) {
      prevSplitCountRef.current = splitCount;
      return;
    }
    const lastSplit = splits[splitCount - 1];
    soundService.playSplitSound?.();
    voiceService.speakKmSplit(lastSplit.km, lastSplit.paceMinKm);
    triggerHaptic('medium');
    prevSplitCountRef.current = splitCount;
  }, [splitCount, runStatus]);

  // Aviso de degradação/recuperação do sinal de GPS
  const gpsDegraded = runState?.gpsDegraded ?? false;
  useEffect(() => {
    if (runStatus !== 'running' || runMode !== 'gps') return;
    if (gpsDegraded && gpsSignalStateRef.current !== 'degraded') {
      gpsSignalStateRef.current = 'degraded';
      voiceService.speak('Sinal GPS fraco. Continuando com precisão reduzida.');
    } else if (!gpsDegraded && gpsSignalStateRef.current === 'degraded') {
      gpsSignalStateRef.current = 'ok';
      voiceService.speak('Sinal GPS recuperado.');
    }
  }, [gpsDegraded, runMode, runStatus]);

  // Aviso falado apenas na transição real para pausa automática.
  const pauseSource = runState?.pauseSource ?? null;
  const wasRunningRef = useRef(false);
  useEffect(() => {
    const runningNow = runStatus === 'running';
    if (wasRunningRef.current && runStatus === 'paused' && pauseSource === 'auto') {
      voiceService.speak('Pausa automática.');
    }
    wasRunningRef.current = runningNow;
  }, [pauseSource, runStatus]);

  // Confirma retomada automática sem depender de efeitos dentro do updater de estado.
  const lastPauseEvent = runState?.pauseEvents?.[runState.pauseEvents.length - 1];
  useEffect(() => {
    if (lastPauseEvent?.type !== 'auto_resume') return;
    if (lastPauseEvent.timestampMs <= lastAutoResumeTsRef.current) return;
    lastAutoResumeTsRef.current = lastPauseEvent.timestampMs;
    voiceService.speakResume();
  }, [lastPauseEvent?.type, lastPauseEvent?.timestampMs]);

  // Coach de voz para transições de treino intervalado
  const activeIntervalSteps = runState?.intervalSteps;
  const elapsed = runState?.elapsedSeconds ?? 0;
  useEffect(() => {
    if (runStatus !== 'running' || !activeIntervalSteps?.length) return;
    const stepStatus = getActiveWorkoutStep(activeIntervalSteps, elapsed);
    if (!stepStatus) return;
    if (stepStatus.index > prevWorkoutStepRef.current) {
      prevWorkoutStepRef.current = stepStatus.index;
      soundService.playSplitSound?.();
      triggerHaptic('medium');
      voiceService.speak(`${stepStatus.step.label}.`);
    }
  }, [activeIntervalSteps, elapsed, runStatus]);

  // Feedback por faixa: fala apenas na transição sustentada de fast/slow/on-pace.
  const paceBand = runState?.paceBand ?? 'unknown';
  useEffect(() => {
    if (runStatus !== 'running' || elapsed < 45 || paceBand === 'unknown') return;
    if (paceBand === lastPaceBandRef.current) return;
    const now = Date.now();
    if (now - lastPaceAlertRef.current < 60000) return;
    lastPaceBandRef.current = paceBand;
    lastPaceAlertRef.current = now;
    voiceService.speakPaceBand?.(paceBand);
  }, [paceBand, elapsed, runStatus]);

  // Coach de ritmo: alerta no máximo a cada 2 minutos quando desvia do alvo
  const currentPace = runState?.currentPaceMinKm ?? 0;
  const targetPace = runState?.targetPaceMinKm ?? 0;
  useEffect(() => {
    if (runStatus !== 'running' || elapsed < 60 || !currentPace || !targetPace) return;
    if (activeIntervalSteps?.length) return; // em intervalado os avisos seguem as fases
    const now = Date.now();
    if (now - lastPaceAlertRef.current < PACE_ALERT_INTERVAL_MS) return;
    if (paceBand !== 'unknown') return;
    if (Math.abs(currentPace - targetPace) * 60 < 25) return;
    lastPaceAlertRef.current = now;
    voiceService.speakPaceAlert?.(currentPace, targetPace);
  }, [currentPace, targetPace, elapsed, runStatus, activeIntervalSteps, paceBand]);

  return {
    runState,
    showCountdown,
    resumeAvailable,
    requestStartRun,
    handleCountdownComplete,
    resumeInterruptedRun,
    discardInterruptedRun,
    pauseRun,
    resumeRun,
    toggleSpeedMultiplier,
    finishRun,
    resetRun,
    connectBluetoothHr,
    disconnectBluetoothHr,
  };
}
