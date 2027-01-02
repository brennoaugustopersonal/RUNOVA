import {
  calculatePace,
  calculateCalories,
  calculateHaversineDistance,
} from '../utils/calculations';
import { calculateInstantPaceFromSpeed } from './physioEstimation';
import { estimateGradeEffort } from './elevationService';
import { getSettings } from './storageService';
import type {
  GhostPacerData,
  GpsFixSample,
  HeartRateSample,
  IntervalConfig,
  MetricSample,
  PaceBand,
  RoutePoint,
  RunMode,
  RunState,
  SpeedEvidenceSample,
  Split,
  TrackWaypoint,
  WorkoutStep,
  WorkoutType,
} from '../types/domain';

export interface RunStartOptions {
  isFreeRun?: boolean;
  workoutType?: WorkoutType;
  workoutTitle?: string;
  intervalSteps?: WorkoutStep[];
  intervalConfig?: IntervalConfig | null;
  planWorkoutId?: string | null;
  ghostPacer?: GhostPacerData | null;
  startOnMotion?: boolean;
  autoPause?: boolean;
}

const MAX_LIVE_ROUTE_POINTS = 3000;

/** Acima disso o fix não é confiável nem para o marcador de distância. */
export const MAX_GPS_ACCURACY_M = 50;
/** Só fixes com esta precisão (ou melhor) podem entrar no pipeline de distância. */
export const GPS_ACCURACY_FOR_DISTANCE_M = 20;
/** Deslocamento mínimo absoluto; o efetivo ainda escala com a precisão do fix. */
const MIN_GPS_MOVE_M = 3;
/** Fixes iniciais usados apenas para ancorar a posição (aquecimento do GPS). */
const GPS_WARMUP_FIXES = 2;
/** Abaixo desta velocidade o usuário está parado — jitter, não deslocamento. */
const MIN_GPS_SPEED_KMH = 2;
const MAX_PLAUSIBLE_SPEED_KMH = 30;
/** Teto de aceleração entre evidências de GPS (referência do Runna: 11 m/s²). */
const MAX_GPS_ACCELERATION_MPS2 = 11;
/** Sem movimento aceito por este tempo, a sessão entra em estado "parado". */
const STATIONARY_AFTER_S = 15;
/** Precisão assumida quando o dispositivo não informa nenhuma. */
const ASSUMED_ACCURACY_M = 20;
const GPS_WINDOW_SIZE = 5;
const MIN_WINDOW_FIXES = 3;
const MIN_WINDOW_SPAN_S = 2;
/** Coerência alta indica catch-up real da mediana; jitter estacionário oscila. */
const CATCHUP_DIRECTIONAL_COHERENCE = 0.75;
/** Abaixo disso o padrão é esparso o bastante para ser tratado como ruído parado. */
const STATIONARY_NOISE_COHERENCE = 0.35;
/** Variações menores são artefato do timestamp mediano, não uma interrupção real. */
const MOVEMENT_INTERRUPTION_GRACE_S = 3;

/**
 * Limites de confiabilidade para ritmo/velocidade médios.
 * Abaixo disto o cálculo é matematicamente válido mas sem sentido esportivo:
 * 50 m em 4 s daria 1'20"/km (recorde mundial) para uma andada.
 * A UI e o histórico devem exibir "--" em vez de um recorde fantasma.
 */
export const MIN_RELIABLE_DISTANCE_KM = 0.1;
export const MIN_RELIABLE_MOVING_S = 30;

export function isPaceReliable(distanceKm: number, movingSeconds: number): boolean {
  if (!Number.isFinite(distanceKm) || !Number.isFinite(movingSeconds)) return false;
  return distanceKm >= MIN_RELIABLE_DISTANCE_KM && movingSeconds >= MIN_RELIABLE_MOVING_S;
}

const HR_SAMPLE_INTERVAL_S = 5;
const MAX_HR_SAMPLES = 600; // 600 × 5s = 50 min
const MAX_ROLLING_PACES = 10;
const MAX_TRACK_WAYPOINTS = 2000;
const MAX_METRIC_SAMPLES = 900;

/** Ritmo inspirado no motor nativo do Runna: janela longa + hold/decay curto. */
const SPEED_WINDOW_MS = 40_000;
const SPEED_HOLD_MS = 3_000;
const SPEED_ZERO_MS = 7_000;
const SPEED_EMISSION_INTERVAL_MS = 3_500;
const MIN_SPEED_FOR_FEEDBACK_MPS = 0.37;

interface SplitResult {
  newSplits: Split[];
  lastKmMarked: number;
}

/**
 * Calcula e marca os splits por km. Compartilhado por tickRunSimulation,
 * tickGpsRun e processGpsUpdate para evitar divergência entre os modos.
 */
