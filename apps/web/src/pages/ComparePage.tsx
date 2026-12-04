import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { VerdictBadge } from '../components/Assessment';
import { FlagBadges, ProductLink } from '../components/shared';
import { Card, CardHeader, DemoBadge, EmptyState, ErrorState, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { CATEGORY_LABEL, CONFIDENCE_LABEL, bound, money, pct, rub, signedPct, UNKNOWN } from '../lib/format';
import { useCompare } from '../lib/queries';
import type { Paged, ProductListItem } from '../lib/types';

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--fg)' };

export function ComparePage() {
  const [params, setParams] = useSearchParams();
  const ids = (params.get('ids') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const { data, isLoading, error, refetch } = useCompare(ids);
  const list = useQuery({ queryKey: ['compare-picker'], queryFn: () => api<Paged<ProductListItem>>('/products?pageSize=100&sort=name&order=asc') });

  const toggle = (id: number) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : ids.length >= 8 ? ids : [...ids, id];
    setParams(next.length ? { ids: next.join(',') } : {}, { replace: true });
  };

  const num = (v: string | null) => (v === null ? null : Number(v));
  const marginData = data?.map((c) => ({ name: c.product.sku, 'Маржинальность, %': num(c.economics.marginPct) })) ?? [];
  const moneyData =
    data?.map((c) => ({
      name: c.product.sku,
      'Цена продажи': num(c.economics.sellPrice),
      'Себестоимость поступления': num(c.economics.landedCost),
      'Марж. доход': num(c.economics.contributionPerUnit),
      'Медиана конкурентов': num(c.competitors.median),
    })) ?? [];

  const rows: Array<[string, (c: NonNullable<typeof data>[number]) => React.ReactNode]> = data
    ? [
        ['Вывод по правилам', (c) => <VerdictBadge verdict={c.assessment.verdict} title={c.assessment.title} />],
        ['Почему', (c) => <span className="text-xs">{c.assessment.reason}</span>],
        ['Достоверность данных', (c) => CONFIDENCE_LABEL[c.assessment.confidence]],
        ['Доход по медиане рынка', (c) => (c.assessment.atMarketPrice ? `${c.assessment.atMarketPrice.approximate ? '≤ ' : ''}${rub(c.assessment.atMarketPrice.contribution)} (${c.assessment.atMarketPrice.basis === 'verified' ? 'проверенные цены' : 'непроверенные цены'})` : UNKNOWN)],
        ['Спрос', () => 'оценить невозможно'],
        ['Категория', (c) => CATEGORY_LABEL[c.product.category]],
        ['Поставщик', (c) => c.product.supplier?.name ?? UNKNOWN],
        ['Закупка', (c) => money(c.product.purchasePrice, c.product.currency)],
        ['Закупка в рублях', (c) => rub(c.economics.purchaseCostRub)],
        ['Себестоимость поступления', (c) => bound('≥', c.economics.landedCost, rub(c.economics.landedCost), c.economics.approximate)],
        ['Цена продажи', (c) => rub(c.economics.sellPrice)],
        ['Марж. доход / ед.', (c) => bound('≤', c.economics.contributionPerUnit, rub(c.economics.contributionPerUnit), c.economics.approximate)],
        ['Маржинальность', (c) => bound('≤', c.economics.marginPct, pct(c.economics.marginPct), c.economics.approximate)],
        ['Цена безубыточности', (c) => bound('≥', c.economics.breakEvenPrice, rub(c.economics.breakEvenPrice), c.economics.approximate)],
        ['Конкуренты: медиана', (c) => rub(c.competitors.median)],
        ['Наша цена к медиане', (c) => signedPct(c.competitors.ownVsMedianPct)],
        ['Подтверждённых предложений', (c) => c.competitors.offers.length],
        ['Внимание', (c) => <FlagBadges flags={c.flags} max={4} />],
      ]
    : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Сравнение товаров</h1>
        <p className="text-sm text-muted">Только по известным показателям: неизвестное не заменяется нулём</p>
      </div>

      <Card>
        <CardHeader title="Выбор товаров" hint={`Выбрано: ${ids.length} (нужно от 2 до 8)`} />
        <div className="max-h-48 overflow-auto p-2">
          {list.isLoading ? (
            <Spinner />
          ) : list.error || !list.data ? (
            <ErrorState error={list.error} />
          ) : (
            <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.data.items.map((p) => (
                <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface2">
                  <input type="checkbox" checked={ids.includes(p.id)} onChange={() => toggle(p.id)} aria-label={`Выбрать ${p.sku}`} />
                  <span className="truncate">{p.name}</span>
                  {p.isDemo && <DemoBadge />}
                </label>
              ))}
            </div>
          )}
        </div>
      </Card>

      {ids.length < 2 ? (
        <Card>
          <EmptyState title="Выберите минимум два товара" text="Отметьте товары выше или выберите их в каталоге и нажмите «Сравнить»." />
        </Card>
      ) : isLoading ? (
        <Spinner />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm" data-testid="compare-table">
              <thead className="bg-surface2 text-xs">
                <tr>
                  <th className="px-4 py-2 font-medium text-muted">Показатель</th>
                  {data.map((c) => (
                    <th key={c.product.id} className="px-4 py-2 font-medium">
                      <ProductLink id={c.product.id}>{c.product.name}</ProductLink>
                      <div className="font-mono text-xs font-normal text-muted">{c.product.sku}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(([label, render]) => (
                  <tr key={label} className="border-t border-line">
                    <td className="px-4 py-2 text-muted">{label}</td>
                    {data.map((c) => (
                      <td key={c.product.id} className="num px-4 py-2">
                        {render(c)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader title="Маржинальность, %" hint="Пропуск — значение неизвестно" />
              <div className="h-64 p-3" role="img" aria-label="Сравнение маржинальности">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={marginData} margin={{ left: -8, right: 8 }}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} unit="%" />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface2)' }} />
                    <Bar dataKey="Маржинальность, %" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
            <Card>
              <CardHeader title="Цены и маржинальный доход на единицу, ₽" />
              <div className="h-64 p-3" role="img" aria-label="Сравнение цен и дохода">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={moneyData} margin={{ left: -8, right: 8 }}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface2)' }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Цена продажи" fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Себестоимость поступления" fill="var(--chart-3)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Марж. доход" fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="Медиана конкурентов" fill="var(--chart-4)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
