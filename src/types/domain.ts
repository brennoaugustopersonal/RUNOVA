/**
 * Tipos de domínio compartilhados do RUNOVA.
 * Fonte única de verdade para o estado de corrida, histórico e configurações.
 */

/** Ponto de rota no formato [latitude, longitude]. */
export type RoutePoint = [number, number];

export type RunMode = 'simulation' | 'gps';

export type RunStatus = 'idle' | 'running' | 'paused' | 'completed';

export type UnitSystem = 'metric' | 'imperial';

export interface Split {
  km: number;
  durationSeconds: number;
  paceMinKm: number;
  isBest: boolean;
}

export interface HeartRateSample {
  time: number;
  bpm: number;
}

export interface GeoPosition {
  lat: number;
  lon: number;
  accuracy?: number | null;
}

export interface GpsFixSample {
  lat: number;
  lon: number;
  timestamp: number;
  speedMps?: number | null;
}

/** Waypoint incremental da trilha, inclusive rejeições úteis para auditoria. */
export interface TrackWaypoint {
  lat: number;
  lon: number;
  timestampMs: number;
  elapsedSeconds: number;
  movingSeconds: number;
  distanceKm: number;
  speedMps: number;
  accuracyM: number | null;
  isFiltered: boolean;
  event?: 'start' | 'end' | null;
}

export type PauseEventType =
  | 'manual_pause'
  | 'manual_resume'
  | 'auto_pause'
  | 'auto_resume'
  | 'start_on_motion';

export interface RunPauseEvent {
  type: PauseEventType;
  timestampMs: number;
  elapsedSeconds: number;
}

export interface MetricSample {
  streamType: 'heartRate' | 'speed' | 'cadence';
  timestampMs: number;
  elapsedSeconds: number;
  value: number;
  sourceDeviceName?: string | null;
}

/** Amostra acumulada usada pela estimativa de velocidade por janela. */
export interface SpeedEvidenceSample {
  timestampMs: number;
  movingSeconds: number;
  distanceM: number;
  speedMps: number | null;
}

export type PaceBand = 'fast' | 'slow' | 'on-pace' | 'unknown';

export type WorkoutType = 'easy' | 'tempo' | 'interval' | 'long' | 'race' | 'free';

export type IntervalPhase = 'warmup' | 'work' | 'recovery' | 'cooldown';

export interface WorkoutStep {
  phase: IntervalPhase;
  label: string;
  durationSeconds: number;
  targetPaceMinKm?: number;
}

export interface IntervalConfig {
  id?: string;
  name: string;
  warmupSeconds: number;
  workSeconds: number;
  recoverySeconds: number;
  rounds: number;
  cooldownSeconds: number;
  workPaceMinKm?: number;
}

export interface ShoeRecord {
  id: string;
  name: string;
  brand?: string;
  maxKm: number;
  initialKm: number;
  retired: boolean;
  createdAt: string;
}

export interface PlanWorkout {
  id: string;
  week: number;
  day: number;
  title: string;
  description: string;
  type: WorkoutType;
  targetDistanceKm: number;
  targetDurationMinutes: number;
  intervalConfig?: IntervalConfig;
}

export interface TrainingPlanTemplate {
  id: string;
  name: string;
  level: 'Iniciante' | 'Intermediário' | 'Avançado' | 'Personalizado';
  goalLabel: string;
  weeks: number;
  summary: string;
  workouts: PlanWorkout[];
  source?: 'template' | 'generated';
  generatedAt?: string;
  adaptationSummary?: string;
}

export interface PlanGeneratorInput {
  goal: '5k' | '10k' | 'half' | 'fitness';
  ability: 'beginner' | 'intermediate' | 'advanced';
  daysPerWeek: number;
  longRunDay: number;
  raceDate?: string | null;
  terrain: 'flat' | 'mixed' | 'hilly';
  currentWeeklyKm: number;
  longestRunKm?: number;
  strengthSessionsPerWeek?: number;
  injuryRisk: 'low' | 'medium' | 'high';
  trainingFocus: 'finish' | 'speed' | 'endurance';
}

export interface TrainingPlanProgress {
  activePlanId: string | null;
  completedWorkoutIds: string[];
  /** Data de início do plano atualmente ativo (compatibilidade com versões antigas). */
  startedAt: string | null;
  /** Datas de início preservadas por plano, para permitir trocar e voltar sem trocar o calendário. */
  planStartedAt?: Record<string, string>;
}

export interface GhostPacerData {
  runId: string;
  label: string;
  distanceKm: number;
  durationSeconds: number;
  avgPaceMinKm: number;
  splits: Split[];
}

export interface RunState {
  targetDistanceKm: number;
  targetDurationSeconds: number;
  targetPaceMinKm: number;
  mode: RunMode;
  isFreeRun?: boolean;
  workoutType?: WorkoutType;
  workoutTitle?: string;
  intervalSteps?: WorkoutStep[];
  intervalConfig?: IntervalConfig | null;
  planWorkoutId?: string | null;
  ghostPacer?: GhostPacerData | null;

  elapsedSeconds: number;
  /** Tempo com movimento real detectado — base do ritmo médio e das calorias. */
  movingSeconds: number;
  currentDistanceKm: number;
  currentPaceMinKm: number;
  avgPaceMinKm: number;
  speedKmh: number;
  calories: number;
  progressPercent: number;

  heartRateBpm: number;
  cadenceSpm: number;

