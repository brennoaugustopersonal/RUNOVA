import { estimateVo2Max } from '../utils/calculations';
import type {
  PlanGeneratorInput,
  PlanWorkout,
  TrainingPlanProgress,
  TrainingPlanTemplate,
  WeatherSnapshot,
} from '../types/domain';

const PLAN_PROGRESS_KEY = 'runova_plan_progress_v1';

export const TRAINING_PLANS: TrainingPlanTemplate[] = [
  {
    id: '5k-beginner',
    name: 'Primeiros 5 km',
    level: 'Iniciante',
    goalLabel: '5 km contínuos',
    weeks: 4,
    summary: 'Evolução progressiva alternando caminhada e corrida até completar 5 km com conforto.',
    workouts: [
      {
        id: '5kb-w1d1',
        week: 1,
        day: 1,
        title: 'Adaptação leve',
        description: 'Trote leve e caminhada para acordar o corpo.',
        type: 'interval',
        targetDistanceKm: 2.5,
        targetDurationMinutes: 20,
        intervalConfig: {
          name: 'Adaptação 6×',
          warmupSeconds: 180,
          workSeconds: 60,
          recoverySeconds: 90,
          rounds: 6,
          cooldownSeconds: 120,
        },
      },
      {
        id: '5kb-w1d2',
        week: 1,
        day: 3,
        title: 'Corrida solta 2 km',
        description: 'Ritmo confortável, conseguindo conversar.',
        type: 'easy',
        targetDistanceKm: 2,
        targetDurationMinutes: 16,
      },
      {
        id: '5kb-w1d3',
        week: 1,
        day: 5,
        title: 'Progressão curta',
        description: 'Blocos de 90s correndo com recuperação tranquila.',
        type: 'interval',
        targetDistanceKm: 3,
        targetDurationMinutes: 22,
        intervalConfig: {
          name: 'Blocos 90s 6×',
          warmupSeconds: 180,
          workSeconds: 90,
          recoverySeconds: 75,
          rounds: 6,
          cooldownSeconds: 180,
        },
      },
      {
        id: '5kb-w2d1',
        week: 2,
        day: 1,
        title: 'Rodagem 3 km',
        description: 'Mantenha cadência estável sem forçar o final.',
        type: 'easy',
        targetDistanceKm: 3,
        targetDurationMinutes: 23,
      },
      {
        id: '5kb-w2d2',
        week: 2,
        day: 3,
        title: 'Estímulos de 2 min',
        description: 'Aumente o tempo de corrida em cada bloco.',
        type: 'interval',
        targetDistanceKm: 3.5,
        targetDurationMinutes: 25,
        intervalConfig: {
          name: 'Blocos 2 min 5×',
          warmupSeconds: 240,
          workSeconds: 120,
          recoverySeconds: 75,
          rounds: 5,
          cooldownSeconds: 180,
        },
      },
      {
        id: '5kb-w2d3',
        week: 2,
        day: 5,
        title: 'Longão base 3,5 km',
        description: 'Foque em completar sem parar.',
        type: 'long',
        targetDistanceKm: 3.5,
        targetDurationMinutes: 28,
      },
      {
        id: '5kb-w3d1',
        week: 3,
        day: 1,
        title: 'Soltura 3 km',
        description: 'Ritmo leve para consolidar a base.',
        type: 'easy',
        targetDistanceKm: 3,
        targetDurationMinutes: 22,
      },
      {
        id: '5kb-w3d2',
        week: 3,
        day: 3,
        title: 'Tiros de 1 min',
        description: '8 estímulos moderados a fortes com pausa igual.',
        type: 'interval',
        targetDistanceKm: 4,
        targetDurationMinutes: 26,
        intervalConfig: {
          name: 'Tiros 1 min 8×',
          warmupSeconds: 300,
          workSeconds: 60,
          recoverySeconds: 60,
          rounds: 8,
          cooldownSeconds: 300,
        },
      },
      {
        id: '5kb-w3d3',
        week: 3,
        day: 5,
        title: 'Simulado 4,2 km',
        description: 'Ensaio próximo da meta final.',
        type: 'long',
        targetDistanceKm: 4.2,
        targetDurationMinutes: 32,
      },
      {
        id: '5kb-w4d1',
        week: 4,
        day: 1,
        title: 'Ritmo controlado',
        description: '3 km confortáveis mantendo boa postura.',
        type: 'tempo',
        targetDistanceKm: 3,
        targetDurationMinutes: 21,
      },
      {
        id: '5kb-w4d2',
        week: 4,
        day: 3,
        title: 'Ativação pré-meta',
        description: 'Rodagem leve para chegar descansado.',
        type: 'easy',
        targetDistanceKm: 2,
        targetDurationMinutes: 15,
      },
      {
        id: '5kb-w4d3',
        week: 4,
        day: 5,
        title: 'Desafio 5 km!',
        description: 'Sua conquista de 5 km contínuos.',
        type: 'race',
        targetDistanceKm: 5,
        targetDurationMinutes: 35,
      },
    ],
  },
  {
    id: '10k-progressive',
    name: 'Evolução para 10 km',
    level: 'Intermediário',
    goalLabel: '10 km consistentes',
    weeks: 4,
    summary: 'Para quem já corre 5 km e quer ganhar resistência, ritmo e confiança nos 10 km.',
    workouts: [
      {
        id: '10k-w1d1',
        week: 1,
        day: 1,
        title: 'Base aeróbica 5 km',
        description: 'Ritmo fácil do início ao fim.',
        type: 'easy',
        targetDistanceKm: 5,
        targetDurationMinutes: 32,
      },
      {
        id: '10k-w1d2',
        week: 1,
        day: 3,
        title: 'Tiros 3×3 min',
        description: 'Ritmo forte controlado com recuperação em trote.',
        type: 'interval',
        targetDistanceKm: 5.5,
        targetDurationMinutes: 30,
        intervalConfig: {
          name: 'Tiros 3×3 min',
          warmupSeconds: 300,
          workSeconds: 180,
          recoverySeconds: 90,
          rounds: 3,
          cooldownSeconds: 300,
        },
      },
      {
        id: '10k-w1d3',
        week: 1,
        day: 6,
        title: 'Longão 6,5 km',
        description: 'Ganhe resistência com pace estável.',
        type: 'long',
        targetDistanceKm: 6.5,
        targetDurationMinutes: 44,
      },
      {
        id: '10k-w2d1',
        week: 2,
        day: 1,
        title: 'Tempo run 5 km',
        description: 'Sustente um ritmo moderadamente forte.',
        type: 'tempo',
        targetDistanceKm: 5,
        targetDurationMinutes: 29,
      },
      {
        id: '10k-w2d2',
        week: 2,
        day: 3,
        title: 'Intervalado 6×90s',
        description: 'Passada ágil e recuperação ativa.',
        type: 'interval',
        targetDistanceKm: 6,
        targetDurationMinutes: 32,
        intervalConfig: {
          name: '6×90s Rápido',
          warmupSeconds: 300,
          workSeconds: 90,
          recoverySeconds: 75,
          rounds: 6,
          cooldownSeconds: 300,
        },
      },
      {
        id: '10k-w2d3',
        week: 2,
        day: 6,
        title: 'Longão 7,5 km',
        description: 'Foque em hidratação e ritmo regular.',
        type: 'long',
        targetDistanceKm: 7.5,
        targetDurationMinutes: 50,
      },
      {
        id: '10k-w3d1',
        week: 3,
        day: 1,
        title: 'Rodagem 6 km',
        description: 'Recuperação ativa mantendo constância.',
        type: 'easy',
        targetDistanceKm: 6,
        targetDurationMinutes: 39,
      },
      {
        id: '10k-w3d2',
        week: 3,
        day: 3,
        title: 'Blocos de ritmo 3×4 min',
        description: 'Trabalhe resistência de velocidade.',
        type: 'interval',
        targetDistanceKm: 6.5,
        targetDurationMinutes: 34,
        intervalConfig: {
          name: 'Ritmo 3×4 min',
          warmupSeconds: 300,
          workSeconds: 240,
          recoverySeconds: 90,
          rounds: 3,
          cooldownSeconds: 240,
        },
      },
      {
        id: '10k-w3d3',
        week: 3,
        day: 6,
        title: 'Longão 8,5 km',
        description: 'Último longão antes do polimento.',
        type: 'long',
        targetDistanceKm: 8.5,
        targetDurationMinutes: 58,
      },
      {
        id: '10k-w4d1',
        week: 4,
        day: 1,
        title: 'Ritmo 4 km',
        description: 'Ajuste de ritmo para a prova.',
        type: 'tempo',
        targetDistanceKm: 4,
        targetDurationMinutes: 24,
      },
      {
        id: '10k-w4d2',
        week: 4,
        day: 3,
        title: 'Soltura leve 3 km',
        description: 'Energia preservada para os 10 km.',
        type: 'easy',
        targetDistanceKm: 3,
        targetDurationMinutes: 20,
      },
      {
        id: '10k-w4d3',
        week: 4,
        day: 6,
        title: 'Desafio 10 km!',
        description: 'Conclua seus 10 km com controle e prazer.',
        type: 'race',
        targetDistanceKm: 10,
        targetDurationMinutes: 65,
      },
    ],
  },
];