function computeSplits(
  newDistanceKm: number,
  currentDistanceKm: number,
  newElapsed: number,
  existingSplits: Split[],
  existingLastKmMarked: number
): SplitResult {
  const prevKmCount = Math.floor(currentDistanceKm);
  const currentKmMark = Math.floor(newDistanceKm);

  if (currentKmMark <= prevKmCount) {
    return { newSplits: existingSplits, lastKmMarked: existingLastKmMarked };
  }

  const newSplits = [...existingSplits];
  let lastKmMarked = existingLastKmMarked;
  // Soma acumulada mantida fora do laço — evita O(n²) em corridas longas.
  let accumulatedSeconds = newSplits.reduce((acc, s) => acc + s.durationSeconds, 0);
  // TODO: distribuir resto de arredondamento proporcionalmente por km (ints somando o total exato).
  const pendingKm = currentKmMark - prevKmCount;
  const totalForNew = Math.max(0, newElapsed - accumulatedSeconds);
  const perKm = pendingKm > 0 ? totalForNew / pendingKm : 0;

  for (let km = prevKmCount + 1; km <= currentKmMark; km++) {
    const splitDuration = Math.max(1, Math.round(perKm));
    newSplits.push({
      km,
      durationSeconds: Math.round(splitDuration),
      paceMinKm: calculatePace(1, splitDuration),
      isBest: false,
    });
    accumulatedSeconds += Math.round(splitDuration);
    lastKmMarked = km;
  }

  const paces = newSplits.map((s) => s.paceMinKm).filter((p) => p > 0);
  const minSplitPace = paces.length > 0 ? Math.min(...paces) : 0;
  return {
    newSplits: newSplits.map((s) => ({ ...s, isBest: s.paceMinKm > 0 && s.paceMinKm === minSplitPace })),
    lastKmMarked,
  };
}

function capRoutePoints(points: RoutePoint[]): RoutePoint[] {
  if (!Array.isArray(points) || points.length <= MAX_LIVE_ROUTE_POINTS) return points;
  const step = Math.ceil(points.length / MAX_LIVE_ROUTE_POINTS);
  return points.filter((_, i) => i % step === 0 || i === points.length - 1);
}

interface PhysioProfile {
  weightKg: number;
}

function getProfile(): PhysioProfile {
  try {
    const settings = getSettings();
    return {
      weightKg: settings.weightKg || 72,
    };
  } catch {
    return { weightKg: 72 };
  }
}

/** Amostra a FC a cada 5 s sem deixar o histórico crescer indefinidamente. */
function appendHeartRateSample(
  history: HeartRateSample[] | undefined,
  elapsedSeconds: number,
  bpm: number
): HeartRateSample[] {
  const list = history || [];
  const lastTime = list.length > 0 ? list[list.length - 1].time : -1;
  const bucket = Math.floor(elapsedSeconds / HR_SAMPLE_INTERVAL_S) * HR_SAMPLE_INTERVAL_S;
  if (bucket <= lastTime) return list;

  const next = [...list, { time: bucket, bpm }];
  return next.length > MAX_HR_SAMPLES ? next.slice(next.length - MAX_HR_SAMPLES) : next;
}

function pushRollingPace(paces: number[] | undefined, pace: number): number[] {
  if (!(pace > 0)) return paces || [];
  const next = [...(paces || []), pace];
  return next.length > MAX_ROLLING_PACES ? next.slice(next.length - MAX_ROLLING_PACES) : next;
}

function cappedAppend<T>(items: T[] | undefined, item: T, maxItems: number): T[] {
  const next = [...(items || []), item];
  return next.length > maxItems ? next.slice(next.length - maxItems) : next;
}

function appendMetricSample(
  samples: MetricSample[] | undefined,
  sample: MetricSample
): MetricSample[] {
  if (!Number.isFinite(sample.value) || sample.value < 0) return samples || [];
  return cappedAppend(samples, sample, MAX_METRIC_SAMPLES);
}

function appendTrackWaypoint(
  waypoints: TrackWaypoint[] | undefined,
  waypoint: TrackWaypoint
): TrackWaypoint[] {
  return cappedAppend(waypoints, waypoint, MAX_TRACK_WAYPOINTS);
}

function pruneSpeedEvidence(
  samples: SpeedEvidenceSample[] | undefined,
  nowMs: number
): SpeedEvidenceSample[] {
  return (samples || []).filter((sample) => nowMs - sample.timestampMs <= SPEED_WINDOW_MS);
}

/** Inclinação distância/tempo na janela; mais robusta que um segmento GPS isolado. */
function windowedSpeedMps(samples: SpeedEvidenceSample[]): number {
  if (samples.length < 2) return 0;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const movingDelta = last.movingSeconds - first.movingSeconds;
  const distanceDelta = last.distanceM - first.distanceM;
  if (movingDelta < 2 || distanceDelta <= 0) return 0;
  return distanceDelta / movingDelta;
}

function latestDirectSpeedMps(samples: SpeedEvidenceSample[]): number {
  for (let i = samples.length - 1; i >= 0; i--) {
    const speed = samples[i].speedMps;
    if (speed != null && Number.isFinite(speed) && speed >= 0) return speed;
  }
  return 0;
}

/**
 * Estimativa de velocidade com evidência fresca: usa a inclinação da janela
 * de 40 s; se o sinal some, segura por 3 s e decai linearmente até zero em 7 s.
 */
