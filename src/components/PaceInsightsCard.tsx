import { memo, useMemo } from 'react';
import { Activity, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { getLocalPaceInsights } from '../services/trainingPlans';
import { formatPace, distanceUnitLabel } from '../utils/formatters';
import type { RunRecord, UnitSystem } from '../types/domain';

interface PaceInsightsCardProps {
  runs: RunRecord[];
  units?: UnitSystem;
}

function PaceInsightsCardFn({ runs, units = 'metric' }: PaceInsightsCardProps) {
  const insights = useMemo(() => getLocalPaceInsights(runs), [runs]);
  const unit = distanceUnitLabel(units);
  const trend = insights.trendSecPerKm;
  const Icon = trend == null ? Minus : trend >= 2 ? TrendingUp : trend <= -2 ? TrendingDown : Minus;
  const trendLabel =
    trend == null
      ? 'sem tendência'
      : trend >= 2
        ? `${Math.round(trend)} s/${unit} mais rápido`
        : trend <= -2
          ? `${Math.round(Math.abs(trend))} s/${unit} mais lento`
          : 'estável';

  return (
    <section className="p-5 rounded-3xl glass-panel border border-white/10 space-y-3 shadow-card">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-extrabold text-white">
          <Activity className="w-5 h-5 text-[#ff6d2e]" aria-hidden="true" />
          Insights de ritmo
        </h3>
        <span className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-slate-300">
          <Icon className="w-3 h-3" aria-hidden="true" />
          {trendLabel}
        </span>
      </div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Ritmo recente
          </p>
          <p className="text-2xl font-black text-white font-mono">
            {insights.recentPaceMinKm ? formatPace(insights.recentPaceMinKm, units) : '--'}
            <span className="text-xs font-normal text-slate-400"> /{unit}</span>
          </p>
        </div>
        <div className="text-right space-y-1 max-w-[62%]">
          {insights.vo2Max != null && (
            <p className="text-[10px] font-bold text-[#ffb800]">
              VO₂máx estimado <span className="font-mono text-sm text-white">{insights.vo2Max}</span>
            </p>
          )}
          <p className="text-[11px] text-slate-400 leading-snug">{insights.recommendation}</p>
        </div>
      </div>
    </section>
  );
}

export const PaceInsightsCard = memo(PaceInsightsCardFn);