export const DEFAULT_PLAN_PROGRESS: TrainingPlanProgress = {
  activePlanId: null,
  completedWorkoutIds: [],
  startedAt: null,
  planStartedAt: {},
};

export function getPlanProgress(): TrainingPlanProgress {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PLAN_PROGRESS };
    const raw = localStorage.getItem(PLAN_PROGRESS_KEY);
    if (!raw) return { ...DEFAULT_PLAN_PROGRESS };
    const parsed = JSON.parse(raw) as Partial<TrainingPlanProgress>;
    const planStartedAt =
      parsed.planStartedAt && typeof parsed.planStartedAt === 'object' && !Array.isArray(parsed.planStartedAt)
        ? Object.fromEntries(
            Object.entries(parsed.planStartedAt).filter(
              (entry): entry is [string, string] => typeof entry[1] === 'string'
            )
          )
        : {};
    return {
      activePlanId: typeof parsed.activePlanId === 'string' ? parsed.activePlanId : null,
      completedWorkoutIds: Array.isArray(parsed.completedWorkoutIds)
        ? parsed.completedWorkoutIds.filter((id): id is string => typeof id === 'string')
        : [],
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : null,
      planStartedAt,
    };
  } catch {
    return { ...DEFAULT_PLAN_PROGRESS };
  }
}

