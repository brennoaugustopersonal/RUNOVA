import type {
  GhostPacerData,
  IntervalConfig,
  RunRecord,
  WorkoutStep,
  WorkoutType,
} from '../types/domain';
import { formatDate } from '../utils/formatters';

export const WORKOUT_TYPE_LABELS: Record<WorkoutType, string> = {
  easy: 'Leve',
  tempo: 'Ritmo',
  interval: 'Intervalado',
  long: 'Longão',
  race: 'Prova',
  free: 'Livre',
};

export const WORKOUT_TYPE_COLORS: Record<WorkoutType, string> = {
  easy: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/25',
  tempo: 'text-amber-400 bg-amber-500/10 border-amber-500/25',
  interval: 'text-[#ff6d2e] bg-[#ff6d2e]/10 border-[#ff6d2e]/25',
  long: 'text-sky-400 bg-sky-500/10 border-sky-500/25',
  race: 'text-fuchsia-400 bg-fuchsia-500/10 border-fuchsia-500/25',
  free: 'text-slate-300 bg-white/5 border-white/10',
};

export const FEELING_OPTIONS: Array<{ value: number; emoji: string; label: string }> = [
  { value: 1, emoji: '😫', label: 'Muito pesado' },
  { value: 2, emoji: '😕', label: 'Pesado' },
  { value: 3, emoji: '😐', label: 'Normal' },
  { value: 4, emoji: '🙂', label: 'Bem' },
  { value: 5, emoji: '🔥', label: 'Incrível' },
];

export const INTERVAL_PRESETS: IntervalConfig[] = [
  {
    id: 'beginner-walk-run',
    name: 'Trote / Caminhada 6×',
    warmupSeconds: 180,
    workSeconds: 60,
    recoverySeconds: 90,
    rounds: 6,
    cooldownSeconds: 180,
  },
  {
    id: 'classic-1min',
    name: 'Tiros de 1 min 8×',
    warmupSeconds: 300,
    workSeconds: 60,
    recoverySeconds: 60,
    rounds: 8,
    cooldownSeconds: 300,
  },
  {
    id: 'hiit-30-30',
    name: '30/30 Explosivo 10×',
    warmupSeconds: 300,
    workSeconds: 30,
    recoverySeconds: 30,
    rounds: 10,
    cooldownSeconds: 240,
  },
  {
    id: 'tempo-blocks',
    name: 'Blocos de Ritmo 3×4 min',
    warmupSeconds: 300,
    workSeconds: 240,
    recoverySeconds: 90,
    rounds: 3,
    cooldownSeconds: 240,
  },
];

export function buildWorkoutSteps(config: IntervalConfig): WorkoutStep[] {
  const steps: WorkoutStep[] = [];
  if (config.warmupSeconds > 0) {
    steps.push({
      phase: 'warmup',
      label: 'Aquecimento',
      durationSeconds: Math.round(config.warmupSeconds),
    });
  }
  const rounds = Math.max(1, Math.min(30, Math.round(config.rounds)));
  for (let i = 1; i <= rounds; i++) {
    if (config.workSeconds > 0) {
      steps.push({
        phase: 'work',
        label: `Forte ${i}/${rounds}`,
        durationSeconds: Math.round(config.workSeconds),
        targetPaceMinKm: config.workPaceMinKm,
      });
    }
    if (config.recoverySeconds > 0 && i < rounds) {
      steps.push({
        phase: 'recovery',
        label: `Recuperação ${i}/${rounds}`,
        durationSeconds: Math.round(config.recoverySeconds),
      });
    }
  }
  if (config.cooldownSeconds > 0) {
    steps.push({
      phase: 'cooldown',
      label: 'Desaquecimento',
      durationSeconds: Math.round(config.cooldownSeconds),
    });
  }
  return steps;
}

export function getTotalWorkoutDurationSeconds(steps: WorkoutStep[]): number {
  return steps.reduce((sum, step) => sum + Math.max(0, step.durationSeconds), 0);
}

export interface ActiveStepStatus {
  step: WorkoutStep;
  index: number;
  totalSteps: number;
  stepElapsedSeconds: number;
  stepRemainingSeconds: number;
  stepProgressPercent: number;
  nextStep: WorkoutStep | null;
  totalDurationSeconds: number;
  finished: boolean;
}

export function getActiveWorkoutStep(
  steps: WorkoutStep[] | undefined,
  elapsedSeconds: number
): ActiveStepStatus | null {
  if (!steps || steps.length === 0) return null;
  const totalDurationSeconds = getTotalWorkoutDurationSeconds(steps);
  let cursor = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const end = cursor + step.durationSeconds;
    if (elapsedSeconds < end) {
      const stepElapsedSeconds = Math.max(0, elapsedSeconds - cursor);
      const stepRemainingSeconds = Math.max(0, end - elapsedSeconds);
      const stepProgressPercent =
        step.durationSeconds > 0 ? Math.min(100, (stepElapsedSeconds / step.durationSeconds) * 100) : 100;
      return {
        step,
        index: i,
        totalSteps: steps.length,
        stepElapsedSeconds,
        stepRemainingSeconds,
        stepProgressPercent,
        nextStep: steps[i + 1] ?? null,
        totalDurationSeconds,
        finished: false,
      };
    }
    cursor = end;
  }

  const last = steps[steps.length - 1];
  return {
    step: last,
    index: steps.length - 1,
    totalSteps: steps.length,
    stepElapsedSeconds: last.durationSeconds,
    stepRemainingSeconds: 0,
    stepProgressPercent: 100,
    nextStep: null,
    totalDurationSeconds,
    finished: true,
  };
}

export function createGhostPacerFromRun(run: RunRecord): GhostPacerData {
  const distLabel = `${run.distanceKm.toFixed(1).replace('.', ',')} km`;
  const title = run.workoutTitle?.trim() || `${distLabel} · ${formatDate(run.date)}`;
  return {
    runId: run.id,
    label: title,
    distanceKm: run.distanceKm,
    durationSeconds: run.movingSeconds && run.movingSeconds > 0 ? run.movingSeconds : run.durationSeconds,
    avgPaceMinKm: run.paceMinKm,
    splits: run.splits ?? [],
  };
}

export interface GhostDelta {
  expectedDistanceKm: number;
  deltaMeters: number;
  deltaSeconds: number;
  ahead: boolean;
}

/**
 * Calcula quantos metros/segundos o corredor está à frente (+) ou atrás (−)
 * do fantasma selecionado no instante atual.
 */
export function computeGhostDelta(
  ghost: GhostPacerData | null | undefined,
  elapsedSeconds: number,
  currentDistanceKm: number
): GhostDelta | null {
  if (!ghost || !(ghost.durationSeconds > 0) || !(ghost.distanceKm > 0)) return null;
  const speedKmPerSec = ghost.distanceKm / ghost.durationSeconds;
  const expectedDistanceKm = Math.min(ghost.distanceKm, Math.max(0, elapsedSeconds * speedKmPerSec));
  const deltaKm = currentDistanceKm - expectedDistanceKm;
  const deltaMeters = Math.round(deltaKm * 1000);
  const deltaSeconds = speedKmPerSec > 0 ? Math.round(deltaKm / speedKmPerSec) : 0;
  return {
    expectedDistanceKm,
    deltaMeters,
    deltaSeconds,
    ahead: deltaMeters >= 0,
  };
}
