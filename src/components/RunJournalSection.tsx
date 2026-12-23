import { useEffect, useState } from 'react';
import { BookOpen, Footprints, Check } from 'lucide-react';
import {
  FEELING_OPTIONS,
  WORKOUT_TYPE_COLORS,
  WORKOUT_TYPE_LABELS,
} from '../services/workoutService';
import type { RunRecord, ShoeRecord, WorkoutType } from '../types/domain';

const WORKOUT_TYPES: WorkoutType[] = ['easy', 'tempo', 'interval', 'long', 'race', 'free'];

interface RunJournalSectionProps {
  run: RunRecord;
  shoes?: ShoeRecord[];
  onSave?: (patch: Partial<RunRecord>) => void;
}

export function RunJournalSection({ run, shoes = [], onSave }: RunJournalSectionProps) {
  const [workoutType, setWorkoutType] = useState<WorkoutType>(run.workoutType ?? 'easy');
  const [feeling, setFeeling] = useState<number | null>(run.feeling ?? null);
  const [shoeId, setShoeId] = useState<string>(run.shoeId ?? '');
  const [notes, setNotes] = useState<string>(run.notes ?? '');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setWorkoutType(run.workoutType ?? 'easy');
    setFeeling(run.feeling ?? null);
    setShoeId(run.shoeId ?? '');
    setNotes(run.notes ?? '');
  }, [run.id, run.workoutType, run.feeling, run.shoeId, run.notes]);

  if (!onSave) return null;

  const activeShoes = shoes.filter((s) => !s.retired || s.id === shoeId);

  const commit = (patch: Partial<RunRecord>) => {
    onSave(patch);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1500);
  };

  return (
    <section className="p-4 rounded-2xl glass-panel border border-white/10 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-300">
          <BookOpen className="w-3.5 h-3.5 text-[#ff6d2e]" aria-hidden="true" />
          Diário da corrida
        </h3>
        {savedNotice && (
          <span className="flex items-center gap-1 text-[10px] font-bold text-emerald-400">
            <Check className="w-3 h-3" aria-hidden="true" />
            Salvo
          </span>
        )}
      </div>

      {/* Tipo de treino */}
      <div className="flex flex-wrap gap-1.5">
        {WORKOUT_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => {
              setWorkoutType(type);
              commit({ workoutType: type });
            }}
            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all ${
              workoutType === type
                ? WORKOUT_TYPE_COLORS[type]
                : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {WORKOUT_TYPE_LABELS[type]}
          </button>
        ))}
      </div>

      {/* Sensação / Esforço */}
      <div className="space-y-1.5">
        <p className="text-[10px] font-bold uppercase text-slate-400">Como você se sentiu?</p>
        <div className="grid grid-cols-5 gap-1.5">
          {FEELING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                const next = feeling === opt.value ? null : opt.value;
                setFeeling(next);
                commit({ feeling: next });
              }}
              aria-label={opt.label}
              aria-pressed={feeling === opt.value}
              title={opt.label}
              className={`py-2 rounded-xl border text-center transition-all ${
                feeling === opt.value
                  ? 'bg-[#ff6d2e]/20 border-[#ff6d2e]/50 scale-[1.03]'
                  : 'bg-white/[0.03] border-white/10 hover:border-white/20'
              }`}
            >
              <span className="text-lg leading-none block">{opt.emoji}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Tênis usado */}
      {activeShoes.length > 0 && (
        <label className="block space-y-1">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-slate-400">
            <Footprints className="w-3 h-3 text-[#ffb800]" aria-hidden="true" />
            Tênis usado
          </span>
          <select
            value={shoeId}
            onChange={(e) => {
              const next = e.target.value;
              setShoeId(next);
              commit({ shoeId: next || null });
            }}
            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-white/10 text-xs text-white focus:outline-none focus:border-[#ff6d2e]/50"
          >
            <option value="">Não informado</option>
            {activeShoes.map((shoe) => (
              <option key={shoe.id} value={shoe.id}>
                {shoe.brand ? `${shoe.brand} ` : ''}
                {shoe.name}
                {shoe.retired ? ' (aposentado)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}

      {/* Observações */}
      <label className="block space-y-1">
        <span className="text-[10px] font-bold uppercase text-slate-400">Notas da sessão</span>
        <textarea
          rows={2}
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => commit({ notes: notes.trim() })}
          placeholder="Sensação, percurso, clima, recuperação…"
          className="w-full px-3 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#ff6d2e]/50 resize-none"
        />
      </label>
    </section>
  );
}