function progressWithActivatedPlan(
  current: TrainingPlanProgress,
  planId: string,
  nowIso = new Date().toISOString(),
  restart = false
): TrainingPlanProgress {
  const planStartedAt = { ...(current.planStartedAt || {}) };
  // Migra o formato antigo antes de trocar de plano; senão a data original se perde.
  if (current.activePlanId && current.startedAt && !planStartedAt[current.activePlanId]) {
    planStartedAt[current.activePlanId] = current.startedAt;
  }
  if (restart) delete planStartedAt[planId];
  const startedAt = planStartedAt[planId] ?? nowIso;
  planStartedAt[planId] = startedAt;
  return {
    ...current,
    activePlanId: planId,
    completedWorkoutIds: restart
      ? current.completedWorkoutIds.filter((id) => !id.startsWith(`${planId}-`))
      : current.completedWorkoutIds,
    startedAt,
    planStartedAt,
  };
}

export function activateTrainingPlan(
  current: TrainingPlanProgress,
  planId: string,
  nowIso = new Date().toISOString(),
  restart = false
): TrainingPlanProgress {
  return savePlanProgress(progressWithActivatedPlan(current, planId, nowIso, restart));
}

export function savePlanProgress(progress: TrainingPlanProgress): TrainingPlanProgress {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PLAN_PROGRESS_KEY, JSON.stringify(progress));
    }
  } catch {
    // fallback silencioso
  }
  return progress;
}

export function togglePlanWorkoutCompleted(
  current: TrainingPlanProgress,
  workoutId: string,
  planId: string
): TrainingPlanProgress {
  const exists = current.completedWorkoutIds.includes(workoutId);
  const completedWorkoutIds = exists
    ? current.completedWorkoutIds.filter((id) => id !== workoutId)
    : [...current.completedWorkoutIds, workoutId];
  return savePlanProgress({
    ...progressWithActivatedPlan(current, planId),
    completedWorkoutIds,
  });
}