  routePoints: RoutePoint[];
  /** Última posição aceita como real (âncora do cálculo de distância). */
  lastPosition: GeoPosition | null;
  /** Último fix real recebido (<= 50 m) usado apenas para o marcador ao vivo no mapa. */
  displayPosition?: GeoPosition | null;
  gpsAccuracy: number | null;
  gpsDegraded: boolean;
  /** Código do último erro do watchPosition (1=permissão, 2=indisponível, 3=timeout). */
  gpsErrorCode?: number | null;
  /** Mensagem legível do último erro de GPS para exibir na UI. */
  gpsErrorMessage?: string | null;
  /** true quando nenhum movimento válido é detectado há alguns segundos. */
  isStationary: boolean;
  /** Fixes já aceitos — os primeiros são descartados (aquecimento do GPS). */
  gpsFixCount: number;
  /** Timestamp (ms) do último deslocamento aceito. */
  lastMovementTs: number | null;
  splits: Split[];
  lastKmMarked: number;

  status: RunStatus;
  speedMultiplier: number;

  rollingPaces: number[];
  heartRateHistory: HeartRateSample[];
  bluetoothHrConnected: boolean;
  lastGpsTimestamp: number | null;
  /** Timestamp do último fix utilizável, mesmo quando ele não vira âncora. */
  lastGpsFixTs?: number | null;
  /** Janela curta de fixes crus usada para mediana/regressão de movimento. */
  gpsPositionWindow?: GpsFixSample[];
  /** Após parada/perda de sinal, o próximo fix só reancora — nunca vira distância retroativa. */
  gpsReanchorPending?: boolean;
  /** Trilha incremental auditável; waypoints filtrados não entram na distância. */
  waypoints?: TrackWaypoint[];
  pauseEvents?: RunPauseEvent[];
  metricSamples?: MetricSample[];
  /** Evidência acumulada de distância/tempo para ritmo suavizado por janela. */
  speedEvidence?: SpeedEvidenceSample[];
  /** Velocidade suavizada em m/s antes de conversão para km/h/pace. */
  currentSpeedMps?: number;
  paceBand?: PaceBand;
  pauseSource?: 'manual' | 'auto' | null;
  /** Quando true, a sessão já foi aceita mas o cronômetro aguarda movimento real. */
  waitingForMotion?: boolean;
  autoPauseEnabled?: boolean;
  elevationGainM: number;
  lastElevationM: number | null;
  startedAt: number | null;
  /** Total de milissegundos em pausa — descontado do relógio de parede. */
  pausedAccumMs: number;
  /** Instante (ms) em que a pausa atual começou, ou null se está correndo. */
  pausedAtMs: number | null;
}

/** Corrida persistida no histórico local. */
export interface RunRecord {
  id: string;
  schemaVersion?: number;
  date: string;
  distanceKm: number;
  targetDistanceKm: number;
  durationSeconds: number;
  /** Tempo em movimento; ausente em corridas salvas antes desta métrica. */
  movingSeconds?: number;
  targetDurationSeconds: number;
  paceMinKm: number;
  targetPaceMinKm: number;
  speedKmh: number;
  calories: number;
  completedGoal: boolean;
  routePoints: RoutePoint[];
  waypoints?: TrackWaypoint[];
  pauseEvents?: RunPauseEvent[];
  metricSamples?: MetricSample[];
  splits: Split[];
  heartRateHistory: HeartRateSample[];
  mode: RunMode;
  speedMultiplier: number;
  elevationGainM: number;
  weather: WeatherSnapshot | null;
  locationLabel: string | null;
  notes?: string;
  feeling?: number | null;
  workoutType?: WorkoutType;
  workoutTitle?: string | null;
  shoeId?: string | null;
  isFreeRun?: boolean;
  ghostRunId?: string | null;
  source?: 'runova' | 'gpx';
}

export interface WeatherSnapshot {
  temperature: number;
  feelsLike: number;
  humidity: number;
  description: string;
  emoji: string;
  windSpeed: number;
  uvIndex: number;
  weatherCode: number;
}

export interface ForecastDay {
  date: string;
  tempMax: number;
  tempMin: number;
  precipitation: number;
  windSpeed: number;
  uvIndex: number;
  emoji: string;
  description: string;
}

export interface AirQuality {
  aqi: number;
  pm25: number;
  pm10: number;
  label: string;
  color: string;
}

export interface ConditionsScore {
  score: number;
  label: string;
}

export interface RunStats {
  totalDistanceKm: number;
  totalDurationSeconds: number;
  avgPaceMinKm: number;
  totalRuns: number;
  totalCalories: number;
  totalElevationM: number;
  currentStreakDays: number;
  thisWeekKm: number;
  lastRun: RunRecord | null;
}

export interface UserSettings {
  weightKg: number;
  heightCm: number;
  ageYears: number;
  restingHrBpm: number;
  maxHrBpm: number | null;
  voiceMuted: boolean;
  units: UnitSystem;
  audioCuesKm: boolean;
  weeklyGoalKm: number;
  defaultShoeId: string | null;
  autoPauseEnabled?: boolean;
  startOnMotionEnabled?: boolean;
  countdownSeconds?: number;
  weatherAdaptationEnabled?: boolean;
}

export interface ActiveRunSnapshot {
  savedAt: number;
  runState: RunState;
}

export interface StorageWriteResult {
  ok: boolean;
  runs: RunRecord[];
  warning?: string;
  error?: string;
}

/** Confiança declarada de uma métrica exibida ao usuário. */
export type MetricConfidence = 'measured' | 'calculated' | 'estimated' | 'simulated';

export interface PersonalRecord {
  label: string;
  distanceKm: number;
  durationSeconds: number;
  paceMinKm: number;
  runId: string;
  date: string;
}

export interface HeartRateZone {
  index: number;
  name: string;
  minBpm: number;
  maxBpm: number;
  color: string;
  seconds: number;
  percent: number;
}
