import { useState } from 'react';
import { X, CalendarCheck2, CheckCircle2, Circle, Play, ChevronRight, Wand2, RefreshCcw } from 'lucide-react';
import { useModalA11y } from '../hooks/useModalA11y';
import { ConfirmDialog } from './ConfirmDialog';
import {
  TRAINING_PLANS,
  activateTrainingPlan,
  adaptPlanToProgress,
  generateTrainingPlan,
  getAllTrainingPlans,
  getPlanProgress,
  realignPlanCalendar,
  saveAdaptedGeneratedPlan,
  saveGeneratedPlan,
  togglePlanWorkoutCompleted,
} from '../services/trainingPlans';
import { WORKOUT_TYPE_COLORS, WORKOUT_TYPE_LABELS } from '../services/workoutService';
import type {
  PlanGeneratorInput,
  PlanWorkout,
  TrainingPlanProgress,
  TrainingPlanTemplate,
} from '../types/domain';

interface TrainingPlansModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartPlanWorkout: (workout: PlanWorkout) => void;
}

export function TrainingPlansModal({
  isOpen,
  onClose,
  onStartPlanWorkout,
}: TrainingPlansModalProps) {
  const containerRef = useModalA11y(isOpen, onClose);
  const [progress, setProgress] = useState<TrainingPlanProgress>(() => getPlanProgress());
  const [plans, setPlans] = useState<TrainingPlanTemplate[]>(() => getAllTrainingPlans());
  const [showGenerator, setShowGenerator] = useState(false);
  const [generatorInput, setGeneratorInput] = useState<PlanGeneratorInput>({
    goal: '5k',
    ability: 'beginner',
    daysPerWeek: 3,
    longRunDay: 6,
    raceDate: null,
    terrain: 'mixed',
    currentWeeklyKm: 8,
    longestRunKm: 5,
    strengthSessionsPerWeek: 1,
    injuryRisk: 'medium',
    trainingFocus: 'finish',
  });
  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => {
    const activeId = getPlanProgress().activePlanId;
    return activeId && getAllTrainingPlans().some((plan) => plan.id === activeId)
      ? activeId
      : TRAINING_PLANS[0].id;
  });
  const [pendingGeneratedPlan, setPendingGeneratedPlan] = useState<TrainingPlanTemplate | null>(null);

  if (!isOpen) return null;

  const activePlan: TrainingPlanTemplate =
    plans.find((p) => p.id === selectedPlanId) ?? plans[0] ?? TRAINING_PLANS[0];
  const doneInPlan = activePlan.workouts.filter((w) =>
    progress.completedWorkoutIds.includes(w.id)
  ).length;
  const pct =
    activePlan.workouts.length > 0
      ? Math.round((doneInPlan / activePlan.workouts.length) * 100)
      : 0;

  const weeks = Array.from(new Set(activePlan.workouts.map((w) => w.week))).sort((a, b) => a - b);

  const handleActivatePlan = (planId: string) => {
    setSelectedPlanId(planId);
    const next = activateTrainingPlan(progress, planId);
    setProgress(next);
  };

  const handleToggleWorkout = (workoutId: string) => {
    const next = togglePlanWorkoutCompleted(progress, workoutId, activePlan.id);
    setProgress(next);
  };


  const commitGeneratedPlan = (plan: TrainingPlanTemplate) => {
    saveGeneratedPlan(plan);
    setPlans(getAllTrainingPlans());
    setSelectedPlanId(plan.id);
    setShowGenerator(false);
    const next = activateTrainingPlan(progress, plan.id, new Date().toISOString(), true);
    setProgress(next);
  };

  const handleGeneratePlan = () => {
    const plan = generateTrainingPlan(generatorInput);
    if (plans.some((existing) => existing.id === plan.id && existing.source === 'generated')) {
      setPendingGeneratedPlan(plan);
      return;
    }
    commitGeneratedPlan(plan);
  };

  const confirmGeneratedPlan = () => {
    if (!pendingGeneratedPlan) return;
    setPendingGeneratedPlan(null);
    commitGeneratedPlan(pendingGeneratedPlan);
  };

  const handleAdaptPlan = () => {
    if (activePlan.source !== 'generated') return;
    const adapted = adaptPlanToProgress(activePlan, progress);
    saveAdaptedGeneratedPlan(adapted);
    setPlans(getAllTrainingPlans());
  };


  const handleRealignPlan = () => {
    if (activePlan.source !== 'generated') return;
    const realigned = realignPlanCalendar(activePlan, progress, 1);
    saveAdaptedGeneratedPlan(realigned);
    setPlans(getAllTrainingPlans());
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/80 backdrop-blur-md animate-fadeIn"
      role="presentation"
    >
      <button
        type="button"
        aria-label="Fechar planos de treino"
        tabIndex={-1}
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />

      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="plans-modal-title"
        tabIndex={-1}
        className="relative w-full max-w-md bg-[#0d0d14] border-t sm:border border-white/10 rounded-t-[32px] sm:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl space-y-5 overflow-y-auto max-h-[92vh] animate-modal-enter"
      >
        <div className="flex items-center justify-between sticky -top-6 -mt-6 pt-6 pb-2 bg-[#0d0d14] z-10">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-gradient-to-tr from-[#ff6d2e]/20 to-[#ffb800]/20 text-[#ff6d2e]">
              <CalendarCheck2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="plans-modal-title" className="text-lg font-extrabold text-white">
                Planos de Treino
              </h2>
              <p className="text-xs text-slate-400">Templates ou plano personalizado local</p>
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

        {/* Gerador local */}
        <div className="p-3.5 rounded-2xl glass-panel border border-white/10 space-y-3">
          <button
            type="button"
            onClick={() => setShowGenerator((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <span className="flex items-center gap-2 text-sm font-extrabold text-white">
              <Wand2 className="w-4 h-4 text-[#ffb800]" aria-hidden="true" />
              Gerar plano personalizado
            </span>
            <span className="text-[10px] font-bold text-slate-400 uppercase">
              {showGenerator ? 'fechar' : 'abrir'}
            </span>
          </button>

          {showGenerator && (
            <div className="space-y-3 animate-fadeIn">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Meta
                  <select
                    value={generatorInput.goal}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, goal: e.target.value as PlanGeneratorInput['goal'] })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  >
                    <option value="5k">5 km</option>
                    <option value="10k">10 km</option>
                    <option value="half">Meia maratona</option>
                    <option value="fitness">Base/consistência</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Nível
                  <select
                    value={generatorInput.ability}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, ability: e.target.value as PlanGeneratorInput['ability'] })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  >
                    <option value="beginner">Iniciante</option>
                    <option value="intermediate">Intermediário</option>
                    <option value="advanced">Avançado</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Dias/semana
                  <input
                    type="number"
                    min={2}
                    max={6}
                    value={generatorInput.daysPerWeek}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, daysPerWeek: Number(e.target.value) })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  />
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Km atual/semana
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={generatorInput.currentWeeklyKm}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, currentWeeklyKm: Number(e.target.value) })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  />
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Maior corrida (km)
                  <input
                    type="number"
                    min={0}
                    max={60}
                    step={0.5}
                    value={generatorInput.longestRunKm ?? 0}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, longestRunKm: Number(e.target.value) })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  />
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Força/semana
                  <input
                    type="number"
                    min={0}
                    max={4}
                    value={generatorInput.strengthSessionsPerWeek ?? 0}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, strengthSessionsPerWeek: Number(e.target.value) })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  />
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Longão
                  <select
                    value={generatorInput.longRunDay}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, longRunDay: Number(e.target.value) })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  >
                    <option value={0}>Domingo</option>
                    <option value={1}>Segunda</option>
                    <option value={2}>Terça</option>
                    <option value={3}>Quarta</option>
                    <option value={4}>Quinta</option>
                    <option value={5}>Sexta</option>
                    <option value={6}>Sábado</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Data da prova
                  <input
                    type="date"
                    value={generatorInput.raceDate ?? ''}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, raceDate: e.target.value || null })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  />
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Terreno
                  <select
                    value={generatorInput.terrain}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, terrain: e.target.value as PlanGeneratorInput['terrain'] })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  >
                    <option value="flat">Plano</option>
                    <option value="mixed">Misto</option>
                    <option value="hilly">Montanhoso</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1">
                  Foco
                  <select
                    value={generatorInput.trainingFocus}
                    onChange={(e) => setGeneratorInput({ ...generatorInput, trainingFocus: e.target.value as PlanGeneratorInput['trainingFocus'] })}
                    className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                  >
                    <option value="finish">Completar</option>
                    <option value="speed">Velocidade</option>
                    <option value="endurance">Resistência</option>
                  </select>
                </label>
              </div>
              <label className="text-[10px] font-bold uppercase text-slate-400 space-y-1 block">
                Risco de lesão
                <select
                  value={generatorInput.injuryRisk}
                  onChange={(e) => setGeneratorInput({ ...generatorInput, injuryRisk: e.target.value as PlanGeneratorInput['injuryRisk'] })}
                  className="w-full p-2 rounded-xl bg-slate-900 border border-white/10 text-sm text-white"
                >
                  <option value="low">Baixo</option>
                  <option value="medium">Moderado</option>
                  <option value="high">Alto</option>
                </select>
              </label>
              <button
                type="button"
                onClick={handleGeneratePlan}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] text-slate-950 text-sm font-extrabold active:scale-[0.98] transition-transform"
              >
                Gerar plano offline
              </button>
            </div>
          )}
        </div>

        {/* Seletor de planos */}
        <div className="grid grid-cols-2 gap-2">
          {plans.map((plan) => {
            const selected = plan.id === activePlan.id;
            return (
              <button
                key={plan.id}
                type="button"
                onClick={() => handleActivatePlan(plan.id)}
                className={`p-3 rounded-2xl border text-left transition-all ${
                  selected
                    ? 'bg-gradient-to-br from-[#ff6d2e]/15 to-[#ffb800]/10 border-[#ff6d2e]/50'
                    : 'bg-white/[0.03] border-white/10 hover:border-white/20'
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#ffb800]">
                  {plan.level}
                </p>
                <p className="text-sm font-extrabold text-white mt-0.5">{plan.name}</p>
                <p className="text-[10px] text-slate-400 mt-0.5">
                  {plan.weeks} semanas · {plan.workouts.length} treinos
                </p>
              </button>
            );
          })}
        </div>

        {/* Progresso do plano selecionado */}
        <div className="p-4 rounded-2xl glass-panel border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-extrabold text-white">{activePlan.goalLabel}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">{activePlan.summary}</p>
            </div>
            <span className="text-lg font-black text-gradient font-mono shrink-0">{pct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800/90 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] transition-all duration-500"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-[10px] text-slate-400">
            {doneInPlan} de {activePlan.workouts.length} treinos concluídos
          </p>
          {activePlan.source === 'generated' && (
            <span className="flex gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={handleAdaptPlan}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[11px] font-bold text-slate-300 hover:border-[#ff6d2e]/40 transition-colors"
              >
                <RefreshCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Adaptar carga
              </button>
              <button
                type="button"
                onClick={handleRealignPlan}
                className="px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-[11px] font-bold text-slate-300 hover:border-sky-400/40 transition-colors"
              >
                Realinhar +1 sem
              </button>
            </span>
          )}
          {activePlan.adaptationSummary && (
            <p className="text-[10px] text-sky-300 leading-snug">{activePlan.adaptationSummary}</p>
          )}
        </div>

        {/* Semanas e sessões */}
        <div className="space-y-4">
          {weeks.map((week) => (
            <div key={week} className="space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-slate-400 px-1">
                Semana {week}
              </p>
              <div className="space-y-2">
                {activePlan.workouts
                  .filter((w) => w.week === week)
                  .map((workout) => {
                    const done = progress.completedWorkoutIds.includes(workout.id);
                    return (
                      <div
                        key={workout.id}
                        className={`p-3.5 rounded-2xl border flex items-start gap-3 transition-all ${
                          done
                            ? 'bg-emerald-500/[0.06] border-emerald-500/25'
                            : 'glass-panel border-white/10'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleWorkout(workout.id)}
                          className="mt-0.5 shrink-0 text-slate-400 hover:text-emerald-400 transition-colors"
                          aria-label={
                            done
                              ? `Desmarcar ${workout.title}`
                              : `Marcar ${workout.title} como concluído`
                          }
                        >
                          {done ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Circle className="w-5 h-5" aria-hidden="true" />
                          )}
                        </button>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p
                              className={`text-sm font-bold ${
                                done ? 'text-slate-300 line-through' : 'text-white'
                              }`}
                            >
                              {workout.title}
                            </p>
                            <span
                              className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-md border ${WORKOUT_TYPE_COLORS[workout.type]}`}
                            >
                              {WORKOUT_TYPE_LABELS[workout.type]}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                            {workout.description}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500 mt-1">
                            {workout.targetDistanceKm.toFixed(1).replace('.', ',')} km ·{' '}
                            {workout.targetDurationMinutes} min
                            {workout.intervalConfig ? ` · ${workout.intervalConfig.rounds}×` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            handleActivatePlan(activePlan.id);
                            onStartPlanWorkout(workout);
                            onClose();
                          }}
                          className="shrink-0 px-3 py-2 rounded-xl bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] text-slate-950 text-[11px] font-extrabold flex items-center gap-1 hover:opacity-95 active:scale-95 transition-all"
                          aria-label={`Iniciar ${workout.title}`}
                        >
                          <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                          <span>Ir</span>
                          <ChevronRight className="w-3 h-3 -ml-1" aria-hidden="true" />
                        </button>
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </div>
      </div>

      <ConfirmDialog
        isOpen={pendingGeneratedPlan != null}
        title="Substituir plano gerado?"
        message="Gerar com os mesmos dados substitui o plano atual, reinicia a data de início e apaga os treinos concluídos desse plano."
        confirmLabel="Substituir e reiniciar"
        onConfirm={confirmGeneratedPlan}
        onCancel={() => setPendingGeneratedPlan(null)}
      />
    </div>
  );
}