export function markPlanWorkoutCompleted(
  workoutId: string
): TrainingPlanProgress {
  const current = getPlanProgress();
  if (current.completedWorkoutIds.includes(workoutId)) return current;
  return savePlanProgress({
    ...current,
    completedWorkoutIds: [...current.completedWorkoutIds, workoutId],
  });
}


// ─── Gerador local determinístico de planos ───

const GENERATED_PLANS_KEY = 'runova_generated_plans_v1';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

function stableId(input: unknown): string {
  const text = JSON.stringify(input);
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return `generated-${hash.toString(36)}`;
}

function sanitizeGeneratorInput(input: PlanGeneratorInput): PlanGeneratorInput {
  return {
    goal: ['5k', '10k', 'half', 'fitness'].includes(input.goal) ? input.goal : 'fitness',
    ability: ['beginner', 'intermediate', 'advanced'].includes(input.ability)
      ? input.ability
      : 'beginner',
    daysPerWeek: clamp(Math.round(Number(input.daysPerWeek) || 3), 2, 6),
    longRunDay: clamp(Math.round(Number(input.longRunDay) || 6), 0, 6),
    raceDate: typeof input.raceDate === 'string' && input.raceDate ? input.raceDate : null,
    terrain: ['flat', 'mixed', 'hilly'].includes(input.terrain) ? input.terrain : 'mixed',
    currentWeeklyKm: clamp(Number(input.currentWeeklyKm) || 0, 0, 160),
    longestRunKm: clamp(Number(input.longestRunKm) || 0, 0, 80),
    strengthSessionsPerWeek: clamp(Math.round(Number(input.strengthSessionsPerWeek) || 0), 0, 4),
    injuryRisk: ['low', 'medium', 'high'].includes(input.injuryRisk) ? input.injuryRisk : 'medium',
    trainingFocus: ['finish', 'speed', 'endurance'].includes(input.trainingFocus)
      ? input.trainingFocus
      : 'finish',
  };
}

function weeksUntilRace(raceDate: string | null | undefined, fallback: number): number {
  if (!raceDate) return fallback;
  const ms = Date.parse(`${raceDate}T12:00:00`);
  if (!Number.isFinite(ms)) return fallback;
  return clamp(Math.ceil((ms - Date.now()) / (7 * 24 * 3600 * 1000)), 4, 16);
}

function selectedWeekdays(daysPerWeek: number, longRunDay: number): number[] {
  const canonical = [1, 3, 5, 2, 4, 0];
  const days = canonical.slice(0, Math.max(0, daysPerWeek - 1));
  if (!days.includes(longRunDay)) days.push(longRunDay);
  return Array.from(new Set(days))
    .sort((a, b) => (a === 0 ? 7 : a) - (b === 0 ? 7 : b))
    .slice(0, daysPerWeek);
}

function workoutDuration(distanceKm: number, ability: PlanGeneratorInput['ability']): number {
  const easyPace = ability === 'advanced' ? 5.3 : ability === 'intermediate' ? 6.1 : 7.1;
  return Math.max(15, Math.round(distanceKm * easyPace));
}

function intervalWorkout(
  id: string,
  week: number,
  day: number,
  distanceKm: number,
  ability: PlanGeneratorInput['ability'],
  focus: PlanGeneratorInput['trainingFocus']
): PlanWorkout {
  const advanced = ability === 'advanced';
  const rounds = clamp(Math.round(distanceKm / (advanced ? 1.1 : 0.9)), 4, 8);
  const workSeconds = focus === 'speed' ? (advanced ? 180 : 120) : advanced ? 240 : 90;
  return {
    id,
    week,
    day,
    title: focus === 'speed' ? `Tiros ${rounds}×` : `Blocos aeróbicos ${rounds}×`,
    description:
      focus === 'speed'
        ? 'Estímulos controlados para melhorar ritmo, com recuperação completa em trote.'
        : 'Blocos moderados para construir resistência sem transformar o treino em prova.',
    type: 'interval',
    targetDistanceKm: roundHalf(distanceKm),
    targetDurationMinutes: workoutDuration(distanceKm, ability) + 8,
    intervalConfig: {
      name: `${rounds}× ${Math.round(workSeconds / 60)} min`,
      warmupSeconds: 300,
      workSeconds,
      recoverySeconds: Math.max(60, Math.round(workSeconds * 0.55)),
      rounds,
      cooldownSeconds: 300,
    },
  };
}

