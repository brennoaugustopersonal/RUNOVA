import type { TrainingPlanProgress, TrainingPlanTemplate } from '../types/domain';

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
};

export function getPlanProgress(): TrainingPlanProgress {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PLAN_PROGRESS };
    const raw = localStorage.getItem(PLAN_PROGRESS_KEY);
    if (!raw) return { ...DEFAULT_PLAN_PROGRESS };
    const parsed = JSON.parse(raw) as Partial<TrainingPlanProgress>;
    return {
      activePlanId: typeof parsed.activePlanId === 'string' ? parsed.activePlanId : null,
      completedWorkoutIds: Array.isArray(parsed.completedWorkoutIds)
        ? parsed.completedWorkoutIds.filter((id): id is string => typeof id === 'string')
        : [],
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : null,
    };
  } catch {
    return { ...DEFAULT_PLAN_PROGRESS };
  }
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
    activePlanId: current.activePlanId ?? planId,
    completedWorkoutIds,
    startedAt: current.startedAt ?? new Date().toISOString(),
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
