import {
  calculatePace,
  calculateSpeed,
  calculateCalories,
  calculateHaversineDistance,
} from '../utils/calculations';
import {
  estimateHeartRate,
  estimateCadence,
  calculateInstantPaceFromSpeed,
  resolveMaxHeartRate,
} from './physioEstimation';
import { estimateGradeEffort } from './elevationService';
import { getSettings } from './storageService';
import type { GpsFixSample, HeartRateSample, RoutePoint, RunMode, RunState, Split } from '../types/domain';

const MAX_LIVE_ROUTE_POINTS = 3000;

/** Acima disso o fix não é usado nem para o indicador de distância. */
export const MAX_GPS_ACCURACY_M = 50;
/** Só fixes com esta precisão (ou melhor) podem mover a distância. */
export const GPS_ACCURACY_FOR_DISTANCE_M = 25;
/** Deslocamento mínimo absoluto; o efetivo escala com a precisão do fix. */
const MIN_GPS_MOVE_M = 15;
/** Fixes iniciais usados apenas para ancorar a posição (aquecimento do GPS). */
const GPS_WARMUP_FIXES = 2;
/** Abaixo desta velocidade o usuário está parado — jitter, não deslocamento. */
const MIN_GPS_SPEED_KMH = 2;
const MAX_PLAUSIBLE_SPEED_KMH = 30;
/** Sem movimento aceito por este tempo, a sessão entra em estado "parado". */
const STATIONARY_AFTER_S = 15;
/** Precisão assumida quando o dispositivo não informa nenhuma. */
const ASSUMED_ACCURACY_M = 20;
const GPS_WINDOW_SIZE = 5;
const MIN_WINDOW_FIXES = 3;
const MIN_WINDOW_SPAN_S = 2;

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
  maxHr: number;
  restingHr: number;
}

function getProfile(): PhysioProfile {
  try {
    const settings = getSettings();
    return {
      weightKg: settings.weightKg || 72,
      maxHr: resolveMaxHeartRate(settings.ageYears, settings.maxHrBpm),
      restingHr: settings.restingHrBpm || 60,
    };
  } catch {
    return { weightKg: 72, maxHr: 190, restingHr: 60 };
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
  mode: RunMode = 'simulation'
): RunState {
  const distance = Number(targetDistanceKm) > 0 ? Number(targetDistanceKm) : 2.1;
  // Entradas inválidas (negativas/NaN) viram 1 minuto — nunca um ritmo-alvo
  // negativo, que envenenaria todos os cálculos derivados.
  const rawMinutes = Number(targetDurationMinutes);
  const minutes = Number.isFinite(rawMinutes) && rawMinutes >= 1 ? rawMinutes : 1;
  const targetDurationSeconds = Math.max(60, minutes * 60);
  const targetPace = minutes / distance;
  const profile = getProfile();

  return {
    targetDistanceKm: distance,
    targetDurationSeconds,
    targetPaceMinKm: targetPace,
    mode,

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

    heartRateBpm: estimateHeartRate(0, 0, profile.maxHr, profile.restingHr),
    cadenceSpm: 0,

    routePoints: [],
    lastPosition: null,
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
    elevationGainM: 0,
    lastElevationM: null,
    startedAt: null,
    pausedAccumMs: 0,
    pausedAtMs: null,
  };
}

export function tickRunSimulation(state: RunState, deltaSeconds = 1): RunState {
  if (state.status !== 'running') return state;

  const profile = getProfile();
  const effectiveDelta = deltaSeconds * (state.speedMultiplier || 1);
  const newElapsed = state.elapsedSeconds + effectiveDelta;
  const basePace = state.targetPaceMinKm || 5.7;

  let newDistanceKm = state.currentDistanceKm;
  let currentPace = state.currentPaceMinKm;

  if (state.mode === 'simulation') {
    const paceNoise = Math.sin(newElapsed / 8) * 0.15 + (Math.random() * 0.08 - 0.04);
    currentPace = Math.max(3.0, basePace + paceNoise);
    newDistanceKm += effectiveDelta / 60 / currentPace;
  }

  let isCompleted = false;
  if (newDistanceKm >= state.targetDistanceKm) {
    newDistanceKm = state.targetDistanceKm;
    isCompleted = true;
  }

  // No simulador o corredor nunca para: tempo total == tempo em movimento.
  const newMovingSeconds = state.mode === 'simulation' ? newElapsed : state.movingSeconds;

  const avgPace = calculatePace(newDistanceKm, newMovingSeconds);
  const speed = calculateSpeed(newDistanceKm, newMovingSeconds);
  const gradeFactor = estimateGradeEffort(newDistanceKm, state.elevationGainM);
  const calories = calculateCalories(newDistanceKm, newMovingSeconds, profile.weightKg, gradeFactor);
  const progressPercent = Math.min(100, (newDistanceKm / state.targetDistanceKm) * 100);

  const heartRateBpm = state.bluetoothHrConnected
    ? state.heartRateBpm
    : estimateHeartRate(speed, newMovingSeconds / 60, profile.maxHr, profile.restingHr);
  const cadenceSpm = estimateCadence(speed);

  // Rota sintética apenas no simulador — nunca contamina uma corrida por GPS.
  let newRoutePoints = state.routePoints;
  if (state.mode === 'simulation') {
    const angle = (newElapsed / 180) * Math.PI;
    const centerLat = -23.5874;
    const centerLon = -46.6576;
    const radius = 0.003 * (newDistanceKm + 0.1);
    const simLat = centerLat + Math.cos(angle) * radius;
    const simLon = centerLon + Math.sin(angle) * radius;
    const lastPoint = newRoutePoints[newRoutePoints.length - 1];
    const shouldAdd =
      !lastPoint ||
      Math.abs(simLat - lastPoint[0]) > 0.00005 ||
      Math.abs(simLon - lastPoint[1]) > 0.00005;
    if (shouldAdd) {
      newRoutePoints = capRoutePoints([...newRoutePoints, [simLat, simLon]]);
    }
  }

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
    currentDistanceKm: newDistanceKm,
    currentPaceMinKm: currentPace,
    avgPaceMinKm: avgPace,
    speedKmh: speed,
    calories: Math.round(calories),
    progressPercent,
    heartRateBpm,
    cadenceSpm,
    isStationary: state.mode === 'simulation' ? false : state.isStationary,
    heartRateHistory: appendHeartRateSample(state.heartRateHistory, newElapsed, heartRateBpm),
    routePoints: newRoutePoints,
    splits: newSplits,
    lastKmMarked,
    rollingPaces: pushRollingPace(state.rollingPaces, currentPace),
    status: isCompleted ? 'completed' : 'running',
  };
}

