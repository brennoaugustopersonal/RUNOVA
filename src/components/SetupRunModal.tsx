import { memo, useCallback, useEffect, useState } from 'react';
import {
  X,
  Target,
  Clock,
  Zap,
  Play,
  Sparkles,
  Navigation,
  CloudSun,
  Shield,
  AlertTriangle,
  Infinity as InfinityIcon,
  Timer,
  Ghost,
} from 'lucide-react';
import { formatPace, formatDistance, formatDate, distanceUnitLabel } from '../utils/formatters';
import { useModalA11y } from '../hooks/useModalA11y';
import { fetchWeatherForecast } from '../services/weatherService';
import {
  INTERVAL_PRESETS,
  buildWorkoutSteps,
  createGhostPacerFromRun,
  getTotalWorkoutDurationSeconds,
} from '../services/workoutService';
import type { RunStartOptions } from '../services/runEngine';
import type { ForecastDay, IntervalConfig, RunMode, RunRecord, UnitSystem } from '../types/domain';

const QUICK_DISTANCES = [1, 2.1, 3, 5, 10, 21.1];
const DAY_LABELS = ['Hoje', 'Amanhã', 'Depois'];

type WorkoutKind = 'goal' | 'free' | 'interval';

interface SetupRunModalProps {
  isOpen: boolean;
  units?: UnitSystem;
  runs?: RunRecord[];
  onClose: () => void;
  onStartRun: (
    targetDistanceKm: number,
    targetDurationMinutes: number,
    mode: RunMode,
    options?: RunStartOptions
  ) => void;
}

