import type {
  ActiveRunSnapshot,
  RoutePoint,
  RunRecord,
  RunState,
  ShoeRecord,
  StorageWriteResult,
  UserSettings,
  WorkoutType,
} from '../types/domain';

const STORAGE_KEY = 'runova_runs_history_v1';
const ACTIVE_RUN_KEY = 'runova_active_run_v1';
const SETTINGS_KEY = 'runova_settings_v1';
const SHOES_KEY = 'runova_shoes_v1';
const CURRENT_SCHEMA_VERSION = 2;
const MAX_ROUTE_POINTS = 5000;
const MAX_STORAGE_ITEMS = 200;
const SNAPSHOT_TTL_MS = 12 * 60 * 60 * 1000;
const VALID_WORKOUT_TYPES: WorkoutType[] = ['easy', 'tempo', 'interval', 'long', 'race', 'free'];

/**
 * Cache em memória: guarda o último raw string + array já parseado,
 * evitando JSON.parse em toda leitura (o histórico é lido a cada render).
 */
let memoryCacheRaw: string | null = null;
let memoryCache: RunRecord[] | null = null;

function safeGetItem(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function trimRoutePoints(points: unknown): RoutePoint[] {
  if (!Array.isArray(points)) return [];
  const valid = points.filter(
    (p): p is RoutePoint =>
      Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
  );
  if (valid.length <= MAX_ROUTE_POINTS) return valid;
  const step = Math.ceil(valid.length / MAX_ROUTE_POINTS);
  return valid.filter((_, i) => i % step === 0 || i === valid.length - 1);
}

export function getStoredRuns(): RunRecord[] {
  try {
    const rawData = safeGetItem(STORAGE_KEY);
    if (memoryCache !== null && memoryCacheRaw === rawData) {
      return memoryCache;
    }
    if (!rawData) {
      memoryCacheRaw = rawData;
      memoryCache = [];
      return memoryCache;
    }
    const parsed: unknown = JSON.parse(rawData);
    memoryCacheRaw = rawData;
    memoryCache = Array.isArray(parsed) ? (parsed as RunRecord[]) : [];
    return memoryCache;
  } catch {
    memoryCacheRaw = null;
    memoryCache = [];
    return memoryCache;
  }
}

function invalidateCache(): void {
  memoryCacheRaw = null;
  memoryCache = null;
}

function toNonNegative(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Valida e normaliza os dados de uma corrida antes de persistir. */
function validateRunData(data: Partial<RunRecord> & Record<string, unknown>) {
  const rawFeeling = Number(data.feeling);
  const feeling =
    Number.isFinite(rawFeeling) && rawFeeling >= 1 && rawFeeling <= 5
      ? Math.round(rawFeeling)
      : null;
  const workoutType =
    typeof data.workoutType === 'string' &&
    VALID_WORKOUT_TYPES.includes(data.workoutType as WorkoutType)
      ? (data.workoutType as WorkoutType)
      : undefined;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    distanceKm: toNonNegative(data.distanceKm),
    targetDistanceKm: toNonNegative(data.targetDistanceKm),
    durationSeconds: Math.floor(toNonNegative(data.durationSeconds)),
    movingSeconds: Math.floor(toNonNegative(data.movingSeconds)),
    targetDurationSeconds: Math.floor(toNonNegative(data.targetDurationSeconds)),
    paceMinKm: toNonNegative(data.paceMinKm),
    speedKmh: toNonNegative(data.speedKmh),
    calories: Math.round(toNonNegative(data.calories)),
    completedGoal: Boolean(data.completedGoal),
    routePoints: trimRoutePoints(data.routePoints),
    waypoints: Array.isArray(data.waypoints)
      ? data.waypoints.filter((w) => w && Number.isFinite(w.lat) && Number.isFinite(w.lon)).slice(-1000)
      : [],
    pauseEvents: Array.isArray(data.pauseEvents)
      ? data.pauseEvents.filter((e) => e && typeof e.type === 'string').slice(-200)
      : [],
    metricSamples: Array.isArray(data.metricSamples)
      ? data.metricSamples.filter((m) => m && typeof m.streamType === 'string' && Number.isFinite(m.value)).slice(-900)
      : [],
    splits: Array.isArray(data.splits) ? data.splits : [],
    heartRateHistory: Array.isArray(data.heartRateHistory)
      ? data.heartRateHistory.slice(-600)
      : [],
    mode: data.mode === 'simulation' ? ('simulation' as const) : ('gps' as const),
    speedMultiplier: Math.max(1, Math.round(toNonNegative(data.speedMultiplier, 1))),
    elevationGainM: Math.round(toNonNegative(data.elevationGainM)),
    targetPaceMinKm: toNonNegative(data.targetPaceMinKm),
    weather: data.weather ?? null,
    locationLabel: typeof data.locationLabel === 'string' ? data.locationLabel : null,
    notes: typeof data.notes === 'string' ? data.notes.slice(0, 1000) : undefined,
    feeling,
    workoutType,
    workoutTitle: typeof data.workoutTitle === 'string' ? data.workoutTitle.slice(0, 80) : null,
    shoeId: typeof data.shoeId === 'string' && data.shoeId.trim() ? data.shoeId : null,
    isFreeRun: Boolean(data.isFreeRun),
    ghostRunId: typeof data.ghostRunId === 'string' ? data.ghostRunId : null,
    source: data.source === 'gpx' ? ('gpx' as const) : ('runova' as const),
  };
}

function writeRuns(updatedRuns: RunRecord[]): StorageWriteResult {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedRuns));
    invalidateCache();
    return { ok: true, runs: updatedRuns };
  } catch (error) {
    const err = error as { name?: string; code?: number; message?: string };
    // Quota estourada: tenta de novo sem os dados pesados (rota + FC).
    if (err?.name === 'QuotaExceededError' || err?.code === 22) {
      try {
        const stripped = updatedRuns.map((r) => ({
          ...r,
          routePoints: (r.routePoints || []).slice(0, 200),
          waypoints: (r.waypoints || []).slice(-300),
          pauseEvents: (r.pauseEvents || []).slice(-100),
          metricSamples: (r.metricSamples || []).slice(-150),
          heartRateHistory: (r.heartRateHistory || []).slice(-100),
        }));
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stripped));
        invalidateCache();
        return { ok: true, runs: stripped, warning: 'storage_trimmed' };
      } catch {
        // segue para o retorno de falha
      }
    }
    // Nunca zera o histórico da UI em caso de falha — devolve o estado anterior.
    return { ok: false, runs: getStoredRuns(), error: err?.message || 'storage_error' };
  }
}