export function estimateSmoothedSpeedMps(state: RunState, nowMs = Date.now()): number {
  const evidence = pruneSpeedEvidence(state.speedEvidence, nowMs);
  if (evidence.length === 0) return 0;

  const slope = windowedSpeedMps(evidence);
  const fallback = latestDirectSpeedMps(evidence);
  const base = slope > 0 ? slope : fallback > 0 ? fallback : state.currentSpeedMps || 0;
  if (!(base > 0)) return 0;

  const lastTs = evidence[evidence.length - 1].timestampMs;
  const ageMs = Math.max(0, nowMs - lastTs);
  if (ageMs <= SPEED_HOLD_MS) return base;
  if (ageMs >= SPEED_ZERO_MS) return 0;
  return base * ((SPEED_ZERO_MS - ageMs) / (SPEED_ZERO_MS - SPEED_HOLD_MS));
}

function paceFromSpeedMps(speedMps: number): number {
  if (!(speedMps >= MIN_SPEED_FOR_FEEDBACK_MPS)) return 0;
  return 50 / (3 * speedMps); // 1000/60 dividido por m/s
}

function resolvePaceBand(
  currentPaceMinKm: number,
  targetPaceMinKm: number,
  previous: PaceBand | undefined,
  currentSpeedMps: number
): PaceBand {
  if (!(targetPaceMinKm > 0) || !(currentPaceMinKm > 0) || currentSpeedMps < MIN_SPEED_FOR_FEEDBACK_MPS) {
    return 'unknown';
  }
  const deltaSec = (currentPaceMinKm - targetPaceMinKm) * 60;
  // Histerese: quem estava dentro da faixa precisa sair por >15 s/km;
  // quem estava fora entra quando fica dentro de ±10 s/km.
  const exitTolerance = previous === 'on-pace' ? 15 : 10;
  if (Math.abs(deltaSec) <= exitTolerance) return 'on-pace';
  return deltaSec < 0 ? 'fast' : 'slow';
}


function targetPaceForState(state: RunState): number {
  if (state.intervalSteps?.length) {
    let cursor = 0;
    for (const step of state.intervalSteps) {
      const end = cursor + Math.max(0, step.durationSeconds);
      if (state.elapsedSeconds < end) {
        return step.targetPaceMinKm && step.targetPaceMinKm > 0
          ? step.targetPaceMinKm
          : state.targetPaceMinKm;
      }
      cursor = end;
    }
  }
  return state.targetPaceMinKm;
}

function buildTrackWaypoint(
  state: RunState,
  fix: GpsFixSample,
  accuracyM: number | null,
  isFiltered: boolean,
  speedMps = 0,
  event: 'start' | 'end' | null = null,
  distanceKm = state.currentDistanceKm,
  movingSeconds = state.movingSeconds
): TrackWaypoint {
  return {
    lat: fix.lat,
    lon: fix.lon,
    timestampMs: fix.timestamp,
    elapsedSeconds: state.elapsedSeconds,
    movingSeconds,
    distanceKm,
    speedMps,
    accuracyM,
    isFiltered,
    event,
  };
}