/**
 * Avanço do relógio numa corrida por GPS. A distância vem exclusivamente de
 * processGpsUpdate; aqui só o tempo corre — e o tempo em movimento só acumula
 * enquanto o GPS confirma deslocamento real.
 */
export function tickGpsRun(state: RunState, deltaSeconds = 1, nowMs = Date.now()): RunState {
  if (state.status !== 'running') return state;

  const profile = getProfile();
  const delta = Number.isFinite(deltaSeconds) && deltaSeconds > 0 ? deltaSeconds : 0;
  const newElapsed = state.elapsedSeconds + delta;
  const newDistanceKm = state.currentDistanceKm;

  const isStationary = secondsSinceMovement(state.lastMovementTs, nowMs) > STATIONARY_AFTER_S;
  // O tempo em movimento é contabilizado nos segmentos de deslocamento aceitos
  // pelo processGpsUpdate. Somar tempo aqui desalinhava ritmo/distância e
  // incluía até 15 s de parada após cada movimento.
  const newMovingSeconds = state.movingSeconds;
  const becameStationary = !state.isStationary && isStationary;
  const gpsReanchorPending =
    state.gpsReanchorPending === true || (becameStationary && state.lastMovementTs != null);

  const speedKmh = isStationary ? 0 : state.speedKmh;
  const currentPaceMinKm = isStationary ? 0 : state.currentPaceMinKm;

  const avgPace = calculatePace(newDistanceKm, newMovingSeconds);
  const gradeFactor = estimateGradeEffort(newDistanceKm, state.elevationGainM);
  const calories = calculateCalories(newDistanceKm, newMovingSeconds, profile.weightKg, gradeFactor);
  const progressPercent =
    state.targetDistanceKm > 0
      ? Math.min(100, (newDistanceKm / state.targetDistanceKm) * 100)
      : 0;

  const heartRateBpm = state.bluetoothHrConnected
    ? state.heartRateBpm
    : estimateHeartRate(speedKmh, newMovingSeconds / 60, profile.maxHr, profile.restingHr);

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
    cadenceSpm: estimateCadence(speedKmh),
    isStationary,
    gpsReanchorPending,
    heartRateHistory: appendHeartRateSample(state.heartRateHistory, newElapsed, heartRateBpm),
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

  // Fixes imprecisos não movem a distância, mas atualizam o indicador de sinal.
  if (accuracy != null && Number.isFinite(accuracy) && accuracy > MAX_GPS_ACCURACY_M) {
    return {
      ...state,
      gpsAccuracy: Math.round(accuracy),
      gpsDegraded: true,
      gpsErrorCode: null,
      gpsErrorMessage: `Precisão baixa (±${Math.round(accuracy)} m). Vá para área aberta.`,
      gpsPositionWindow: [],
    };
  }

  const profile = getProfile();
  const acc =
    accuracy != null && Number.isFinite(accuracy) && accuracy > 0 ? accuracy : ASSUMED_ACCURACY_M;
  const usableForDistance = acc <= GPS_ACCURACY_FOR_DISTANCE_M;
  const fixCount = usableForDistance ? state.gpsFixCount + 1 : state.gpsFixCount;

  const rawFix: GpsFixSample = { lat: latitude, lon: longitude, timestamp: nowTs };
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

  // O portão cresce com a incerteza do fix. A mediana já removeu picos
  // isolados; este portão descarta o deslocamento ainda indistinguível de ruído.
  const moveGateM = Math.max(MIN_GPS_MOVE_M, acc * 0.8);
  const noiseFloorM = Math.max(4, acc * 0.35);
  const derivedKmh = deltaSec > 0 && movedM > 0 ? movedM / 1000 / (deltaSec / 3600) : 0;
  const dopplerKmh =
    speedMps != null && Number.isFinite(speedMps) && speedMps >= 0 ? speedMps * 3.6 : null;
  const slopeKmh = state.lastPosition
    ? positionalSlopeMps(state.lastPosition, windowBeforeAnchor, filteredFix) * 3.6
    : 0;

  const warmedUp = fixCount > GPS_WARMUP_FIXES && state.lastPosition != null;
  const dopplerMoving = dopplerKmh != null && dopplerKmh >= MIN_GPS_SPEED_KMH;
  const dopplerSaysMoving = dopplerKmh == null || dopplerKmh >= MIN_GPS_SPEED_KMH;
  const positionalEvidence =
    windowBeforeAnchor.length >= MIN_WINDOW_FIXES &&
    slopeKmh >= MIN_GPS_SPEED_KMH &&
    slopeKmh <= MAX_PLAUSIBLE_SPEED_KMH;
  const mustReanchor = state.gpsReanchorPending === true;

  const movementAccepted =
    usableForDistance &&
    warmedUp &&
    !mustReanchor &&
    movedM >= moveGateM &&
    derivedKmh <= MAX_PLAUSIBLE_SPEED_KMH &&
    positionalEvidence &&
    dopplerSaysMoving;
  // Ao parar, a mediana ainda pode estar carregando os últimos metros reais.
  // Se havia evidência recente de movimento, fechamos esse segmento na transição
  // para estacionário; sem isso a cauda filtrada seria contada depois como se
  // a pausa inteira tivesse sido percorrida.
  const closingPendingMovement =
    !movementAccepted &&
    mustReanchor &&
    movedM >= moveGateM &&
    state.lastMovementTs != null;
  const accepted = movementAccepted || closingPendingMovement;

  const addedKm = accepted ? movedM / 1000 : 0;
  const newDistanceKm = state.currentDistanceKm + addedKm;

  // Enquanto tudo indica ruído estacionário, a âncora acompanha a posição
  // filtrada sem somar distância. Isso impede que o tempo parado entre no
  // denominador/intervalo do próximo segmento de movimento.
  const stationaryNoiseReanchor =
    state.isStationary &&
    state.lastMovementTs != null &&
    movedM < moveGateM &&
    slopeKmh < MIN_GPS_SPEED_KMH;
  const canSilentlyReanchor =
    usableForDistance &&
    state.lastPosition != null &&
    !accepted &&
    !dopplerMoving &&
    slopeKmh < MIN_GPS_SPEED_KMH &&
    (movedM < noiseFloorM || stationaryNoiseReanchor);

  const warmupAnchoring = usableForDistance && (state.lastPosition == null || !warmedUp);
  const anchorMoves =
    usableForDistance && (accepted || warmupAnchoring || mustReanchor || canSilentlyReanchor);
  // No fechamento de cauda o ponto filtrado ainda está atrasado; a âncora
  // futura precisa ser o fix atual (já parado), não a mediana defasada.
  const anchorFix = closingPendingMovement ? rawFix : filteredFix;
  const lastPosition = anchorMoves
    ? { lat: anchorFix.lat, lon: anchorFix.lon }
    : state.lastPosition;
  const anchorTimestamp = anchorMoves ? anchorFix.timestamp : state.lastGpsTimestamp;
  // Ao reancorar ruído estacionário precisamos manter o histórico curto;
  // sem ele a regressão nunca acumula evidência suficiente e a âncora passa
  // a "perseguir" quem começou a correr. Ao aceitar movimento ou reancorar
  // após uma parada, descartamos o trecho anterior para não medir para trás.
  const gpsPositionWindow = accepted || mustReanchor
    ? windowBeforeAnchor.filter((fix) => fix.timestamp >= filteredFix.timestamp)
    : windowBeforeAnchor;

  // Depois de uma parada/perda de sinal, o primeiro fix bom só reancora. Isso
  // descarta o intervalo desconhecido em vez de transformar pausa em distância
  // ou em tempo de movimento retroativo.
  const gpsReanchorPending = state.gpsReanchorPending === true ? !anchorMoves : false;

  // Evidência positional ou Doppler evita falso "parado" enquanto o
  // deslocamento ainda está acumulando para vencer o portão. O fechamento de
  // cauda ao parar não renova este timestamp — ele representa movimento atual.
  const positionalMovementNow = positionalEvidence && movedM >= moveGateM;
  const lastMovementTs =
    movementAccepted || dopplerMoving || positionalMovementNow ? nowTs : state.lastMovementTs;
  const isStationary = secondsSinceMovement(lastMovementTs, nowTs) > STATIONARY_AFTER_S;

  // A rota registra apenas deslocamentos aceitos (e o ponto de partida),
  // mantendo o traçado do mapa livre do zigue-zague de jitter.
  const isFirstPoint = state.routePoints.length === 0 && anchorMoves;
  const newRoutePoints =
    accepted || isFirstPoint
      ? capRoutePoints([...state.routePoints, [filteredFix.lat, filteredFix.lon] as RoutePoint])
      : state.routePoints;

  let speedKmh = isStationary ? 0 : state.speedKmh;
  let currentPaceMinKm = isStationary ? 0 : state.currentPaceMinKm;
  let newRollingPaces = state.rollingPaces;

  if (movementAccepted) {
    speedKmh = dopplerKmh != null && dopplerKmh > 0 ? dopplerKmh : slopeKmh;
    const instantPace = calculateInstantPaceFromSpeed(speedKmh);
    newRollingPaces = pushRollingPace(state.rollingPaces, instantPace);
    currentPaceMinKm =
      newRollingPaces.length > 0
        ? newRollingPaces.reduce((a, b) => a + b, 0) / newRollingPaces.length
        : instantPace;
  }

  // Distância e tempo em movimento nascem do mesmo segmento aceito. Sem isso,
  // a distância acumulada durante a janela de confirmação aparecia sem o tempo
  // correspondente (ou a parada aparecia no tempo), gerando ritmo inconsistente.
  const segmentEndTs = closingPendingMovement
    ? Math.min(filteredFix.timestamp, state.lastMovementTs ?? filteredFix.timestamp)
    : filteredFix.timestamp;
  const segmentSeconds = accepted
    ? Math.max(0, (segmentEndTs - (state.lastGpsTimestamp ?? segmentEndTs)) / 1000)
    : 0;
  const movingSeconds = state.movingSeconds + segmentSeconds;
  const avgPace = calculatePace(newDistanceKm, movingSeconds);
  const gradeFactor = estimateGradeEffort(newDistanceKm, state.elevationGainM);
  const calories = calculateCalories(newDistanceKm, movingSeconds, profile.weightKg, gradeFactor);
  const progressPercent =
    state.targetDistanceKm > 0
      ? Math.min(100, (newDistanceKm / state.targetDistanceKm) * 100)
      : 0;
  const isCompleted = state.targetDistanceKm > 0 && newDistanceKm >= state.targetDistanceKm;

  const heartRateBpm = state.bluetoothHrConnected
    ? state.heartRateBpm
    : estimateHeartRate(speedKmh, movingSeconds / 60, profile.maxHr, profile.restingHr);

  const { newSplits, lastKmMarked } = computeSplits(
    newDistanceKm,
    state.currentDistanceKm,
    movingSeconds,
    state.splits,
    state.lastKmMarked
  );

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
    cadenceSpm: estimateCadence(speedKmh),
    heartRateHistory: appendHeartRateSample(state.heartRateHistory, state.elapsedSeconds, heartRateBpm),
    lastPosition,
    lastGpsTimestamp: anchorTimestamp,
    gpsPositionWindow,
    routePoints: newRoutePoints,
    movingSeconds,
    splits: newSplits,
    lastKmMarked,
    rollingPaces: newRollingPaces,
    status: isCompleted ? 'completed' : 'running',
  };
}
