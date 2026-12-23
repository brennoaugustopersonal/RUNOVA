// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildWorkoutSteps,
  computeGhostDelta,
  getActiveWorkoutStep,
  getTotalWorkoutDurationSeconds,
  INTERVAL_PRESETS,
} from '../services/workoutService';
import { parseGpxToRuns } from '../services/gpxImport';
import {
  getPlanProgress,
  markPlanWorkoutCompleted,
  TRAINING_PLANS,
} from '../services/trainingPlans';
import {
  deleteShoe,
  getShoeTotalKm,
  getStoredShoes,
  saveShoe,
} from '../services/storageService';
import type { RunRecord } from '../types/domain';

describe('workoutService', () => {
  it('builds structured interval steps cleanly without trailing recovery', () => {
    const steps = buildWorkoutSteps({
      name: 'Teste 3x',
      warmupSeconds: 120,
      workSeconds: 60,
      recoverySeconds: 30,
      rounds: 3,
      cooldownSeconds: 60,
    });
    expect(steps.map((s) => s.phase)).toEqual([
      'warmup',
      'work',
      'recovery',
      'work',
      'recovery',
      'work',
      'cooldown',
    ]);
    expect(getTotalWorkoutDurationSeconds(steps)).toBe(420);
  });

  it('tracks active interval step and completion', () => {
    const steps = buildWorkoutSteps(INTERVAL_PRESETS[0]);
    const mid = getActiveWorkoutStep(steps, 185);
    expect(mid?.step.phase).toBe('work');
    expect(mid?.finished).toBe(false);
    expect(mid?.nextStep?.phase).toBe('recovery');

    const total = getTotalWorkoutDurationSeconds(steps);
    const done = getActiveWorkoutStep(steps, total + 10);
    expect(done?.finished).toBe(true);
  });

  it('computes ghost pacer delta ahead and behind', () => {
    const ghost = {
      runId: 'g1',
      label: '5 km',
      distanceKm: 5,
      durationSeconds: 1500, // 5:00/km
      avgPaceMinKm: 5,
      splits: [],
    };
    const ahead = computeGhostDelta(ghost, 300, 1.1);
    expect(ahead?.ahead).toBe(true);
    expect(ahead?.deltaMeters).toBe(100);

    const behind = computeGhostDelta(ghost, 300, 0.9);
    expect(behind?.ahead).toBe(false);
    expect(behind?.deltaMeters).toBe(-100);
  });
});

describe('gpxImport', () => {
  it('parses a valid GPX track into a RunRecord', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk>
    <name>Parque Ibirapuera</name>
    <trkseg>
      <trkpt lat="-23.5870" lon="-46.6570"><ele>760</ele><time>2026-01-10T10:00:00Z</time></trkpt>
      <trkpt lat="-23.5820" lon="-46.6570"><ele>768</ele><time>2026-01-10T10:03:00Z</time></trkpt>
      <trkpt lat="-23.5770" lon="-46.6570"><ele>772</ele><time>2026-01-10T10:06:00Z</time></trkpt>
    </trkseg>
  </trk>
</gpx>`;
    const result = parseGpxToRuns(xml);
    expect(result.error).toBeUndefined();
    expect(result.runs).toHaveLength(1);
    expect(result.runs[0].source).toBe('gpx');
    expect(result.runs[0].distanceKm).toBeGreaterThan(1);
    expect(result.runs[0].durationSeconds).toBe(360);
    expect(result.runs[0].elevationGainM).toBe(12);
    expect(result.runs[0].locationLabel).toBe('Parque Ibirapuera');
  });

  it('rejects malformed XML gracefully', () => {
    const result = parseGpxToRuns('<gpx><broken');
    expect(result.runs).toHaveLength(0);
    expect(result.error).toBeTruthy();
  });
});

describe('trainingPlans & shoes storage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists training plan workout completion', () => {
    const firstId = TRAINING_PLANS[0].workouts[0].id;
    markPlanWorkoutCompleted(firstId);
    expect(getPlanProgress().completedWorkoutIds).toContain(firstId);
  });

  it('tracks shoe mileage from linked runs', () => {
    saveShoe({ name: 'Pegasus 41', brand: 'Nike', maxKm: 600, initialKm: 50 });
    const shoe = getStoredShoes()[0];
    expect(shoe.name).toBe('Pegasus 41');

    const runs = [
      { id: 'r1', shoeId: shoe.id, distanceKm: 10 },
      { id: 'r2', shoeId: 'other', distanceKm: 20 },
    ] as RunRecord[];

    expect(getShoeTotalKm(shoe, runs)).toBe(60);
    deleteShoe(shoe.id);
    expect(getStoredShoes()).toHaveLength(0);
  });
});