function workoutTitle(type: PlanWorkout['type'], distanceKm: number, week: number, totalWeeks: number): string {
  if (type === 'long') return week === totalWeeks ? 'Simulado final' : `Longão ${roundHalf(distanceKm)} km`;
  if (type === 'tempo') return `Ritmo controlado ${roundHalf(distanceKm)} km`;
  if (type === 'race') return 'Prova ou desafio da meta';
  return `Rodagem leve ${roundHalf(distanceKm)} km`;
}

function workoutDescription(
  type: PlanWorkout['type'],
  input: PlanGeneratorInput,
  cutback: boolean,
  taper: boolean
): string {
  const terrain =
    input.terrain === 'hilly'
      ? ' Em terreno com subidas, controle o esforço em vez do pace.'
      : input.terrain === 'mixed'
        ? ' Alterne terreno plano e leves ondulações se possível.'
        : '';
  const caution =
    input.injuryRisk === 'high'
      ? ' Priorize continuidade e interrompa se houver dor aguda.'
      : input.injuryRisk === 'medium'
        ? ' Mantenha os treinos leves realmente leves.'
        : '';
  if (type === 'race') return 'Execute a meta com início conservador e final progressivo.';
  if (type === 'long') return `Treino mais longo da semana em ritmo confortável.${terrain}${caution}`;
  if (type === 'tempo') return `Ritmo moderadamente forte, mas controlado.${terrain}${caution}`;
  if (cutback) return 'Semana de descarga: volume reduzido para absorver o treino.';
  if (taper) return 'Polimento final: mantenha solto sem buscar volume.';
  return `Ritmo confortável, conseguindo conversar.${terrain}${caution}`;
}

/**
 * Gera um plano local e determinístico. Não replica o algoritmo server-side do
 * Runna; usa periodização simples, progressão limitada, descarga e taper.
 */