function newRunId(): string {
  try {
    const c = globalThis.crypto as Crypto | undefined;
    if (c?.randomUUID) return c.randomUUID();
  } catch {
    // fallback abaixo — Math.random é suficiente como identificador local
  }
  return `run-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function isZeroRun(data: Partial<RunRecord> & Record<string, unknown>): boolean {
  return toNonNegative(data.distanceKm) <= 0 && Math.floor(toNonNegative(data.durationSeconds)) <= 0 && Math.floor(toNonNegative(data.movingSeconds)) <= 0;
}

function buildRunEntry(newRunData: Partial<RunRecord> & Record<string, unknown>): RunRecord {
  return {
    id: newRunId(),
    date: new Date().toISOString(),
    ...validateRunData(newRunData),
  } as RunRecord;
}

/**
 * Salva uma nova corrida no histórico.
 * Em caso de falha devolve a lista anterior — nunca esvazia o histórico.
 */
export function saveRun(newRunData: Partial<RunRecord> & Record<string, unknown>): RunRecord[] {
  if (isZeroRun(newRunData)) return getStoredRuns();
  const currentRuns = getStoredRuns();
  const updatedRuns = [buildRunEntry(newRunData), ...currentRuns].slice(0, MAX_STORAGE_ITEMS);
  const result = writeRuns(updatedRuns);
  return result.ok ? result.runs : currentRuns;
}

export interface SaveRunResult extends StorageWriteResult {
  run: RunRecord;
}

/** Igual a saveRun, mas devolve o resultado explícito para feedback na UI. */
export function saveRunWithResult(
  newRunData: Partial<RunRecord> & Record<string, unknown>
): SaveRunResult {
  const currentRuns = getStoredRuns();
  if (isZeroRun(newRunData)) return { ok: false, runs: currentRuns, run: buildRunEntry(newRunData), error: 'zero_run' };
  const runEntry = buildRunEntry(newRunData);
  const updatedRuns = [runEntry, ...currentRuns].slice(0, MAX_STORAGE_ITEMS);
  const result = writeRuns(updatedRuns);
  // Mesmo se a escrita falhar, a UI recebe a corrida recém-criada para exibir o resumo.
  return { ...result, run: result.ok ? (result.runs[0] ?? runEntry) : runEntry };
}

/**
 * Aplica um patch a uma corrida já salva (usado pelo enriquecimento
 * assíncrono de elevação e localização).
 */
export function updateRun(runId: string, patch: Partial<RunRecord>): RunRecord[] {
  const currentRuns = getStoredRuns();
  let changed = false;
  const updatedRuns = currentRuns.map((run) => {
    if (run.id !== runId) return run;
    changed = true;
    return { ...run, ...patch };
  });
  if (!changed) return currentRuns;
  const result = writeRuns(updatedRuns);
  return result.runs;
}

/** Remove uma corrida do histórico pelo ID. */
export function deleteRun(runId: string): RunRecord[] {
  const currentRuns = getStoredRuns();
  const updatedRuns = currentRuns.filter((run) => run.id !== runId);
  return writeRuns(updatedRuns).runs;
}

/** Limpa todo o histórico. */
export function clearStoredRuns(): RunRecord[] {
  try {
    localStorage.removeItem(STORAGE_KEY);
    invalidateCache();
    return [];
  } catch {
    return getStoredRuns();
  }
}

/** Importa um histórico (merge por id, sanitizando via validateRunData + guard id/date). */
export function importRuns(incoming: RunRecord[]): RunRecord[] {
  if (!Array.isArray(incoming)) return getStoredRuns();
  const current = getStoredRuns();
  const byId = new Map<string, RunRecord>();
  for (const run of current) {
    if (run && typeof run.id === 'string') byId.set(run.id, run);
  }
  for (const raw of incoming as Array<Partial<RunRecord> & Record<string, unknown>>) {
    if (!raw || typeof raw !== 'object') continue;
    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id : newRunId();
    if (byId.has(id)) continue;
    if (Array.isArray(raw.splits)) raw.splits = raw.splits.filter((s) => s && typeof s === 'object' && (Number.isFinite(Number((s as unknown as Record<string, unknown>).km)) || Number.isFinite(Number((s as unknown as Record<string, unknown>).durationSeconds))));
    const ts = typeof raw.date === 'string' ? Date.parse(raw.date) : NaN;
    byId.set(id, { ...validateRunData(raw), id, date: Number.isNaN(ts) ? new Date().toISOString() : (raw.date as string) } as RunRecord);
  }
  const merged = Array.from(byId.values())
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, MAX_STORAGE_ITEMS);
  return writeRuns(merged).runs;
}

// ─── Snapshot da corrida ativa (recuperação após crash) ───

export function saveActiveRunSnapshot(runState: RunState | null): boolean {
  if (!runState) return false;
  try {
    const snapshot: ActiveRunSnapshot = {
      savedAt: Date.now(),
      runState: {
        ...runState,
        routePoints: trimRoutePoints(runState.routePoints).slice(-2000),
        heartRateHistory: (runState.heartRateHistory || []).slice(-300),
        waypoints: (runState.waypoints || []).slice(-1000),
        pauseEvents: (runState.pauseEvents || []).slice(-200),
        metricSamples: (runState.metricSamples || []).slice(-400),
      },
    };
    localStorage.setItem(ACTIVE_RUN_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

export function loadActiveRunSnapshot(): ActiveRunSnapshot | null {
  try {
    const raw = safeGetItem(ACTIVE_RUN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveRunSnapshot | null;
    if (!parsed?.runState) return null;
    if (parsed.savedAt && Date.now() - parsed.savedAt > SNAPSHOT_TTL_MS) {
      clearActiveRunSnapshot();
      return null;
    }
    // Snapshots gravados por versões anteriores não têm os campos de
    // movimento; sem os padrões, somas com undefined virariam NaN.
    const state = parsed.runState;
    return {
      ...parsed,
      runState: {
        ...state,
        movingSeconds: Number.isFinite(state.movingSeconds) ? state.movingSeconds : 0,
        isStationary: state.isStationary ?? true,
        gpsFixCount: Number.isFinite(state.gpsFixCount) ? state.gpsFixCount : 0,
        lastMovementTs: state.lastMovementTs ?? null,
        gpsPositionWindow: Array.isArray(state.gpsPositionWindow) ? state.gpsPositionWindow : [],
        lastGpsFixTs: state.lastGpsFixTs ?? null,
        gpsReanchorPending: state.gpsReanchorPending === true,
        waypoints: Array.isArray(state.waypoints) ? state.waypoints : [],
        pauseEvents: Array.isArray(state.pauseEvents) ? state.pauseEvents : [],
        metricSamples: Array.isArray(state.metricSamples) ? state.metricSamples : [],
        speedEvidence: Array.isArray(state.speedEvidence) ? state.speedEvidence : [],
        currentSpeedMps: Number.isFinite(state.currentSpeedMps) ? state.currentSpeedMps : 0,
        paceBand: state.paceBand ?? 'unknown',
        pauseSource: state.pauseSource ?? null,
        waitingForMotion: state.waitingForMotion === true,
        autoPauseEnabled: state.autoPauseEnabled === true,
        pausedAccumMs: Number.isFinite(state.pausedAccumMs) ? state.pausedAccumMs : 0,
        pausedAtMs: state.pausedAtMs ?? null,
      },
    };
  } catch {
    return null;
  }
}

export function clearActiveRunSnapshot(): void {
  try {
    localStorage.removeItem(ACTIVE_RUN_KEY);
  } catch {
    // ignorado — armazenamento indisponível
  }
}

// ─── Configurações do usuário ───

export const DEFAULT_SETTINGS: UserSettings = {
  weightKg: 72,
  heightCm: 172,
  ageYears: 30,
  restingHrBpm: 60,
  maxHrBpm: null,
  voiceMuted: false,
  units: 'metric',
  audioCuesKm: true,
  weeklyGoalKm: 15,
  defaultShoeId: null,
  autoPauseEnabled: false,
  startOnMotionEnabled: false,
  countdownSeconds: 3,
  weatherAdaptationEnabled: true,
};

const SETTINGS_BOUNDS: Record<string, [number, number]> = {
  weightKg: [30, 250],
  heightCm: [100, 230],
  ageYears: [10, 100],
  restingHrBpm: [30, 110],
  weeklyGoalKm: [1, 300],
};

function sanitizeSettings(raw: Partial<UserSettings>): UserSettings {
  const merged = { ...DEFAULT_SETTINGS, ...raw };
  for (const [key, [min, max]] of Object.entries(SETTINGS_BOUNDS)) {
    const value = Number(merged[key as keyof UserSettings]);
    const fallback = DEFAULT_SETTINGS[key as keyof UserSettings] as number;
    (merged as Record<string, unknown>)[key] =
      Number.isFinite(value) && value >= min && value <= max ? value : fallback;
  }
  const maxHr = Number(merged.maxHrBpm);
  merged.maxHrBpm = Number.isFinite(maxHr) && maxHr > 100 && maxHr < 230 ? maxHr : null;
  merged.units = merged.units === 'imperial' ? 'imperial' : 'metric';
  merged.voiceMuted = Boolean(merged.voiceMuted);
  merged.audioCuesKm = merged.audioCuesKm !== false;
  merged.autoPauseEnabled = Boolean(merged.autoPauseEnabled);
  merged.startOnMotionEnabled = Boolean(merged.startOnMotionEnabled);
  merged.countdownSeconds = [3, 5, 10].includes(Number(merged.countdownSeconds))
    ? Number(merged.countdownSeconds)
    : 3;
  merged.weatherAdaptationEnabled = merged.weatherAdaptationEnabled !== false;
  merged.defaultShoeId =
    typeof merged.defaultShoeId === 'string' && merged.defaultShoeId.trim()
      ? merged.defaultShoeId
      : null;
  return merged;
}

let settingsCache: UserSettings | null = null;

export function getSettings(): UserSettings {
  if (settingsCache) return settingsCache;
  try {
    const raw = safeGetItem(SETTINGS_KEY);
    settingsCache = sanitizeSettings(raw ? (JSON.parse(raw) as Partial<UserSettings>) : {});
  } catch {
    settingsCache = { ...DEFAULT_SETTINGS };
  }
  return settingsCache;
}

export function saveSettings(partial: Partial<UserSettings>): UserSettings {
  const next = sanitizeSettings({ ...getSettings(), ...partial });
  settingsCache = next;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // mantém apenas em memória se o armazenamento falhar
  }
  return next;
}

/** Usado nos testes e ao trocar de dispositivo — descarta o cache em memória. */
export function resetSettingsCache(): void {
  settingsCache = null;
}

// ─── Tênis / Equipamentos ───

export function getStoredShoes(): ShoeRecord[] {
  try {
    const raw = safeGetItem(SHOES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is ShoeRecord => Boolean(item && typeof item.id === 'string' && typeof item.name === 'string'))
      .map((item) => ({
        id: item.id,
        name: item.name.slice(0, 60),
        brand: typeof item.brand === 'string' ? item.brand.slice(0, 40) : undefined,
        maxKm: Math.max(100, Math.min(2000, Number(item.maxKm) || 600)),
        initialKm: Math.max(0, Number(item.initialKm) || 0),
        retired: Boolean(item.retired),
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

function writeShoes(shoes: ShoeRecord[]): ShoeRecord[] {
  try {
    localStorage.setItem(SHOES_KEY, JSON.stringify(shoes));
  } catch {
    // armazenamento indisponível
  }
  return shoes;
}

export function saveShoe(input: {
  name: string;
  brand?: string;
  maxKm?: number;
  initialKm?: number;
}): ShoeRecord[] {
  const name = input.name.trim().slice(0, 60);
  if (!name) return getStoredShoes();
  const shoe: ShoeRecord = {
    id: `shoe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    brand: input.brand?.trim().slice(0, 40) || undefined,
    maxKm: Math.max(100, Math.min(2000, Number(input.maxKm) || 600)),
    initialKm: Math.max(0, Number(input.initialKm) || 0),
    retired: false,
    createdAt: new Date().toISOString(),
  };
  return writeShoes([shoe, ...getStoredShoes()]);
}

