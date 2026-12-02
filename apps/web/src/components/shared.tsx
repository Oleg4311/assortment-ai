import { Link } from 'react-router-dom';
import { marginTone, pct } from '../lib/format';
import type { Flag } from '../lib/types';
import { Badge } from './ui';

export function MarginBadge({ value, approximate }: { value: string | null; approximate?: boolean }) {
  return (
    <Badge tone={marginTone(value)} title={approximate ? 'Приблизительно: часть расходов неизвестна, реальная маржинальность может быть ниже' : undefined}>
      {approximate && value !== null ? '≤ ' : ''}
      {pct(value)}
    </Badge>
  );
}

export function FlagBadges({ flags, max = 3 }: { flags: Flag[]; max?: number }) {
  const shown = flags.filter((f) => f.code !== 'DEMO_DATA');
  if (shown.length === 0) return <span className="text-xs text-muted">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.slice(0, max).map((f) => (
        <Badge key={f.code} tone={f.severity === 'critical' ? 'bad' : f.severity === 'warning' ? 'warn' : 'muted'} title={f.message}>
          {FLAG_LABEL[f.code] ?? f.code}
        </Badge>
      ))}
      {shown.length > max && <Badge tone="muted">+{shown.length - max}</Badge>}
    </div>
  );
}

export const FLAG_LABEL: Record<string, string> = {
  NO_SELL_PRICE: 'нет цены продажи',
  NO_FX_RATE: 'нет курса',
  STALE_FX_RATE: 'курс устарел',
  INCOMPLETE_COSTS: 'расходы неполные',
  NEGATIVE_MARGIN: 'убыточно',
  LOW_MARGIN: 'низкая маржа',
  NO_MARKET_DATA: 'нет рыночных данных',
  STALE_MARKET_DATA: 'данные устарели',
  PRICE_ABOVE_MARKET: 'выше рынка',
  PRICE_CHANGED: 'цены менялись',
};

export function ProductLink({ id, children }: { id: number; children: React.ReactNode }) {
  return (
    <Link to={`/products/${id}`} className="font-medium text-accent hover:underline">
      {children}
    </Link>
  );
}

/** Подсказка по методике: что такое маржинальный доход */
export function ContributionNote() {
  return (
    <p className="text-xs text-muted">
      Маржинальный доход = цена продажи − переменные расходы на единицу. Это не чистая прибыль: постоянные расходы компании не учитываются.
    </p>
  );
}