export function generateTrainingPlan(rawInput: PlanGeneratorInput): TrainingPlanTemplate {
  const input = sanitizeGeneratorInput(rawInput);
  const fallbackWeeks = input.goal === 'half' ? 10 : input.goal === 'fitness' ? 6 : 8;
  const weeks = input.goal === 'fitness' ? fallbackWeeks : weeksUntilRace(input.raceDate, fallbackWeeks);
  const goalKm = input.goal === '5k' ? 5 : input.goal === '10k' ? 10 : input.goal === 'half' ? 21.1 : 5;
  const baseByAbility = input.ability === 'advanced' ? 22 : input.ability === 'intermediate' ? 14 : 8;
  const baseWeeklyKm = Math.max(
    baseByAbility,
    input.currentWeeklyKm > 0 ? input.currentWeeklyKm : 0,
    input.goal === 'half' ? 18 : input.goal === '10k' ? 10 : 5
  );
  const progression = input.injuryRisk === 'high' ? 0.04 : input.injuryRisk === 'medium' ? 0.055 : 0.07;
  const weekdays = selectedWeekdays(input.daysPerWeek, input.longRunDay);
  const level =
    input.ability === 'advanced' ? 'Avançado' : input.ability === 'intermediate' ? 'Intermediário' : 'Iniciante';
  const id = stableId({ ...input, weeks });
  const workouts: PlanWorkout[] = [];

  for (let week = 1; week <= weeks; week++) {
    const cutback = week > 1 && week % 4 === 0 && week < weeks - 1;
    const taper = week === weeks && input.goal !== 'fitness';
    let weeklyKm = baseWeeklyKm * (1 + progression) ** (week - 1);
    if (cutback) weeklyKm *= 0.82;
    if (taper) weeklyKm *= input.goal === 'half' ? 0.58 : 0.68;
    weeklyKm = clamp(weeklyKm, input.goal === 'half' ? 12 : 4, input.ability === 'advanced' ? 70 : 45);

    const longRatio = input.goal === 'half' ? 0.4 : 0.34;
    const longestReference = Math.max(
      input.longestRunKm || 0,
      baseWeeklyKm * 0.28,
      input.goal === 'fitness' ? 0 : goalKm * 0.32
    );
    const longProgression = longestReference * (1 + progression) ** (week - 1);
    const longKm = taper
      ? Math.max(goalKm * 0.45, weeklyKm * 0.28)
      : Math.min(longProgression, weeklyKm * longRatio, input.goal === 'half' ? goalKm * 0.86 : goalKm * 1.12);
    const qualityKm = input.daysPerWeek >= 3 ? weeklyKm * 0.2 : 0;
    const remainingKm = Math.max(1.5, weeklyKm - longKm - qualityKm);
    const easySlots = Math.max(1, weekdays.length - (qualityKm > 0 ? 2 : 1));
    const easyKm = remainingKm / easySlots;

    weekdays.forEach((day, dayIndex) => {
      const isLong = day === input.longRunDay || (dayIndex === weekdays.length - 1 && !weekdays.includes(input.longRunDay));
      const qualitySlot = !isLong && qualityKm > 0 && dayIndex === Math.min(1, weekdays.length - 2);
      const type: PlanWorkout['type'] =
        week === weeks && isLong && input.goal !== 'fitness'
          ? 'race'
          : isLong
            ? 'long'
            : qualitySlot
              ? input.trainingFocus === 'endurance'
                ? 'tempo'
                : 'interval'
              : 'easy';
      const distanceKm = type === 'race' ? goalKm : isLong ? longKm : qualitySlot ? qualityKm : easyKm;
      const wid = `${id}-w${week}d${day}-${dayIndex}`;
      if (type === 'interval') {
        workouts.push(intervalWorkout(wid, week, day, distanceKm, input.ability, input.trainingFocus));
        return;
      }
      workouts.push({
        id: wid,
        week,
        day,
        title: workoutTitle(type, distanceKm, week, weeks),
        description: workoutDescription(type, input, cutback, taper),
        type,
        targetDistanceKm: roundHalf(distanceKm),
        targetDurationMinutes: workoutDuration(distanceKm, input.ability),
      });
    });
  }

  return {
    id,
    name:
      input.goal === 'half'
        ? 'Plano personalizado — Meia'
        : input.goal === '10k'
          ? 'Plano personalizado — 10 km'
          : input.goal === '5k'
            ? 'Plano personalizado — 5 km'
            : 'Plano personalizado — Base',
    level: level === 'Avançado' ? 'Avançado' : 'Personalizado',
    goalLabel: input.goal === 'fitness' ? 'Consistência semanal' : `${goalKm.toString().replace('.', ',')} km`,
    weeks,
    summary: `${input.daysPerWeek} dias/semana, progressão local com descarga${input.raceDate ? ' e taper para a data alvo' : ''}${input.strengthSessionsPerWeek ? `; inclua ${input.strengthSessionsPerWeek}× força/semana fora das corridas` : ''}.`,
    workouts,
    source: 'generated',
    generatedAt: new Date().toISOString(),
  };
}

export function getGeneratedPlans(): TrainingPlanTemplate[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(GENERATED_PLANS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((plan): plan is TrainingPlanTemplate =>
          Boolean(plan && typeof plan.id === 'string' && Array.isArray(plan.workouts))
        )
      : [];
  } catch {
    return [];
  }
}

export function saveGeneratedPlan(plan: TrainingPlanTemplate): TrainingPlanTemplate[] {
  const next = [plan, ...getGeneratedPlans().filter((item) => item.id !== plan.id)].slice(0, 5);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(GENERATED_PLANS_KEY, JSON.stringify(next));
    }
  } catch {
    // fallback silencioso
  }
  return next;
}

export function getAllTrainingPlans(): TrainingPlanTemplate[] {
  return [...getGeneratedPlans(), ...TRAINING_PLANS];
}

function planStartAnchor(
  plan: TrainingPlanTemplate,
  progress: TrainingPlanProgress,
  fallbackIso: string
): string {
  return (
    progress.planStartedAt?.[plan.id] ??
    (progress.activePlanId === plan.id ? progress.startedAt : null) ??
    plan.generatedAt ??
    fallbackIso
  );
}

/**
 * Adaptação local por aderência: treinos futuros são reduzidos quando houve
 * sessões perdidas ou levemente progredidos quando a aderência está alta.
 */