/** Há quantos segundos o último movimento válido foi registrado. */
function secondsSinceMovement(lastMovementTs: number | null, nowMs: number): number {
  if (lastMovementTs == null) return Number.POSITIVE_INFINITY;
  return Math.max(0, (nowMs - lastMovementTs) / 1000);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function medianGpsFix(fixes: GpsFixSample[]): GpsFixSample {
  return {
    lat: median(fixes.map((fix) => fix.lat)),
    lon: median(fixes.map((fix) => fix.lon)),
    timestamp: median(fixes.map((fix) => fix.timestamp)),
  };
}

function localOffsetMeters(
  origin: { lat: number; lon: number },
  latitude: number,
  longitude: number
): { x: number; y: number } {
  const meanLatRad = ((origin.lat + latitude) / 2) * (Math.PI / 180);
  return {
    x: (longitude - origin.lon) * 111320 * Math.cos(meanLatRad),
    y: (latitude - origin.lat) * 110540,
  };
}

/** Razão deslocamento líquido/percurso: corrida real é direcional; jitter oscila. */
function windowDirectionalCoherence(fixes: GpsFixSample[]): number {
  if (fixes.length < MIN_WINDOW_FIXES) return 0;
  let pathM = 0;
  for (let i = 1; i < fixes.length; i++) {
    pathM += calculateHaversineDistance(fixes[i - 1].lat, fixes[i - 1].lon, fixes[i].lat, fixes[i].lon) * 1000;
  }
  const first = fixes[0];
  const last = fixes[fixes.length - 1];
  const netM = calculateHaversineDistance(first.lat, first.lon, last.lat, last.lon) * 1000;
  return pathM > 0 ? netM / pathM : 0;
}

function windowHasStopEvidence(fixes: GpsFixSample[], accuracyM: number): boolean {
  if (fixes.some((fix) => fix.speedMps != null && fix.speedMps * 3.6 < MIN_GPS_SPEED_KMH)) {
    return true;
  }
  if (fixes.length < MIN_WINDOW_FIXES) return false;

  // Uma retomada após parada tem a parte inicial da janela quase parada e a
  // parte final deslocando-se. Movimento contínuo distribui o deslocamento ao
  // longo da janela inteira, mesmo quando cada passo é menor que o ruído do GPS.
  const middleIndex = Math.floor((fixes.length - 1) / 2);
  const first = fixes[0];
  const middle = fixes[middleIndex];
  const last = fixes[fixes.length - 1];
  const spanSeconds = (last.timestamp - first.timestamp) / 1000;
  if (spanSeconds < MIN_WINDOW_SPAN_S) return false;
  const noiseFloorM = Math.max(1, accuracyM * 0.3);
  const earlyDistanceM =
    calculateHaversineDistance(first.lat, first.lon, middle.lat, middle.lon) * 1000;
  const totalDistanceM =
    calculateHaversineDistance(first.lat, first.lon, last.lat, last.lon) * 1000;
  return earlyDistanceM < noiseFloorM && earlyDistanceM < totalDistanceM * 0.25;
}

/**
 * Regressão da projeção dos fixes na direção atual. Ruído de GPS oscila em
 * torno de zero; deslocamento real produz inclinação positiva sustentada.
 */
function positionalSlopeMps(
  anchor: { lat: number; lon: number },
  fixes: GpsFixSample[],
  target: GpsFixSample
): number {
  if (fixes.length < MIN_WINDOW_FIXES) return 0;
  const spanSeconds = (fixes[fixes.length - 1].timestamp - fixes[0].timestamp) / 1000;
  if (spanSeconds < MIN_WINDOW_SPAN_S) return 0;

  const targetOffset = localOffsetMeters(anchor, target.lat, target.lon);
  const length = Math.hypot(targetOffset.x, targetOffset.y);
  if (length < 1) return 0;
  const ux = targetOffset.x / length;
  const uy = targetOffset.y / length;
  const t0 = fixes[0].timestamp;

  const points = fixes.map((fix) => {
    const offset = localOffsetMeters(anchor, fix.lat, fix.lon);
    return {
      t: (fix.timestamp - t0) / 1000,
      projection: offset.x * ux + offset.y * uy,
    };
  });
  const meanT = points.reduce((sum, point) => sum + point.t, 0) / points.length;
  const meanProjection = points.reduce((sum, point) => sum + point.projection, 0) / points.length;
  let numerator = 0;
  let denominator = 0;
  for (const point of points) {
    numerator += (point.t - meanT) * (point.projection - meanProjection);
    denominator += (point.t - meanT) ** 2;
  }
  return denominator > 0 ? numerator / denominator : 0;
}

export function createInitialRunState(
  targetDistanceKm = 2.1,
  targetDurationMinutes = 12,
  mode: RunMode = 'gps',
  options?: RunStartOptions
): RunState {
  const isFreeRun = Boolean(options?.isFreeRun);
  const distance = Number(targetDistanceKm) > 0 ? Number(targetDistanceKm) : isFreeRun ? 0 : 2.1;
  // Entradas inválidas (negativas/NaN) viram 1 minuto — nunca um ritmo-alvo
  // negativo, que envenenaria todos os cálculos derivados.
  const rawMinutes = Number(targetDurationMinutes);
  const minutes = Number.isFinite(rawMinutes) && rawMinutes >= 1 ? rawMinutes : 1;
  const targetDurationSeconds = isFreeRun ? 0 : Math.max(60, minutes * 60);
  const targetPace =
    options?.ghostPacer?.avgPaceMinKm && options.ghostPacer.avgPaceMinKm > 0
      ? options.ghostPacer.avgPaceMinKm
      : distance > 0
        ? minutes / distance
        : 6.0;

  return {
    targetDistanceKm: distance,
    targetDurationSeconds,
    targetPaceMinKm: targetPace,
    mode,
    isFreeRun,
    workoutType: options?.workoutType ?? (isFreeRun ? 'free' : options?.intervalSteps?.length ? 'interval' : 'easy'),
    workoutTitle: options?.workoutTitle,
    intervalSteps: options?.intervalSteps,
    intervalConfig: options?.intervalConfig ?? null,
    planWorkoutId: options?.planWorkoutId ?? null,
    ghostPacer: options?.ghostPacer ?? null,

    elapsedSeconds: 0,
    movingSeconds: 0,
    currentDistanceKm: 0,
    // Ritmo começa indefinido (0 → a UI mostra "--"): exibir o ritmo-alvo aqui
    // fazia o app inventar um ritmo antes do primeiro metro percorrido.
    currentPaceMinKm: 0,
    avgPaceMinKm: 0,
    speedKmh: 0,
    calories: 0,
    progressPercent: 0,

    // Sem sensor real conectado, FC e cadência permanecem zeradas — nunca estimadas.
    heartRateBpm: 0,
    cadenceSpm: 0,

    routePoints: [],
    lastPosition: null,
    displayPosition: null,
    gpsAccuracy: null,
    gpsDegraded: false,
    isStationary: true,
    gpsFixCount: 0,
    lastMovementTs: null,
    splits: [],
    lastKmMarked: 0,

    status: 'idle',
    speedMultiplier: 1,

    rollingPaces: [],
    heartRateHistory: [],
    bluetoothHrConnected: false,
    lastGpsTimestamp: null,
    gpsPositionWindow: [],
    gpsReanchorPending: false,
    waypoints: [],
    pauseEvents: [],
    metricSamples: [],
    speedEvidence: [],
    lastGpsFixTs: null,
    currentSpeedMps: 0,
    paceBand: 'unknown',
    pauseSource: null,
    waitingForMotion: Boolean(options?.startOnMotion),
    autoPauseEnabled: Boolean(options?.autoPause),
    elevationGainM: 0,
    lastElevationM: null,
    startedAt: null,
    pausedAccumMs: 0,
    pausedAtMs: null,
  };
}

/**
 * Mantida apenas por compatibilidade de importação: o modo demo/simulado foi
 * removido, portanto nenhum dado sintético é mais gerado.
 */
export function tickRunSimulation(state: RunState, deltaSeconds = 1): RunState {
  return tickGpsRun(state, deltaSeconds);
}

/**
 * Avanço do relógio numa corrida por GPS. A distância vem exclusivamente de
 * processGpsUpdate; aqui só o tempo corre — e o tempo em movimento só acumula
 * enquanto o GPS confirma deslocamento real.
 */
export function tickGpsRun(state: RunState, deltaSeconds = 1, nowMs = Date.now()): RunState {
  if (state.status !== 'running') return state;
  if (state.waitingForMotion) return state;

  const profile = getProfile();
  const delta = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  const newElapsed = state.elapsedSeconds + delta;
  const newDistanceKm = state.currentDistanceKm;

  const isStationary = secondsSinceMovement(state.lastMovementTs, nowMs) > STATIONARY_AFTER_S;
  const newMovingSeconds = state.movingSeconds;
  const becameStationary = !state.isStationary && isStationary;
  const gpsReanchorPending =
    state.gpsReanchorPending === true || (becameStationary && state.lastMovementTs != null);

  const prunedEvidence = pruneSpeedEvidence(state.speedEvidence, nowMs);
  const smoothedSpeedMps = estimateSmoothedSpeedMps(
    { ...state, speedEvidence: prunedEvidence },
    nowMs
  );
  const speedKmh = smoothedSpeedMps * 3.6;
  const currentPaceMinKm = paceFromSpeedMps(smoothedSpeedMps);

  const avgPace = calculatePace(newDistanceKm, newMovingSeconds);
  const gradeFactor = estimateGradeEffort(newDistanceKm, state.elevationGainM);
  const calories = calculateCalories(newDistanceKm, newMovingSeconds, profile.weightKg, gradeFactor);
  const progressPercent =
    !state.isFreeRun && state.targetDistanceKm > 0
      ? Math.min(100, (newDistanceKm / state.targetDistanceKm) * 100)
      : state.targetDistanceKm > 0
        ? Math.min(100, ((newDistanceKm % 5) / 5) * 100)
        : 0;

  // Apenas registra FC quando há cinta Bluetooth real conectada.
  const hasRealHr = state.bluetoothHrConnected && state.heartRateBpm > 0;
  const heartRateBpm = hasRealHr ? state.heartRateBpm : 0;
  const heartRateHistory = hasRealHr
    ? appendHeartRateSample(state.heartRateHistory, newElapsed, heartRateBpm)
    : state.heartRateHistory;
  const metricSamples =
    hasRealHr && heartRateHistory.length > (state.heartRateHistory?.length ?? 0)
      ? appendMetricSample(state.metricSamples, {
          streamType: 'heartRate',
          timestampMs: nowMs,
          elapsedSeconds: newElapsed,
          value: heartRateBpm,
          sourceDeviceName: 'Bluetooth LE',
        })
      : state.metricSamples;

  const { newSplits, lastKmMarked } = computeSplits(
    newDistanceKm,
    state.currentDistanceKm,
    newMovingSeconds,
    state.splits,
    state.lastKmMarked
  );

  return {
    ...state,
    elapsedSeconds: newElapsed,
    movingSeconds: newMovingSeconds,
    avgPaceMinKm: avgPace,
    currentPaceMinKm,
    speedKmh,
    calories: Math.round(calories),
    progressPercent,
    heartRateBpm,
    cadenceSpm: 0,
    isStationary,
    gpsReanchorPending,
    heartRateHistory,
    metricSamples,
    speedEvidence: prunedEvidence,
    currentSpeedMps: smoothedSpeedMps,
    paceBand: resolvePaceBand(
      currentPaceMinKm,
      targetPaceForState(state),
      state.paceBand,
      smoothedSpeedMps
    ),
    splits: newSplits,
    lastKmMarked,
    status: 'running',
  };
}

/**
 * Integra um fix de GPS na corrida.
 *
 * Filtros em camadas para que estar parado nunca gere distância:
 *   1. precisão pior que 50 m só atualiza o indicador de sinal;
 *   2. precisão pior que 25 m não entra na janela de distância;
 *   3. os primeiros fixes apenas ancoram a posição;
 *   4. uma mediana dos últimos fixes remove saltos isolados;
 *   5. a regressão dessa janela precisa indicar movimento sustentado na mesma
 *      direção — jitter oscila em torno de zero e não passa;
 *   6. o deslocamento precisa vencer um portão proporcional à precisão;
 *   7. o Doppler do aparelho, quando existe, pode vetar mas nunca substitui a
 *      evidência positional.
 *
 * O tempo em movimento é somado somente no segmento aceito. Assim distância,
 * ritmo médio e calorias usam exatamente o mesmo intervalo de deslocamento.
 */
export function processGpsUpdate(
  state: RunState | null,
  latitude: number,
  longitude: number,
  accuracy: number | null,
  timestamp: number | null,
  speedMps: number | null = null
): RunState | null {
  if (!state || state.status !== 'running' || state.mode !== 'gps') return null;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;

  const nowTs = timestamp != null && Number.isFinite(timestamp) ? timestamp : Date.now();

  // Timestamps duplicados não carregam evidência nova; descartar evita divisões
  // por zero e acelerações artificiais no pipeline.
  if (state.lastGpsTimestamp === nowTs) return state;

  // Fixes imprecisos não movem a distância, mas atualizam o indicador de sinal.
  if (accuracy != null && Number.isFinite(accuracy) && accuracy > MAX_GPS_ACCURACY_M) {
    const filteredFix: GpsFixSample = { lat: latitude, lon: longitude, timestamp: nowTs };
    return {
      ...state,
      gpsAccuracy: Math.round(accuracy),
      gpsDegraded: true,
      gpsErrorCode: null,
      gpsErrorMessage: `Precisão baixa (±${Math.round(accuracy)} m). Vá para área aberta.`,
      gpsPositionWindow: [],
      waypoints: appendTrackWaypoint(
        state.waypoints,
        buildTrackWaypoint(state, filteredFix, Math.round(accuracy), true)
      ),
    };
  }

  const profile = getProfile();
  const acc =
    accuracy != null && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : ASSUMED_ACCURACY_M;
  const usableForDistance = acc <= GPS_ACCURACY_FOR_DISTANCE_M;
  const fixCount = usableForDistance ? state.gpsFixCount + 1 : state.gpsFixCount;
  const liveDisplayPosition = {
    lat: latitude,
    lon: longitude,
    accuracy: Math.round(acc),
  };

  const rawFix: GpsFixSample = {
    lat: latitude,
    lon: longitude,
    timestamp: nowTs,
    speedMps: speedMps != null && Number.isFinite(speedMps) ? speedMps : null,
  };
  const windowBeforeAnchor = usableForDistance
    ? [...(state.gpsPositionWindow || []), rawFix].slice(-GPS_WINDOW_SIZE)
    : [];
  const filteredFix =
    windowBeforeAnchor.length > 0 ? medianGpsFix(windowBeforeAnchor) : rawFix;

  const deltaSec =
    state.lastGpsTimestamp != null ? (filteredFix.timestamp - state.lastGpsTimestamp) / 1000 : 0;
  const movedM = state.lastPosition
    ? calculateHaversineDistance(
        state.lastPosition.lat,
        state.lastPosition.lon,
        filteredFix.lat,
        filteredFix.lon
      ) * 1000
    : 0;

  // O portão cresce com a incerteza do fix para bloquear jitter estacionário.
  // Com boa precisão ele chega perto do mínimo nativo de 3 m observado no Runna.
  const moveGateM = Math.max(MIN_GPS_MOVE_M, acc * 0.5);
  const noiseFloorM = Math.max(2, acc * 0.3);
  const derivedKmh = deltaSec > 0 && movedM > 0 ? movedM / 1000 / (deltaSec / 3600) : 0;
  const dopplerKmh =
    speedMps != null && Number.isFinite(speedMps) && speedMps >= 0 ? speedMps * 3.6 : null;
  const slopeKmh = state.lastPosition
    ? positionalSlopeMps(state.lastPosition, windowBeforeAnchor, filteredFix) * 3.6
    : 0;
  const segmentSpeedMps = deltaSec > 0 ? movedM / deltaSec : 0;
  const accelerationMps2 =
    deltaSec > 0 && state.lastPosition != null
      ? Math.abs(segmentSpeedMps - (state.currentSpeedMps || 0)) / deltaSec
      : 0;
  const accelerationPlausible =
    deltaSec <= 0 || accelerationMps2 <= MAX_GPS_ACCELERATION_MPS2;

  const warmedUp = fixCount > GPS_WARMUP_FIXES && state.lastPosition != null;
  const dopplerMoving = dopplerKmh != null && dopplerKmh >= MIN_GPS_SPEED_KMH;
  const directionalCoherence = windowDirectionalCoherence(windowBeforeAnchor);
  const slopeEvidence =
    slopeKmh >= MIN_GPS_SPEED_KMH && slopeKmh <= MAX_PLAUSIBLE_SPEED_KMH;
  const recentlyMoving =
    state.lastMovementTs != null && nowTs - state.lastMovementTs <= STATIONARY_AFTER_S * 1000;
  const catchupEvidence =
    recentlyMoving &&
    directionalCoherence >= CATCHUP_DIRECTIONAL_COHERENCE &&
    movedM >= moveGateM &&
    derivedKmh <= MAX_PLAUSIBLE_SPEED_KMH;
  const positionalEvidence =
    windowBeforeAnchor.length >= MIN_WINDOW_FIXES &&
    directionalCoherence >= STATIONARY_NOISE_COHERENCE &&
    (slopeEvidence || catchupEvidence);
  const dopplerSaysMoving =
    dopplerKmh == null || dopplerKmh >= MIN_GPS_SPEED_KMH;
  const mustReanchor = state.gpsReanchorPending === true;

  const movementAccepted =
    usableForDistance &&
    warmedUp &&
    !mustReanchor &&
    movedM >= moveGateM &&
    derivedKmh <= MAX_PLAUSIBLE_SPEED_KMH &&
    accelerationPlausible &&
    positionalEvidence &&
    dopplerSaysMoving;
  const accepted = movementAccepted;

  const addedKm = accepted ? movedM / 1000 : 0;
  const newDistanceKm = state.currentDistanceKm + addedKm;

  // Enquanto a regressão indica parada, deslocamentos dentro da precisão do
  // GPS são tratados como ruído e a âncora acompanha a posição parada. Isso
  // evita tanto jitter quanto tempo parado herdado na próxima retomada.
  const slowNoiseReanchor =
    state.lastMovementTs != null &&
    slopeKmh < MIN_GPS_SPEED_KMH &&
    movedM < Math.max(acc, moveGateM);
  const canSilentlyReanchor =
    usableForDistance &&
    state.lastPosition != null &&
    !accepted &&
    !dopplerMoving &&
    slopeKmh < MIN_GPS_SPEED_KMH &&
    (movedM < noiseFloorM || (slowNoiseReanchor && directionalCoherence < STATIONARY_NOISE_COHERENCE));

  const warmupAnchoring = usableForDistance && (state.lastPosition == null || !warmedUp);
  const anchorMoves =
    usableForDistance && (accepted || warmupAnchoring || mustReanchor || canSilentlyReanchor);
  const anchorFix = mustReanchor ? rawFix : filteredFix;
  const lastPosition = anchorMoves
    ? { lat: anchorFix.lat, lon: anchorFix.lon }
    : state.lastPosition;
  const anchorTimestamp = anchorMoves ? anchorFix.timestamp : state.lastGpsTimestamp;
  const gpsPositionWindow = mustReanchor
    ? [rawFix]
    : accepted
      ? windowBeforeAnchor.filter((fix) => fix.timestamp >= filteredFix.timestamp)
      : windowBeforeAnchor;

  const gpsReanchorPending = state.gpsReanchorPending === true ? !anchorMoves : false;

  const lastMovementTs = movementAccepted || dopplerMoving ? nowTs : state.lastMovementTs;
  const isStationary = secondsSinceMovement(lastMovementTs, nowTs) > STATIONARY_AFTER_S;

  const isFirstPoint = state.routePoints.length === 0 && anchorMoves;
  const newRoutePoints =
    accepted || isFirstPoint
      ? capRoutePoints([...state.routePoints, [filteredFix.lat, filteredFix.lon] as RoutePoint])
      : state.routePoints;

  // Distância e tempo medem o mesmo segmento entre âncoras filtradas. Quando
  // a última evidência de movimento é antiga, descontamos a interrupção que
  // antecedeu a retomada; assim o catch-up da mediana preserva os metros reais
  // sem carregar o tempo em que o corredor ficou parado.
  const anchorSegmentSeconds =
    movementAccepted && state.lastGpsTimestamp != null
      ? Math.max(0, (filteredFix.timestamp - state.lastGpsTimestamp) / 1000)
      : 0;
  const freshSegmentSeconds =
    movementAccepted && state.lastGpsFixTs != null
      ? Math.max(0, (rawFix.timestamp - state.lastGpsFixTs) / 1000)
      : 0;
  const elapsedSinceMovement =
    movementAccepted && state.lastMovementTs != null
      ? Math.max(0, (nowTs - state.lastMovementTs) / 1000)
      : 0;
  // Pequenas variações de meio segundo são artefato da mediana; lacunas
  // maiores indicam uma parada/perda de evidência anterior à retomada.
  const stopEvidence = windowHasStopEvidence(windowBeforeAnchor, acc);
  const interruptionSeconds =
    elapsedSinceMovement > MOVEMENT_INTERRUPTION_GRACE_S && stopEvidence
      ? Math.max(0, elapsedSinceMovement - freshSegmentSeconds)
      : 0;
  const segmentSeconds = movementAccepted
    ? Math.max(0, anchorSegmentSeconds - interruptionSeconds)
    : 0;
  const movingSeconds = state.movingSeconds + segmentSeconds;

  const directSpeedMps =
    dopplerKmh != null && dopplerKmh > 0
      ? dopplerKmh / 3.6
      : segmentSpeedMps > 0
        ? Math.min(segmentSpeedMps, MAX_PLAUSIBLE_SPEED_KMH / 3.6)
        : null;
  const speedEvidence = movementAccepted
    ? pruneSpeedEvidence(
        [
          ...(state.speedEvidence || []),
          {
            timestampMs: nowTs,
            movingSeconds,
            distanceM: newDistanceKm * 1000,
            speedMps: directSpeedMps,
          },
        ],
        nowTs
      )
    : pruneSpeedEvidence(state.speedEvidence, nowTs);

  const smoothedSpeedMps = estimateSmoothedSpeedMps(
    {
      ...state,
      speedEvidence,
      currentSpeedMps: state.currentSpeedMps || 0,
    },
    nowTs
  );
  const speedKmh = smoothedSpeedMps * 3.6;
  const currentPaceMinKm = paceFromSpeedMps(smoothedSpeedMps);
  const instantPace = currentPaceMinKm > 0 ? currentPaceMinKm : calculateInstantPaceFromSpeed(speedKmh);
  const newRollingPaces = movementAccepted
    ? pushRollingPace(state.rollingPaces, instantPace)
    : state.rollingPaces;

  const avgPace = calculatePace(newDistanceKm, movingSeconds);
  const gradeFactor = estimateGradeEffort(newDistanceKm, state.elevationGainM);
  const calories = calculateCalories(newDistanceKm, movingSeconds, profile.weightKg, gradeFactor);
  const progressPercent =
    !state.isFreeRun && state.targetDistanceKm > 0
      ? Math.min(100, (newDistanceKm / state.targetDistanceKm) * 100)
      : Math.min(100, ((newDistanceKm % 5) / 5) * 100);
  const isCompleted =
    !state.isFreeRun && state.targetDistanceKm > 0 && newDistanceKm >= state.targetDistanceKm;

  const hasRealHr = state.bluetoothHrConnected && state.heartRateBpm > 0;
  const heartRateBpm = hasRealHr ? state.heartRateBpm : 0;
  const heartRateHistory = hasRealHr
    ? appendHeartRateSample(state.heartRateHistory, state.elapsedSeconds, heartRateBpm)
    : state.heartRateHistory;

  let metricSamples = state.metricSamples;
  if (hasRealHr && heartRateHistory.length > (state.heartRateHistory?.length ?? 0)) {
    metricSamples = appendMetricSample(metricSamples, {
      streamType: 'heartRate',
      timestampMs: nowTs,
      elapsedSeconds: state.elapsedSeconds,
      value: heartRateBpm,
      sourceDeviceName: 'Bluetooth LE',
    });
  }
  const lastSpeedMetricTs = (metricSamples || [])
    .filter((sample) => sample.streamType === 'speed')
    .reduce((latest, sample) => Math.max(latest, sample.timestampMs), 0);
  if (movementAccepted && smoothedSpeedMps > 0 && nowTs - lastSpeedMetricTs >= SPEED_EMISSION_INTERVAL_MS) {
    metricSamples = appendMetricSample(metricSamples, {
      streamType: 'speed',
      timestampMs: nowTs,
      elapsedSeconds: state.elapsedSeconds,
      value: smoothedSpeedMps,
      sourceDeviceName: 'GPS',
    });
  }

  const { newSplits, lastKmMarked } = computeSplits(
    newDistanceKm,
    state.currentDistanceKm,
    movingSeconds,
    state.splits,
    state.lastKmMarked
  );

  const startedByMotion = state.waitingForMotion === true && movementAccepted;
  const waitingForMotion = state.waitingForMotion === true ? !movementAccepted : false;
  const pauseEvents = startedByMotion
    ? [
        ...(state.pauseEvents || []),
        {
          type: 'start_on_motion' as const,
          timestampMs: nowTs,
          elapsedSeconds: state.elapsedSeconds,
        },
      ]
    : state.pauseEvents;

  const waypointEvent: 'start' | 'end' | null = isFirstPoint
    ? 'start'
    : isCompleted
      ? 'end'
      : null;
  const shouldRecordWaypoint = usableForDistance && (movementAccepted || isFirstPoint || warmedUp);
  const waypoints = shouldRecordWaypoint
    ? appendTrackWaypoint(
        state.waypoints,
        buildTrackWaypoint(
          state,
          filteredFix,
          Math.round(acc),
          !accepted,
          movementAccepted ? smoothedSpeedMps : 0,
          waypointEvent,
          movementAccepted ? newDistanceKm : state.currentDistanceKm,
          movementAccepted ? movingSeconds : state.movingSeconds
        )
      )
    : state.waypoints;

  return {
    ...state,
    currentDistanceKm: newDistanceKm,
    currentPaceMinKm,
    avgPaceMinKm: avgPace,
    speedKmh,
    calories: Math.round(calories),
    progressPercent,
    gpsAccuracy: Math.round(acc),
    gpsDegraded: false,
    gpsErrorCode: null,
    gpsErrorMessage: null,
    gpsFixCount: fixCount,
    isStationary,
    lastMovementTs,
    gpsReanchorPending,
    heartRateBpm,
    cadenceSpm: 0,
    heartRateHistory,
    metricSamples,
    speedEvidence,
    currentSpeedMps: smoothedSpeedMps,
    paceBand: resolvePaceBand(
      currentPaceMinKm,
      targetPaceForState(state),
      state.paceBand,
      smoothedSpeedMps
    ),
    waypoints,
    pauseEvents,
    waitingForMotion,
    startedAt: startedByMotion ? nowTs : state.startedAt,
    pausedAccumMs: startedByMotion ? 0 : state.pausedAccumMs,
    lastPosition,
    displayPosition: liveDisplayPosition,
    lastGpsTimestamp: anchorTimestamp,
    lastGpsFixTs: usableForDistance ? nowTs : state.lastGpsFixTs ?? null,
    gpsPositionWindow,
    routePoints: newRoutePoints,
    movingSeconds,
    splits: newSplits,
    lastKmMarked,
    rollingPaces: newRollingPaces,
    status: isCompleted ? 'completed' : 'running',
  };
}
