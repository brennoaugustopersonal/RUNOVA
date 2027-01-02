// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createInitialRunState,
  estimateSmoothedSpeedMps,
  processGpsUpdate,
  tickGpsRun,
} from '../services/runEngine';
import {
  DEFAULT_PLAN_PROGRESS,
  activateTrainingPlan,
  adaptPlanToProgress,
  adaptWorkoutForWeather,
  generateTrainingPlan,
  realignPlanCalendar,
  getLocalPaceInsights,
} from '../services/trainingPlans';
import { loadActiveRunSnapshot, saveActiveRunSnapshot, clearActiveRunSnapshot } from '../services/storageService';
import type { RunState } from '../types/domain';
import { downloadGpx } from '../utils/download';

describe('motor de ritmo inspirado no Runna', () => {
  it('segura a velocidade por 3s e decai até zero em 7s sem evidência nova', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      speedEvidence: [
        { timestampMs: 0, movingSeconds: 0, distanceM: 0, speedMps: 3 },
        { timestampMs: 10_000, movingSeconds: 10, distanceM: 30, speedMps: 3 },
      ],
      currentSpeedMps: 3,
    };

    expect(estimateSmoothedSpeedMps(state, 12_000)).toBeCloseTo(3, 5);
    expect(estimateSmoothedSpeedMps(state, 15_000)).toBeCloseTo(1.5, 5);
    expect(estimateSmoothedSpeedMps(state, 17_000)).toBe(0);
  });

  it('grava waypoints, evidência e amostras de velocidade em movimento aceito', () => {
    let state: RunState = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running' as const,
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      lastGpsFixTs: 0,
      gpsFixCount: 3,
      elapsedSeconds: 10,
    };

    for (let i = 1; i <= 12; i++) {
      state =
        processGpsUpdate(state, -23.587 + i * 0.000027, -46.657, 8, i * 1000, 3) ?? state;
    }

    expect(state.currentDistanceKm).toBeGreaterThan(0);
    expect(state.waypoints?.length).toBeGreaterThan(0);
    expect(state.speedEvidence?.length).toBeGreaterThan(0);
    expect(state.metricSamples?.some((sample) => sample.streamType === 'speed')).toBe(true);
    expect(state.paceBand).not.toBeUndefined();
  });

  it('tempo em movimento só avança no mesmo segmento que gera distância', () => {
    let state: RunState = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running' as const,
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      lastGpsFixTs: 0,
      gpsFixCount: 3,
    };

    for (let i = 1; i <= 12; i++) {
      const next =
        processGpsUpdate(state, -23.587 + i * 0.000027, -46.657, 8, i * 500, 3) ?? state;
      if (next.currentDistanceKm === state.currentDistanceKm) {
        expect(next.movingSeconds).toBe(state.movingSeconds);
      } else {
        expect(next.movingSeconds).toBeGreaterThan(state.movingSeconds);
      }
      state = next;
    }
  });

  it('lacuna de GPS não conta movimento sem evidência positional nova', () => {
    let state: RunState = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running' as const,
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      lastGpsFixTs: 0,
      lastMovementTs: 0,
      gpsFixCount: 3,
      movingSeconds: 10,
    };

    const afterGap =
      processGpsUpdate(state, -23.586, -46.657, 8, 10_000, 3) ?? state;
    expect(afterGap.currentDistanceKm).toBe(0);
    expect(afterGap.movingSeconds).toBe(10);
    expect(afterGap.lastPosition?.lat).toBeCloseTo(-23.587, 6);
    expect(afterGap.gpsFixCount).toBe(4);

    state = afterGap;
    for (let i = 1; i <= 8; i++) {
      state =
        processGpsUpdate(state, -23.586 + i * 0.000027, -46.657, 8, 10_000 + i * 1000, 3) ?? state;
    }
    expect(state.currentDistanceKm).toBeGreaterThan(0);
  });

  it('mantém tempo em movimento alinhado durante aceleração sustentada', () => {
    let state: RunState = {
      ...createInitialRunState(10, 60, 'gps'),
      status: 'running' as const,
      startedAt: 0,
    };
    let latitude = -5.5264;
    for (let i = 0; i < 50; i++) {
      if (i > 0) latitude += i < 20 ? 0.000027 : 0.000045;
      state = processGpsUpdate(state, latitude, -47.4917, 8, i * 1000, null) ?? state;
      state = tickGpsRun(state, 1, i * 1000);
    }

    // 3 s de aquecimento mais a latência natural do filtro explicam a pequena
    // diferença; uma estimativa contaminada pela velocidade futura ficaria bem abaixo.
    expect(state.movingSeconds).toBeGreaterThanOrEqual(45);
    expect(state.movingSeconds).toBeLessThanOrEqual(48);
  });

  it('reancora após perda longa sem somar salto de distância', () => {
    const state: RunState = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running' as const,
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      lastGpsFixTs: 0,
      lastMovementTs: 0,
      gpsFixCount: 8,
      gpsPositionWindow: [],
      gpsReanchorPending: true,
      isStationary: true,
      movingSeconds: 100,
    };

    const recovered =
      processGpsUpdate(state, -23.577, -46.657, 8, 20_000, 3) ?? state;

    expect(recovered.currentDistanceKm).toBe(0);
    expect(recovered.movingSeconds).toBe(100);
    expect(recovered.lastPosition?.lat).toBeCloseTo(-23.577, 6);
    expect(recovered.gpsReanchorPending).toBe(false);
  });

  it('início por movimento aguarda deslocamento real e registra evento', () => {
    let state: RunState = {
      ...createInitialRunState(5, 30, 'gps', { startOnMotion: true }),
      status: 'running' as const,
      lastPosition: { lat: -23.587, lon: -46.657 },
      lastGpsTimestamp: 0,
      lastGpsFixTs: 0,
      gpsFixCount: 3,
      pausedAccumMs: 5000,
    };
    expect(state.waitingForMotion).toBe(true);

    for (let i = 1; i <= 12; i++) {
      state =
        processGpsUpdate(state, -23.587 + i * 0.000027, -46.657, 8, i * 1000, 3) ?? state;
    }

    expect(state.waitingForMotion).toBe(false);
    expect(state.pauseEvents?.some((event) => event.type === 'start_on_motion')).toBe(true);
    expect(state.startedAt).toBeGreaterThan(0);
    expect(state.pausedAccumMs).toBe(0);
  });
});