export function adaptPlanToProgress(
  plan: TrainingPlanTemplate,
  progress: TrainingPlanProgress,
  now = new Date()
): TrainingPlanTemplate {
  const anchor = planStartAnchor(plan, progress, now.toISOString());
  const anchorMs = Date.parse(anchor);
  if (!Number.isFinite(anchorMs)) return plan;
  const currentWeek = clamp(Math.floor((now.getTime() - anchorMs) / (7 * 24 * 3600 * 1000)) + 1, 1, plan.weeks);
  if (currentWeek >= plan.weeks) return plan;

  const pastWorkouts = plan.workouts.filter((workout) => workout.week < currentWeek);
  if (pastWorkouts.length === 0) return plan;
  const completed = pastWorkouts.filter((workout) => progress.completedWorkoutIds.includes(workout.id)).length;
  const adherence = completed / pastWorkouts.length;

  let factor = 1;
  let summary = 'Aderência dentro do esperado; plano mantido.';
  if (adherence < 0.45) {
    factor = 0.78;
    summary = 'Muitas sessões perdidas: volume futuro reduzido em 22% para retomar com segurança.';
  } else if (adherence < 0.7) {
    factor = 0.9;
    summary = 'Aderência parcial: volume futuro reduzido em 10% para consolidar a rotina.';
  } else if (adherence >= 0.9 && completed >= 4) {
    factor = 1.05;
    summary = 'Aderência excelente: volume futuro progredido em 5%, com limite conservador.';
  }
  if (factor === 1) return { ...plan, adaptationSummary: summary };

  return {
    ...plan,
    adaptationSummary: summary,
    workouts: plan.workouts.map((workout) => {
      if (workout.week < currentWeek || progress.completedWorkoutIds.includes(workout.id)) return workout;
      const distance = roundHalf(workout.targetDistanceKm * factor);
      const rounds = workout.intervalConfig
        ? Math.max(3, Math.round(workout.intervalConfig.rounds * Math.sqrt(factor)))
        : 0;
      return {
        ...workout,
        targetDistanceKm: distance,
        targetDurationMinutes: Math.max(10, Math.round(workout.targetDurationMinutes * factor)),
        intervalConfig: workout.intervalConfig
          ? { ...workout.intervalConfig, rounds }
          : workout.intervalConfig,
        description: `${workout.description} Ajuste local: ${factor < 1 ? 'carga reduzida' : 'progressão leve'} pela aderência recente.`,
      };
    }),
  };
}


/** Realinha o calendário local: treinos futuros/não concluídos avançam N semanas. */
export function realignPlanCalendar(
  plan: TrainingPlanTemplate,
  progress: TrainingPlanProgress,
  shiftWeeks = 1,
  now = new Date()
): TrainingPlanTemplate {
  const shift = clamp(Math.round(shiftWeeks), 1, 4);
  const anchor = planStartAnchor(plan, progress, now.toISOString());
  const anchorMs = Date.parse(anchor);
  const currentWeek = Number.isFinite(anchorMs)
    ? clamp(Math.floor((now.getTime() - anchorMs) / (7 * 24 * 3600 * 1000)) + 1, 1, plan.weeks)
    : 1;
  let maxWeek = plan.weeks;
  const workouts = plan.workouts.map((workout) => {
    const alreadyDone = progress.completedWorkoutIds.includes(workout.id);
    if (alreadyDone || workout.week < currentWeek) return workout;
    const week = workout.week + shift;
    maxWeek = Math.max(maxWeek, week);
    return { ...workout, week };
  });
  return {
    ...plan,
    weeks: maxWeek,
    workouts,
    adaptationSummary: `Calendário realinhado em +${shift} semana(s); sessões perdidas ficaram para trás sem serem repostas no mesmo dia.`,
  };
}

export function saveAdaptedGeneratedPlan(plan: TrainingPlanTemplate): TrainingPlanTemplate[] {
  return saveGeneratedPlan({ ...plan, source: 'generated' });
}