function SetupRunModalFn({
  isOpen,
  units = 'metric',
  runs = [],
  onClose,
  onStartRun,
}: SetupRunModalProps) {
  const [distanceKm, setDistanceKm] = useState(2.1);
  const [durationMinutes, setDurationMinutes] = useState(12);
  const [workoutKind, setWorkoutKind] = useState<WorkoutKind>('goal');
  const [intervalConfig, setIntervalConfig] = useState<IntervalConfig>(INTERVAL_PRESETS[0]);
  const [ghostRunId, setGhostRunId] = useState<string>('');
  const [forecast, setForecast] = useState<ForecastDay[] | null>(null);
  const [gpsStatus, setGpsStatus] = useState<
    'checking' | 'ready' | 'denied' | 'unavailable' | 'unsupported'
  >('checking');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);

  const containerRef = useModalA11y(isOpen, onClose);

  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    setGpsStatus('checking');
    setGpsAccuracy(null);
    setForecast(null);

    const loadForecast = async (lat: number, lon: number) => {
      const days = await fetchWeatherForecast(lat, lon);
      if (!cancelled && days) setForecast(days);
    };

    if (!('geolocation' in navigator)) {
      setGpsStatus('unsupported');
    } else {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled) return;
          setGpsAccuracy(
            typeof pos.coords.accuracy === 'number' ? Math.round(pos.coords.accuracy) : null
          );
          setGpsStatus('ready');
          void loadForecast(pos.coords.latitude, pos.coords.longitude);
        },
        (err: GeolocationPositionError) => {
          if (cancelled) return;
          setGpsStatus(err?.code === 1 ? 'denied' : 'unavailable');
          // Não carrega previsão de uma cidade fictícia sem localização real.
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    }

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const ghostCandidates = runs.filter((r) => r.distanceKm >= 0.5 && r.durationSeconds >= 60).slice(0, 12);

  const handleStart = useCallback(() => {
    // GPS negado/sem suporte: bloqueia largada para não gerar sessão sem sensor real.
    if (gpsStatus === 'denied' || gpsStatus === 'unsupported') return;
    const selectedGhostRun = ghostRunId ? ghostCandidates.find((r) => r.id === ghostRunId) : undefined;
    const ghostPacer = selectedGhostRun ? createGhostPacerFromRun(selectedGhostRun) : null;

    if (workoutKind === 'free') {
      onStartRun(0, 0, 'gps', {
        isFreeRun: true,
        workoutType: 'free',
        workoutTitle: 'Corrida livre',
        ghostPacer,
      });
    } else if (workoutKind === 'interval') {
      const steps = buildWorkoutSteps(intervalConfig);
      const totalMinutes = Math.max(1, Math.round(getTotalWorkoutDurationSeconds(steps) / 60));
      onStartRun(distanceKm, totalMinutes, 'gps', {
        isFreeRun: true,
        workoutType: 'interval',
        workoutTitle: intervalConfig.name,
        intervalSteps: steps,
        intervalConfig,
        ghostPacer,
      });
    } else {
      onStartRun(distanceKm, durationMinutes, 'gps', {
        isFreeRun: false,
        workoutType: 'easy',
        ghostPacer,
      });
    }
    onClose();
  }, [distanceKm, durationMinutes, gpsStatus, workoutKind, intervalConfig, ghostRunId, ghostCandidates, onClose, onStartRun]);

  if (!isOpen) return null;

  const expectedPaceMinKm = durationMinutes > 0 && distanceKm > 0 ? durationMinutes / distanceKm : 0;
  // Abaixo de 2:30/km nem recordistas mundiais sustentam — provável meta irreal.
  const paceTooFast = expectedPaceMinKm > 0 && expectedPaceMinKm < 2.5;
  const paceVerySlow = expectedPaceMinKm > 12;
  const unit = distanceUnitLabel(units);
  const gpsBlocked = gpsStatus === 'denied' || gpsStatus === 'unsupported';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      role="presentation"
    >
      <button
        type="button"
        aria-label="Fechar"
        tabIndex={-1}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />

      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-run-title"
        tabIndex={-1}
        className="relative w-full max-w-md bg-[#0d0d14] border-t sm:border border-white/10 rounded-t-[32px] sm:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl space-y-5 overflow-y-auto max-h-[92vh] animate-modal-enter"
      >
        <div
          className="absolute top-2 left-1/2 -translate-x-1/2 w-24 h-1 bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] rounded-full sm:hidden"
          aria-hidden="true"
        />

        <div className="flex items-center justify-between pt-2">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-xl bg-gradient-to-tr from-[#ff6d2e]/20 to-[#ffb800]/20 text-[#ff6d2e]">
              <Target className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id="setup-run-title" className="text-lg font-extrabold text-white">
                Configurar Meta
              </h2>
              <p className="text-xs text-slate-400">Defina a distância e o tempo alvo</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div
          className={`flex gap-2 p-3 rounded-xl border text-[11px] leading-relaxed ${
            gpsStatus === 'ready'
              ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-200'
              : gpsBlocked
                ? 'bg-red-500/10 border-red-500/20 text-red-200'
                : 'bg-sky-500/10 border-sky-500/20 text-sky-200'
          }`}
          role="status"
        >
          <Shield className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {gpsStatus === 'checking' && 'Verificando sinal GPS real no seu aparelho…'}
            {gpsStatus === 'ready' &&
              `GPS real pronto${gpsAccuracy != null ? ` (±${gpsAccuracy} m)` : ''}. Distância e ritmo vêm exclusivamente do sensor — nada é simulado.`}
            {gpsStatus === 'denied' &&
              'Localização bloqueada. Libere a permissão nas configurações do navegador para iniciar a corrida.'}
            {gpsStatus === 'unavailable' &&
              'GPS indisponível agora (sem sinal). Vá para área aberta — a previsão do tempo e o marcador só aparecem com localização real.'}
            {gpsStatus === 'unsupported' &&
              'Este aparelho ou navegador não oferece geolocalização para registrar corridas.'}
          </span>
        </div>

        <p className="flex items-center gap-1.5 text-[11px] text-slate-500 leading-relaxed px-1">
          <Navigation className="w-3.5 h-3.5 text-[#ff6d2e] shrink-0" aria-hidden="true" />
          O GPS é processado só no seu aparelho. Mantenha a tela ligada durante o treino.
        </p>

        {forecast && forecast.length > 0 && (
          <section className="space-y-2" aria-label="Previsão do tempo">
            <h3 className="flex items-center gap-2 text-xs font-semibold text-slate-400 uppercase tracking-wider">
              <CloudSun className="w-3.5 h-3.5 text-[#ffb800]" aria-hidden="true" />
              Condições para correr
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {forecast.map((day, i) => (
                <div
                  key={day.date}
                  className="p-2.5 rounded-xl glass-panel border border-white/5 text-center space-y-1"
                >
                  <p className="text-[10px] font-bold text-slate-400">{DAY_LABELS[i] ?? day.date}</p>
                  <p className="text-lg leading-none" aria-hidden="true">
                    {day.emoji}
                  </p>
                  <p className="text-[11px] font-bold text-white">
                    {day.tempMin}°–{day.tempMax}°
                  </p>
                  <p className="text-[9px] text-slate-500 truncate">
                    {day.precipitation > 0 ? `${day.precipitation} mm` : 'seco'}
                  </p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Tipo de treino: Meta, Livre ou Intervalado */}
        <div
          className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-900/80 border border-white/5"
          role="radiogroup"
          aria-label="Tipo de treino"
        >
          {(
            [
              { key: 'goal', label: 'Meta', icon: Target },
              { key: 'free', label: 'Livre', icon: InfinityIcon },
              { key: 'interval', label: 'Intervalado', icon: Timer },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={workoutKind === key}
              onClick={() => setWorkoutKind(key)}
              className={`py-2 px-2 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                workoutKind === key
                  ? 'bg-[#ff6d2e]/20 text-[#ffb800] border border-[#ff6d2e]/40'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {workoutKind === 'goal' && (
          <>
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2">
                Distâncias populares
              </legend>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                {QUICK_DISTANCES.map((dist) => (
                  <button
                    key={dist}
                    type="button"
                    onClick={() => setDistanceKm(dist)}
                    aria-pressed={distanceKm === dist}
                    className={`px-3.5 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
                      distanceKm === dist
                        ? 'bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] text-slate-950 shadow-glow'
                        : 'bg-white/5 text-slate-300 border border-white/5 hover:bg-white/10'
                    }`}
                  >
                    {dist} km
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="p-4 rounded-2xl glass-panel border border-white/5 space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="setup-distance"
                  className="flex items-center gap-2 text-slate-300 text-sm font-semibold"
                >
                  <Zap className="w-4 h-4 text-[#ff6d2e]" aria-hidden="true" />
                  Distância alvo
                </label>
                <span className="flex items-baseline gap-1">
                  <output className="text-2xl font-extrabold text-white font-mono">
                    {distanceKm.toFixed(1)}
                  </output>
                  <span className="text-xs font-bold text-[#ff6d2e]">km</span>
                </span>
              </div>

              <input
                id="setup-distance"
                type="range"
                min="0.5"
                max="42.2"
                step="0.1"
                value={distanceKm}
                onChange={(e) => setDistanceKm(parseFloat(e.target.value))}
                className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-[#ff6d2e]"
              />
            </div>

            <div className="p-4 rounded-2xl glass-panel border border-white/5 space-y-3">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="setup-duration"
                  className="flex items-center gap-2 text-slate-300 text-sm font-semibold"
                >
                  <Clock className="w-4 h-4 text-[#ffb800]" aria-hidden="true" />
                  Tempo alvo
                </label>
                <span className="flex items-baseline gap-1">
                  <output className="text-2xl font-extrabold text-white font-mono">
                    {durationMinutes}
                  </output>
                  <span className="text-xs font-bold text-[#ffb800]">minutos</span>
                </span>
              </div>

              <input
                id="setup-duration"
                type="range"
                min="3"
                max="300"
                step="1"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(parseInt(e.target.value, 10))}
                className="w-full h-2 rounded-lg appearance-none cursor-pointer accent-[#ffb800]"
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[#ff6d2e]/10 border border-[#ff6d2e]/20 flex items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-2 text-[#ff6d2e] font-semibold">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                Ritmo alvo necessário
              </span>
              <span className="text-sm font-extrabold text-white font-mono whitespace-nowrap">
                {formatPace(expectedPaceMinKm, units)} /{unit}
              </span>
            </div>

            {(paceTooFast || paceVerySlow) && (
              <p className="flex gap-2 items-start text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 leading-relaxed">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-px" aria-hidden="true" />
                <span>
                  {paceTooFast
                    ? 'Esse ritmo é mais rápido que o recorde mundial. Aumente o tempo alvo para uma meta alcançável.'
                    : 'Ritmo muito lento para corrida — pode ser adequado para caminhada.'}
                </span>
              </p>
            )}
          </>
        )}

        {workoutKind === 'free' && (
          <div className="p-4 rounded-2xl glass-panel border border-white/10 space-y-2 text-center">
            <InfinityIcon className="w-7 h-7 text-[#ffb800] mx-auto" aria-hidden="true" />
            <p className="text-sm font-extrabold text-white">Corrida sem meta fixa</p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Corra pelo tempo ou distância que quiser. O app registra rota, splits e zonas de FC
              até você tocar em Finalizar.
            </p>
          </div>
        )}

        {workoutKind === 'interval' && (
          <div className="space-y-3">
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
              {INTERVAL_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setIntervalConfig(preset)}
                  className={`px-3 py-2 rounded-xl text-[11px] font-bold whitespace-nowrap border transition-all ${
                    intervalConfig.id === preset.id
                      ? 'bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] text-slate-950 border-transparent'
                      : 'bg-white/5 text-slate-300 border-white/10 hover:border-white/20'
                  }`}
                >
                  {preset.name}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 p-3.5 rounded-2xl glass-panel border border-white/10">
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Forte (seg)</span>
                <input
                  type="number"
                  min={15}
                  max={1200}
                  step={15}
                  value={intervalConfig.workSeconds}
                  onChange={(e) =>
                    setIntervalConfig({
                      ...intervalConfig,
                      id: 'custom',
                      name: `Intervalado ${intervalConfig.rounds}×`,
                      workSeconds: Math.max(15, Number(e.target.value) || 60),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm font-mono font-bold text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Recup. (seg)</span>
                <input
                  type="number"
                  min={0}
                  max={600}
                  step={15}
                  value={intervalConfig.recoverySeconds}
                  onChange={(e) =>
                    setIntervalConfig({
                      ...intervalConfig,
                      id: 'custom',
                      name: `Intervalado ${intervalConfig.rounds}×`,
                      recoverySeconds: Math.max(0, Number(e.target.value) || 60),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm font-mono font-bold text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Séries</span>
                <input
                  type="number"
                  min={1}
                  max={25}
                  value={intervalConfig.rounds}
                  onChange={(e) => {
                    const rounds = Math.max(1, Math.min(25, Number(e.target.value) || 1));
                    setIntervalConfig({
                      ...intervalConfig,
                      id: 'custom',
                      name: `Intervalado ${rounds}×`,
                      rounds,
                    });
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm font-mono font-bold text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-slate-400">Aquec. (seg)</span>
                <input
                  type="number"
                  min={0}
                  max={900}
                  step={60}
                  value={intervalConfig.warmupSeconds}
                  onChange={(e) =>
                    setIntervalConfig({
                      ...intervalConfig,
                      id: 'custom',
                      name: `Intervalado ${intervalConfig.rounds}×`,
                      warmupSeconds: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-sm font-mono font-bold text-white"
                />
              </label>
              <p className="col-span-2 text-[11px] text-[#ffb800] font-semibold">
                Duração estimada:{' '}
                {Math.round(getTotalWorkoutDurationSeconds(buildWorkoutSteps(intervalConfig)) / 60)}{' '}
                min · avisos por voz em cada transição
              </p>
            </div>
          </div>
        )}

        {/* Ghost Pacer opcional */}
        {ghostCandidates.length > 0 && (
          <div className="p-3.5 rounded-2xl glass-panel border border-white/5 space-y-2">
            <label
              htmlFor="setup-ghost"
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400"
            >
              <Ghost className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
              Corredor fantasma (opcional)
            </label>
            <select
              id="setup-ghost"
              value={ghostRunId}
              onChange={(e) => setGhostRunId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-slate-900 border border-white/10 text-xs font-semibold text-white focus:outline-none focus:border-[#ff6d2e]/50"
            >
              <option value="">Sem corredor fantasma</option>
              {ghostCandidates.map((run) => (
                <option key={run.id} value={run.id}>
                  {formatDistance(run.distanceKm, 2, units)} {unit} ·{' '}
                  {formatPace(run.paceMinKm, units)}/{unit} · {formatDate(run.date)}
                </option>
              ))}
            </select>
          </div>
        )}

        <p className="text-[10px] text-slate-500 px-1">
          {workoutKind === 'goal'
            ? 'A sessão encerra ao atingir a distância. O tempo define o ritmo-alvo usado pelo coach de voz.'
            : workoutKind === 'free'
              ? 'Toque em Finalizar quando quiser encerrar e salvar no histórico.'
              : 'O coach avisa por voz e vibração a cada troca de fase do treino.'}
        </p>

        <button
          type="button"
          onClick={handleStart}
          disabled={gpsBlocked}
          className="w-full py-4 rounded-2xl bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] text-slate-950 font-black text-base tracking-wider shadow-glow hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-2 touch-manipulation disabled:opacity-40 disabled:cursor-not-allowed"
          title={gpsBlocked ? 'Libere a localização para largar com GPS real' : undefined}
        >
          <Play className="w-5 h-5 fill-slate-950" aria-hidden="true" />
          {gpsStatus === 'checking' ? 'VERIFICANDO GPS…' : 'INICIAR CORRIDA'}
        </button>
      </div>
    </div>
  );
}

export const SetupRunModal = memo(SetupRunModalFn);