describe('persistência incremental', () => {
  beforeEach(() => {
    localStorage.clear();
    clearActiveRunSnapshot();
  });

  it('snapshot preserva waypoints, eventos e amostras métricas', () => {
    const state = {
      ...createInitialRunState(5, 30, 'gps'),
      status: 'running' as const,
      waypoints: [
        {
          lat: -23.5,
          lon: -46.6,
          timestampMs: 1000,
          elapsedSeconds: 1,
          movingSeconds: 1,
          distanceKm: 0.003,
          speedMps: 3,
          accuracyM: 8,
          isFiltered: false,
          event: 'start' as const,
        },
      ],
      pauseEvents: [{ type: 'manual_pause' as const, timestampMs: 2000, elapsedSeconds: 10 }],
      metricSamples: [
        { streamType: 'speed' as const, timestampMs: 1000, elapsedSeconds: 1, value: 3 },
      ],
    };

    expect(saveActiveRunSnapshot(state)).toBe(true);
    const restored = loadActiveRunSnapshot()?.runState;
    expect(restored?.waypoints).toHaveLength(1);
    expect(restored?.pauseEvents).toHaveLength(1);
    expect(restored?.metricSamples).toHaveLength(1);
  });
});

describe('planejamento local', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const input = {
    goal: '10k' as const,
    ability: 'intermediate' as const,
    daysPerWeek: 3,
    longRunDay: 6,
    raceDate: null,
    terrain: 'mixed' as const,
    currentWeeklyKm: 15,
    injuryRisk: 'medium' as const,
    trainingFocus: 'finish' as const,
  };

  it('gera plano determinístico com semanas, longão e progressão', () => {
    const a = generateTrainingPlan(input);
    const b = generateTrainingPlan(input);
    expect(a.id).toBe(b.id);
    expect(a.weeks).toBeGreaterThanOrEqual(4);
    expect(a.workouts.length).toBeGreaterThanOrEqual(a.weeks * 2);
    expect(a.workouts.some((workout) => workout.type === 'long')).toBe(true);
    expect(a.workouts.some((workout) => workout.type === 'interval' || workout.type === 'tempo')).toBe(true);
  });

  it('preserva a data de início ao trocar e voltar de plano', () => {
    const firstStart = '2026-12-01T10:00:00.000Z';
    const secondStart = '2026-12-10T10:00:00.000Z';
    const first = activateTrainingPlan({ ...DEFAULT_PLAN_PROGRESS }, 'plan-a', firstStart);
    const second = activateTrainingPlan(first, 'plan-b', secondStart);
    const back = activateTrainingPlan(second, 'plan-a', '2026-12-20T10:00:00.000Z');

    expect(second.planStartedAt?.['plan-a']).toBe(firstStart);
    expect(back.startedAt).toBe(firstStart);
    expect(back.planStartedAt?.['plan-b']).toBe(secondStart);
  });

  it('regenerar o mesmo plano reinicia a data de início', () => {
    const oldStart = '2026-12-01T10:00:00.000Z';
    const newStart = '2027-01-10T10:00:00.000Z';
    const first = activateTrainingPlan(
      { ...DEFAULT_PLAN_PROGRESS, completedWorkoutIds: ['plan-a-w1d1-0', 'plan-b-w1d1-0'] },
      'plan-a',
      oldStart
    );
    const regenerated = activateTrainingPlan(first, 'plan-a', newStart, true);

    expect(regenerated.startedAt).toBe(newStart);
    expect(regenerated.planStartedAt?.['plan-a']).toBe(newStart);
    expect(regenerated.completedWorkoutIds).not.toContain('plan-a-w1d1-0');
    expect(regenerated.completedWorkoutIds).toContain('plan-b-w1d1-0');
  });

  it('adaptação usa a data do próprio plano, não a do plano ativo atual', () => {
    const plan = generateTrainingPlan(input);
    const originalFuture = plan.workouts.find((workout) => workout.week >= 2);
    const progress = {
      activePlanId: 'outro-plano',
      completedWorkoutIds: [],
      startedAt: new Date().toISOString(),
      planStartedAt: {
        [plan.id]: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
        'outro-plano': new Date().toISOString(),
      },
    };
    const adapted = adaptPlanToProgress(plan, progress, new Date());
    const adaptedFuture = adapted.workouts.find((workout) => workout.id === originalFuture?.id);
    expect(adaptedFuture?.targetDistanceKm).toBeLessThan(originalFuture?.targetDistanceKm ?? 0);
  });

  it('adaptação reduz volume futuro quando a aderência é baixa', () => {
    const plan = generateTrainingPlan(input);
    const first = plan.workouts[0];
    const originalFuture = plan.workouts.find((workout) => workout.week >= 2);
    const progress = {
      activePlanId: plan.id,
      completedWorkoutIds: [first.id],
      startedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
    };
    const adapted = adaptPlanToProgress(plan, progress, new Date());
    const adaptedFuture = adapted.workouts.find((workout) => workout.id === originalFuture?.id);
    expect(adaptedFuture?.targetDistanceKm).toBeLessThan(originalFuture?.targetDistanceKm ?? 0);
    expect(adapted.adaptationSummary).toBeTruthy();
  });

  it('realinhamento move treinos futuros sem apagar concluídos', () => {
    const plan = generateTrainingPlan(input);
    const completedId = plan.workouts[0].id;
    const progress = {
      activePlanId: plan.id,
      completedWorkoutIds: [completedId],
      startedAt: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
    };
    const future = plan.workouts.find((workout) => workout.week >= 2);
    const realigned = realignPlanCalendar(plan, progress, 1, new Date());
    expect(realigned.workouts.find((workout) => workout.id === completedId)?.week).toBe(1);
    expect(realigned.workouts.find((workout) => workout.id === future?.id)?.week).toBe((future?.week ?? 1) + 1);
    expect(realigned.weeks).toBeGreaterThanOrEqual(plan.weeks);
  });

  it('adaptação climática reduz volume em calor forte', () => {
    const plan = generateTrainingPlan(input);
    const workout = plan.workouts.find((item) => item.type === 'long') ?? plan.workouts[0];
    const adapted = adaptWorkoutForWeather(workout, {
      temperature: 31,
      feelsLike: 34,
      humidity: 70,
      description: 'Céu limpo',
      emoji: '☀️',
      windSpeed: 8,
      uvIndex: 8,
      weatherCode: 0,
    });
    expect(adapted.advice).toBeTruthy();
    expect(adapted.workout.targetDistanceKm).toBeLessThan(workout.targetDistanceKm);
  });

  it('gera insights locais de ritmo após histórico suficiente', () => {
    const runs = [
      { distanceKm: 5, movingSeconds: 1450, durationSeconds: 1500, date: '2027-01-04T10:00:00Z' },
      { distanceKm: 5, movingSeconds: 1475, durationSeconds: 1500, date: '2027-01-03T10:00:00Z' },
      { distanceKm: 5, movingSeconds: 1500, durationSeconds: 1500, date: '2027-01-02T10:00:00Z' },
      { distanceKm: 5, movingSeconds: 1700, durationSeconds: 1750, date: '2027-01-01T10:00:00Z' },
    ];
    const insights = getLocalPaceInsights(runs);
    expect(insights.recentPaceMinKm).toBeGreaterThan(0);
    expect(insights.trendSecPerKm).toBeGreaterThan(0);
    expect(insights.recommendation).toContain('melhorou');
  });
});