/** Adaptação por clima sem backend: ajusta prescrição e orientação do treino. */
export function adaptWorkoutForWeather(
  workout: PlanWorkout,
  weather: WeatherSnapshot | null
): { workout: PlanWorkout; advice: string | null } {
  if (!weather) return { workout, advice: null };
  let distanceFactor = 1;
  let durationFactor = 1;
  let advice: string | null = null;

  if (weather.temperature >= 28 || weather.feelsLike >= 31) {
    distanceFactor = 0.9;
    durationFactor = 1.08;
    advice = 'Calor forte: volume reduzido 10%, hidrate-se e controle o esforço.';
  } else if (weather.temperature <= 8) {
    durationFactor = 1.04;
    advice = 'Frio: aqueça por mais tempo e aceite um início um pouco mais lento.';
  } else if (weather.windSpeed >= 25) {
    distanceFactor = 0.95;
    advice = 'Vento forte: reduza 5% e corra por esforço, não por pace.';
  } else if ([61, 63, 65, 80, 81, 82, 95, 96, 99].includes(weather.weatherCode)) {
    distanceFactor = 0.9;
    durationFactor = 1.06;
    advice = 'Chuva/tempestade: reduza 10% e priorize segurança e tração.';
  }

  if (!advice) return { workout, advice: null };
  return {
    workout: {
      ...workout,
      targetDistanceKm: roundHalf(workout.targetDistanceKm * distanceFactor),
      targetDurationMinutes: Math.round(workout.targetDurationMinutes * durationFactor),
      intervalConfig: workout.intervalConfig
        ? { ...workout.intervalConfig, rounds: Math.max(3, Math.round(workout.intervalConfig.rounds * distanceFactor)) }
        : workout.intervalConfig,
      description: `${workout.description} Adaptação climática local aplicada.`,
    },
    advice,
  };
}

/** Insights de ritmo calculados só com o histórico local. */
export function getLocalPaceInsights(runs: Array<{ distanceKm: number; movingSeconds?: number; durationSeconds: number; date: string }>): {
  recentPaceMinKm: number | null;
  trendSecPerKm: number | null;
  vo2Max: number | null;
  recommendation: string;
} {
  const valid = runs
    .filter((run) => run.distanceKm >= 1 && (run.movingSeconds ?? run.durationSeconds) > 120)
    .slice(0, 12)
    .map((run) => ({
      pace: (run.movingSeconds ?? run.durationSeconds) / 60 / run.distanceKm,
      time: Date.parse(run.date),
    }))
    .filter((run) => Number.isFinite(run.pace) && run.pace > 2 && run.pace < 15);
  const bestVo2 = runs.reduce((best, run) => {
    const effortSeconds = run.movingSeconds ?? run.durationSeconds;
    return Math.max(best, estimateVo2Max(run.distanceKm, effortSeconds));
  }, 0);
  if (valid.length < 3) {
    return {
      recentPaceMinKm: valid[0]?.pace ?? null,
      trendSecPerKm: null,
      vo2Max: bestVo2 > 0 ? bestVo2 : null,
      recommendation: 'Registre pelo menos 3 corridas para insights de ritmo confiáveis.',
    };
  }
  const recent = valid.slice(0, 3).reduce((sum, run) => sum + run.pace, 0) / Math.min(3, valid.length);
  const older = valid.slice(-3).reduce((sum, run) => sum + run.pace, 0) / Math.min(3, valid.length);
  const trendSec = (older - recent) * 60;
  const baseRecommendation =
    trendSec >= 8
      ? `Seu ritmo recente melhorou cerca de ${Math.round(trendSec)} s/km; mantenha progressão conservadora.`
      : trendSec <= -8
        ? `Seu ritmo recente piorou cerca de ${Math.round(Math.abs(trendSec))} s/km; priorize recuperação e volume leve.`
        : 'Seu ritmo está estável; mantenha consistência antes de aumentar intensidade.';
  const vo2Context =
    bestVo2 >= 45
      ? ' Seu VO₂máx estimado sustenta introduzir um estímulo semanal curto.'
      : bestVo2 > 0
        ? ' Seu VO₂máx estimado indica que a maior parte do volume deve seguir leve.'
        : '';
  return {
    recentPaceMinKm: recent,
    trendSecPerKm: trendSec,
    vo2Max: bestVo2 > 0 ? bestVo2 : null,
    recommendation: `${baseRecommendation}${vo2Context}`,
  };
}