export function updateShoe(shoeId: string, patch: Partial<ShoeRecord>): ShoeRecord[] {
  const next = getStoredShoes().map((shoe) =>
    shoe.id === shoeId ? { ...shoe, ...patch, id: shoe.id } : shoe
  );
  return writeShoes(next);
}

export function deleteShoe(shoeId: string): ShoeRecord[] {
  return writeShoes(getStoredShoes().filter((shoe) => shoe.id !== shoeId));
}

export function getShoeTotalKm(shoe: ShoeRecord, runs: RunRecord[]): number {
  const loggedKm = runs
    .filter((run) => run.shoeId === shoe.id)
    .reduce((sum, run) => sum + (Number(run.distanceKm) || 0), 0);
  return shoe.initialKm + loggedKm;
}

/** Estimativa do espaço usado pelo app no localStorage, em KB. */
export function getStorageUsageKb(): number {
  try {
    const runs = safeGetItem(STORAGE_KEY)?.length ?? 0;
    const active = safeGetItem(ACTIVE_RUN_KEY)?.length ?? 0;
    const settings = safeGetItem(SETTINGS_KEY)?.length ?? 0;
    const shoes = safeGetItem(SHOES_KEY)?.length ?? 0;
    return Math.round(((runs + active + settings + shoes) * 2) / 1024);
  } catch {
    return 0;
  }
}