describe('exportação GPX incremental', () => {
  it('usa waypoints válidos com tempo, velocidade e FC associada', async () => {
    let exportedBlob: Blob | null = null;
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      exportedBlob = blob as Blob;
      return 'blob:runova-test';
    });
    const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    downloadGpx(
      [[-23.5, -46.6]],
      'Teste',
      '2027-01-01T10:00:00Z',
      'teste.gpx',
      {
        waypoints: [
          {
            lat: -23.5,
            lon: -46.6,
            timestampMs: Date.parse('2027-01-01T10:00:01Z'),
            speedMps: 3,
            accuracyM: 8,
            isFiltered: false,
            event: 'start' as const,
            distanceKm: 0,
          },
          {
            lat: -23.5001,
            lon: -46.6,
            timestampMs: Date.parse('2027-01-01T10:00:02Z'),
            speedMps: 3,
            accuracyM: 8,
            isFiltered: false,
          },
        ],
        metricSamples: [
          {
            streamType: 'heartRate',
            timestampMs: Date.parse('2027-01-01T10:00:01Z'),
            value: 150,
          },
        ],
      }
    );

    expect(exportedBlob).not.toBeNull();
    const text = await exportedBlob!.text();
    expect(text).toContain('<time>2027-01-01T10:00:01.000Z</time>');
    const xml = new DOMParser().parseFromString(text, 'application/xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(text).toContain('<gpxtpx:hr>150</gpxtpx:hr>');
    expect(text).toContain('<gpxtpx:speed>3.00</gpxtpx:speed>');
    expect(text).toContain('<runova:accuracy>8.0</runova:accuracy>');
    expect(text).toContain('xmlns:gpxtpx="http://www.garmin.com/xmlschemas/TrackPointExtension/v1"');
    expect(text).toContain('xmlns:runova="https://runova.app/gpx/1"');

    createUrl.mockRestore();
    revokeUrl.mockRestore();
    vi.restoreAllMocks();
  });
});


describe('corte de waypoints no GPX', () => {
  it('volta para routePoints quando o trecho detalhado não contém o início', async () => {
    let exportedBlob: Blob | null = null;
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation((blob: Blob | MediaSource) => {
      exportedBlob = blob as Blob;
      return 'blob:runova-test';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    downloadGpx(
      [
        [-23.5, -46.6],
        [-23.5001, -46.6],
        [-23.5002, -46.6],
      ],
      'Longa',
      '2027-01-01T10:00:00Z',
      'longa.gpx',
      {
        waypoints: [
          {
            lat: -23.5001,
            lon: -46.6,
            timestampMs: Date.parse('2027-01-01T11:00:00Z'),
            distanceKm: 8,
            isFiltered: false,
          },
          {
            lat: -23.5002,
            lon: -46.6,
            timestampMs: Date.parse('2027-01-01T11:00:01Z'),
            distanceKm: 8.01,
            isFiltered: false,
          },
        ],
      }
    );

    const text = await exportedBlob!.text();
    expect(text).toContain('lat="-23.500000" lon="-46.600000"');
    createUrl.mockRestore();
    vi.restoreAllMocks();
  });
});
