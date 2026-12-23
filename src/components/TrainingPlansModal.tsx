import { useState } from 'react';
import { X, CalendarCheck2, CheckCircle2, Circle, Play, ChevronRight } from 'lucide-react';
import { useModalA11y } from '../hooks/useModalA11y';
import {
  TRAINING_PLANS,
  getPlanProgress,
  savePlanProgress,
  togglePlanWorkoutCompleted,
} from '../services/trainingPlans';
import { WORKOUT_TYPE_COLORS, WORKOUT_TYPE_LABELS } from '../services/workoutService';
import type { PlanWorkout, TrainingPlanProgress, TrainingPlanTemplate } from '../types/domain';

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
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    () => getPlanProgress().activePlanId ?? TRAINING_PLANS[0].id
  );

  if (!isOpen) return null;

  const activePlan: TrainingPlanTemplate =
    TRAINING_PLANS.find((p) => p.id === selectedPlanId) ?? TRAINING_PLANS[0];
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
    const next = savePlanProgress({
      ...progress,
      activePlanId: planId,
      startedAt: progress.startedAt ?? new Date().toISOString(),
    });
    setProgress(next);
  };

  const handleToggleWorkout = (workoutId: string) => {
    const next = togglePlanWorkoutCompleted(progress, workoutId, activePlan.id);
    setProgress(next);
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
              <p className="text-xs text-slate-400">Evolução guiada para 5 km e 10 km</p>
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

        {/* Seletor de planos */}
        <div className="grid grid-cols-2 gap-2">
          {TRAINING_PLANS.map((plan) => {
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
    </div>
  );
}
