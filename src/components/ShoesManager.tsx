import { useState } from 'react';
import { Footprints, Plus, Trash2, AlertTriangle, Check, Archive } from 'lucide-react';
import { getShoeTotalKm } from '../services/storageService';
import { distanceUnitLabel, formatDistance } from '../utils/formatters';
import type { RunRecord, ShoeRecord, UnitSystem } from '../types/domain';

interface ShoesManagerProps {
  shoes: ShoeRecord[];
  runs: RunRecord[];
  defaultShoeId: string | null;
  units: UnitSystem;
  onAddShoe: (input: { name: string; brand?: string; maxKm?: number; initialKm?: number }) => void;
  onUpdateShoe: (shoeId: string, patch: Partial<ShoeRecord>) => void;
  onDeleteShoe: (shoeId: string) => void;
  onSetDefault: (shoeId: string | null) => void;
}

export function ShoesManager({
  shoes,
  runs,
  defaultShoeId,
  units,
  onAddShoe,
  onUpdateShoe,
  onDeleteShoe,
  onSetDefault,
}: ShoesManagerProps) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [maxKm, setMaxKm] = useState(600);
  const [initialKm, setInitialKm] = useState(0);
  const unit = distanceUnitLabel(units);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onAddShoe({ name: name.trim(), brand: brand.trim(), maxKm, initialKm });
    setName('');
    setBrand('');
    setMaxKm(600);
    setInitialKm(0);
    setShowForm(false);
  };

  return (
    <div className="p-3.5 rounded-2xl glass-panel border border-white/5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
          <Footprints className="w-3.5 h-3.5 text-[#ff6d2e]" aria-hidden="true" />
          Meus tênis
        </p>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ff6d2e]/15 border border-[#ff6d2e]/30 text-[11px] font-bold text-[#ffb800] hover:bg-[#ff6d2e]/25 transition-colors"
        >
          <Plus className="w-3 h-3" aria-hidden="true" />
          {showForm ? 'Cancelar' : 'Adicionar'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSubmit} className="space-y-2.5 pt-1 border-t border-white/5">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Modelo (ex: Pegasus 41)"
            maxLength={60}
            required
            className="w-full px-3 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#ff6d2e]/50"
          />
          <div className="grid grid-cols-3 gap-2">
            <input
              type="text"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="Marca"
              maxLength={40}
              className="px-2.5 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-[#ff6d2e]/50"
            />
            <div>
              <input
                type="number"
                inputMode="numeric"
                min={100}
                max={2000}
                value={maxKm}
                onChange={(e) => setMaxKm(Number(e.target.value) || 600)}
                aria-label="Limite em km"
                className="w-full px-2.5 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-[#ff6d2e]/50"
              />
              <span className="text-[9px] text-slate-500 block mt-0.5 text-center">Meta km</span>
            </div>
            <div>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={2000}
                value={initialKm}
                onChange={(e) => setInitialKm(Math.max(0, Number(e.target.value) || 0))}
                aria-label="Km já rodados"
                className="w-full px-2.5 py-2 rounded-xl bg-slate-900/90 border border-white/10 text-xs text-white font-mono focus:outline-none focus:border-[#ff6d2e]/50"
              />
              <span className="text-[9px] text-slate-500 block mt-0.5 text-center">Km inicial</span>
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-2 rounded-xl bg-gradient-to-r from-[#ff6d2e] to-[#ffb800] text-slate-950 text-xs font-extrabold"
          >
            Salvar tênis
          </button>
        </form>
      )}

      {shoes.length === 0 ? (
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Cadastre seus tênis para acompanhar o desgaste e receber alertas perto da troca.
        </p>
      ) : (
        <div className="space-y-2">
          {shoes.map((shoe) => {
            const totalKm = getShoeTotalKm(shoe, runs);
            const pct = Math.min(100, Math.round((totalKm / Math.max(1, shoe.maxKm)) * 100));
            const wearAlert = pct >= 85;
            const isDefault = defaultShoeId === shoe.id;

            return (
              <div
                key={shoe.id}
                className={`p-3 rounded-xl border space-y-2 ${
                  shoe.retired
                    ? 'bg-slate-900/40 border-white/5 opacity-60'
                    : isDefault
                      ? 'bg-[#ff6d2e]/[0.07] border-[#ff6d2e]/35'
                      : 'bg-slate-900/70 border-white/10'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-white truncate">
                      {shoe.brand ? `${shoe.brand} ` : ''}
                      {shoe.name}
                    </p>
                    <p className="text-[10px] font-mono text-slate-400">
                      {formatDistance(totalKm, 1, units)} / {formatDistance(shoe.maxKm, 0, units)}{' '}
                      {unit} ({pct}%)
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!shoe.retired && (
                      <button
                        type="button"
                        onClick={() => onSetDefault(isDefault ? null : shoe.id)}
                        className={`p-1.5 rounded-lg text-[10px] font-bold border transition-colors ${
                          isDefault
                            ? 'bg-[#ff6d2e] text-slate-950 border-[#ff6d2e]'
                            : 'bg-white/5 text-slate-400 border-white/10 hover:text-white'
                        }`}
                        aria-label={isDefault ? 'Remover como padrão' : 'Definir como padrão'}
                        title={isDefault ? 'Padrão' : 'Usar por padrão'}
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUpdateShoe(shoe.id, { retired: !shoe.retired })}
                      className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-amber-400 border border-white/10"
                      aria-label={shoe.retired ? 'Reativar tênis' : 'Aposentar tênis'}
                      title={shoe.retired ? 'Reativar' : 'Aposentar'}
                    >
                      <Archive className="w-3 h-3" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isDefault) onSetDefault(null);
                        onDeleteShoe(shoe.id);
                      }}
                      className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-red-400 border border-white/10"
                      aria-label={`Remover ${shoe.name}`}
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      wearAlert
                        ? 'bg-gradient-to-r from-amber-400 to-red-500'
                        : 'bg-gradient-to-r from-[#ff6d2e] to-[#ffb800]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {wearAlert && !shoe.retired && (
                  <p className="flex items-center gap-1 text-[10px] font-semibold text-amber-400">
                    <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                    Desgaste alto — considere planejar a troca do par.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
