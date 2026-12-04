import { useQuery } from '@tanstack/react-query';
import { Bot, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AssessmentCard } from '../components/Assessment';
import { ProductForm } from '../components/ProductForm';
import { ContributionNote, FlagBadges } from '../components/shared';
import { Badge, Button, Card, CardHeader, DemoBadge, EmptyState, ErrorState, Field, Input, Notice, Select, Spinner, Stat } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { CATEGORY_LABEL, CONFIDENCE_LABEL, VERDICT_LABEL, bound, date, marginTone, money, pct, rub, signedPct, UNKNOWN } from '../lib/format';
import {
  useAiRuns,
  useDeleteObservation,
  useDeleteProduct,
  useMarket,
  useProduct,
  useSaveObservation,
  useSetVerified,
  useScenario,
} from '../lib/queries';
import { READ_ONLY_HINT, useReadOnly } from '../lib/auth';
import { safeHref } from '../lib/safe-url';
import type { Observation, ProductDetail } from '../lib/types';

const ORIGIN_LABEL = { MANUAL: 'ручной ввод', PRICE_LIST: 'прайс-лист', AUTO: 'автоматически', DEMO: 'демо' } as const;

const COST_LABEL: Record<string, string> = {
  logisticsCost: 'логистика',
  dutyPct: 'пошлина',
  commissionPct: 'комиссия',
  adCost: 'реклама',
  taxPct: 'налог',
  otherCost: 'прочие расходы',
};

const tooltipStyle = { background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--fg)' };

export function ProductPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const { data: p, isLoading, error, refetch } = useProduct(id);
  const market = useMarket(id);
  const del = useDeleteProduct();
  const [edit, setEdit] = useState(false);
  const readOnly = useReadOnly();

  if (!Number.isInteger(id)) return <ErrorState error={new Error('Некорректный идентификатор товара')} />;
  if (isLoading) return <Spinner />;
  if (error || !p) return <ErrorState error={error} onRetry={() => refetch()} />;
  const e = p.economics;

  return (
    <div className="space-y-5">
      <div>
        <Link to="/catalog" className="text-sm text-muted hover:text-fg">
          ← Каталог
        </Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold">{p.name}</h1>
              {p.isDemo && <DemoBadge />}
            </div>
            <p className="mt-1 text-sm text-muted">
              <span className="font-mono">{p.sku}</span> · {p.brand} {p.model} · {CATEGORY_LABEL[p.category]}
              {p.supplier ? ` · поставщик: ${p.supplier.name}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => navigate(`/ai?ids=${p.id}`)}>
              <Bot className="size-4" /> AI-анализ
            </Button>
            <Button onClick={() => setEdit(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
              <Pencil className="size-4" /> Редактировать
            </Button>
            <Button
              variant="danger"
              disabled={readOnly}
              title={readOnly ? READ_ONLY_HINT : undefined}
              loading={del.isPending}
              onClick={() => {
                if (confirm(`Удалить товар «${p.name}»? Рыночные наблюдения тоже будут удалены.`)) del.mutate(p.id, { onSuccess: () => navigate('/catalog') });
              }}
            >
              <Trash2 className="size-4" /> Удалить
            </Button>
          </div>
        </div>
        {del.error && <p className="mt-2 text-sm text-bad">{errorMessage(del.error)}</p>}
      </div>

      {p.isDemo && <Notice tone="warn">Демонстрационные данные: цены, поставщики и предложения конкурентов вымышлены.</Notice>}
      {market.data && market.data.flags.filter((f) => f.code !== 'DEMO_DATA').length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted">Требует внимания:</span>
          <FlagBadges flags={market.data.flags} max={8} />
        </div>
      )}

      <AssessmentCard productId={p.id} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Закупка" value={money(p.purchasePrice, p.currency)} hint={e.purchaseCostRub ? `${rub(e.purchaseCostRub)} по курсу` : 'курс неизвестен'} />
        <Stat testId="stat-landed" label="Себестоимость поступления" value={bound('≥', e.landedCost, rub(e.landedCost), e.approximate)} hint={e.approximate ? 'не меньше: часть расходов неизвестна' : 'закупка + пошлина + логистика'} tone={e.landedCost ? undefined : 'muted'} />
        <Stat label="Цена продажи" value={rub(e.sellPrice)} tone={e.sellPrice ? undefined : 'muted'} />
        <Stat label={e.approximate ? 'Марж. доход / ед. (≤)' : 'Марж. доход / ед.'} value={`${e.approximate && e.contributionPerUnit ? '≤ ' : ''}${rub(e.contributionPerUnit)}`} tone={e.contributionPerUnit === null ? 'muted' : Number(e.contributionPerUnit) < 0 ? 'bad' : 'good'} hint={e.approximate ? 'оценка сверху: часть расходов неизвестна' : 'не чистая прибыль'} />
        <Stat testId="stat-margin" label="Маржинальность" value={bound('≤', e.marginPct, pct(e.marginPct), e.approximate)} tone={marginTone(e.marginPct)} />
        <Stat testId="stat-breakeven" label="Цена безубыточности" value={bound('≥', e.breakEvenPrice, rub(e.breakEvenPrice), e.approximate)} hint={e.approximate ? 'не ниже этой цены: часть расходов неизвестна' : 'маржинальный доход = 0'} tone={e.breakEvenPrice ? undefined : 'muted'} />
      </div>
      {e.approximate && (
        <Notice tone="warn">
          <span data-testid="approximate-note">
            Расчёт приблизительный: неизвестны статьи расходов — {e.unknownCosts.map((c) => COST_LABEL[c] ?? c).join(', ')}. Они не приравниваются к нулю, но в сумме не учтены, поэтому маржинальный доход и маржинальность — оценка сверху, а цена безубыточности — оценка снизу. Заполните данные в карточке («Редактировать»).
          </span>
        </Notice>
      )}
      {e.missing.length > 0 && (
        <Notice tone="warn">
          Не хватает данных для полного расчёта:{' '}
          {e.missing.map((m) => (m === 'fxRate' ? `курс ${p.currency} (загрузите на странице «Рынок и источники»)` : 'цена продажи')).join('; ')}. Неизвестные значения не подменяются нулём.
        </Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <CostStructure p={p} />
        <ScenarioCard id={p.id} />
      </div>

      <MarketSection p={p} />
      <AiHistory id={p.id} />

      {edit && <ProductForm product={p} onClose={() => setEdit(false)} />}
    </div>
  );
}

function CostStructure({ p }: { p: ProductDetail }) {
  const e = p.economics;
  const rows: Array<[string, string | null]> = [
    ['Закупка (в рублях)', e.purchaseCostRub],
    ['Пошлина', e.duty],
    ['Логистика', e.logistics],
    ['Комиссия площадки', e.commission],
    ['Реклама', e.advertising],
    ['Налог', e.tax],
    ['Прочие расходы', e.otherCost],
  ];
  const chart = rows.filter(([, v]) => v !== null && Number(v) > 0).map(([name, v]) => ({ name, value: Number(v) }));
  return (
    <Card>
      <CardHeader title="Структура расходов на единицу" hint={p.fx ? `Курс ${p.fx.currency}: ${p.fx.rate} ₽ на ${date(p.fx.rateDate)} (${p.fx.source}); применён к закупке` : undefined} />
      <div className="p-4">
        <table className="w-full text-sm">
          <tbody>
            {rows.map(([name, v]) => (
              <tr key={name} className="border-b border-line last:border-0">
                <td className="py-1.5 text-muted">{name}</td>
                <td className="num py-1.5 text-right">{v === null && name !== 'Закупка (в рублях)' ? 'неизвестно (не 0)' : rub(v)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="pt-2">Итого расходов</td>
              <td className="num pt-2 text-right">{rub(e.totalUnitCost)}</td>
            </tr>
          </tbody>
        </table>
        {chart.length > 0 && (
          <div className="mt-3 h-48" role="img" aria-label="Структура расходов">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} layout="vertical" margin={{ left: 40, right: 8 }}>
                <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
                <XAxis type="number" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" width={120} tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface2)' }} formatter={(v) => [`${Number(v).toLocaleString('ru-RU')} ₽`, 'Сумма']} />
                <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                  {chart.map((_, i) => (
                    <Cell key={i} fill="var(--chart-1)" />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="mt-2">
          <ContributionNote />
        </div>
      </div>
    </Card>
  );
}

function ScenarioCard({ id }: { id: number }) {
  const [units, setUnits] = useState('100');
  const [fixed, setFixed] = useState('0');
  const valid = /^\d+$/.test(units) && Number(units) <= 10_000_000 && /^\d+([.,]\d+)?$/.test(fixed);
  const q = useScenario(id, valid ? Number(units) : 0, fixed.replace(',', '.'));
  const s = q.data?.scenario;
  return (
    <Card>
      <CardHeader title="Сценарий при заданном количестве" hint="Количество задаёте вы — это не прогноз спроса" />
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Количество, шт.">
            <Input value={units} onChange={(e) => setUnits(e.target.value)} inputMode="numeric" aria-label="Количество" />
          </Field>
          <Field label="Разовые расходы партии, ₽">
            <Input value={fixed} onChange={(e) => setFixed(e.target.value)} inputMode="decimal" aria-label="Разовые расходы" />
          </Field>
        </div>
        {!valid ? (
          <Notice tone="warn">Введите целое количество и неотрицательные разовые расходы.</Notice>
        ) : q.error ? (
          <Notice tone="bad">{errorMessage(q.error)}</Notice>
        ) : !s ? (
          <Notice tone="muted">Сценарий недоступен: неизвестна цена продажи или курс валюты.</Notice>
        ) : (
          <table className="w-full text-sm" data-testid="scenario">
            <tbody>
              {[
                ['Выручка', rub(s.revenue)],
                ['Переменные расходы', rub(s.variableCosts)],
                ['Маржинальный доход', rub(s.contribution)],
                ['После разовых расходов', rub(s.contributionAfterFixed)],
                ['Окупаемость разовых расходов', s.unitsToCoverFixed === null ? 'недостижима (доход с единицы ≤ 0)' : `${s.unitsToCoverFixed} шт.`],
              ].map(([k, v]) => (
                <tr key={k} className="border-b border-line last:border-0">
                  <td className="py-1.5 text-muted">{k}</td>
                  <td className="num py-1.5 text-right">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {s?.approximate && <Notice tone="warn">Сценарий приблизительный: неизвестные статьи расходов не учтены.</Notice>}
        <p className="text-xs text-muted">Постоянные расходы компании не учтены; результат — маржинальный доход, а не чистая прибыль.</p>
      </div>
    </Card>
  );
}

const SERIES_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

function MarketSection({ p }: { p: ProductDetail }) {
  const readOnly = useReadOnly();
  const { data, isLoading, error, refetch } = useMarket(p.id);
  const del = useDeleteObservation(p.id);
  const [showForm, setShowForm] = useState(false);

  const dates = new Set<string>();
  data?.series.forEach((s) => s.points.forEach((pt) => dates.add(pt.date)));
  const sortedDates = [...dates].sort();
  const lineData = sortedDates.map((d) => {
    const row: Record<string, string | number | null> = { date: d };
    data?.series.forEach((s, i) => {
      const pt = s.points.find((x) => x.date === d);
      row[`s${i}`] = pt ? Number(pt.price) : null;
    });
    return row;
  });

  return (
    <Card>
      <CardHeader
        title="Рыночные данные"
        hint="Цены со ссылкой и датой. Отметка «проверено» — это ваша отметка, а не независимая проверка. Неизвестное остаётся неизвестным."
        action={
          <Button onClick={() => setShowForm((s) => !s)} aria-expanded={showForm} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
            {showForm ? 'Скрыть форму' : 'Добавить цену'}
          </Button>
        }
      />
      <div className="space-y-4 p-4">
        {showForm && <ObservationForm productId={p.id} onDone={() => setShowForm(false)} />}
        {isLoading ? (
          <Spinner />
        ) : error || !data ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Конкуренты: мин." value={rub(data.competitors.min)} tone={data.competitors.min ? undefined : 'muted'} />
              <Stat testId="stat-median" label="Конкуренты: медиана" value={rub(data.competitors.median)} tone={data.competitors.median ? undefined : 'muted'} hint={`подтверждённых предложений: ${data.competitors.offers.length}`} />
              <Stat label="Наша цена к медиане" value={signedPct(data.competitors.ownVsMedianPct)} tone={data.competitors.ownVsMedianPct ? undefined : 'muted'} />
              <Stat
                label="Последняя цена поставщика"
                value={data.latestSupplierPrice ? money(data.latestSupplierPrice.price, data.latestSupplierPrice.currency) : UNKNOWN}
                tone={data.latestSupplierPrice ? undefined : 'muted'}
                hint={data.latestSupplierPrice ? `${data.latestSupplierPrice.sourceName}, ${date(data.latestSupplierPrice.observedAt)}` : 'прайс-лист не загружен'}
              />
            </div>

            {data.observationCount === 0 ? (
              <EmptyState title="Нет рыночных наблюдений" text="Добавьте цену конкурента (со ссылкой и датой) или загрузите прайс-лист поставщика на странице «Рынок и источники»." />
            ) : (
              <>
                {data.competitors.unverifiedCount > 0 && <Notice tone="warn">Непроверенных цен конкурентов: {data.competitors.unverifiedCount} — в сравнении они не участвуют.</Notice>}
                {data.competitors.excluded.map((x) => (
                  <Notice key={x.sourceName} tone="warn">
                    {x.sourceName}: {x.reason} — предложение не сравнивается.
                  </Notice>
                ))}
                {lineData.length > 1 && (
                  <div className="h-56" role="img" aria-label="Динамика цен по источникам">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={lineData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                        <XAxis dataKey="date" tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} />
                        <YAxis tick={{ fill: 'var(--muted)', fontSize: 11 }} tickLine={false} axisLine={false} domain={['auto', 'auto']} />
                        <Tooltip contentStyle={tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {data.series.map((s, i) => (
                          <Line
                            key={`${s.kind}${s.sourceName}${s.currency}`}
                            type="monotone"
                            dataKey={`s${i}`}
                            name={`${s.kind === 'SUPPLIER_PRICE' ? 'Поставщик' : 'Конкурент'}: ${s.sourceName} (${s.currency})`}
                            stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                            strokeWidth={2}
                            connectNulls
                            dot={{ r: 3 }}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}

                {data.competitors.offers.length > 0 && (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-sm">
                      <thead className="text-xs text-muted">
                        <tr>
                          <th className="py-1.5 font-medium">Конкурент</th>
                          <th className="py-1.5 text-right font-medium">Цена (исходная)</th>
                          <th className="py-1.5 text-right font-medium">В рублях</th>
                          <th className="py-1.5 font-medium pl-4">Получено</th>
                          <th className="py-1.5 font-medium">Источник</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.competitors.offers.map((o) => (
                          <tr key={o.sourceName} className="border-t border-line">
                            <td className="py-1.5">
                              {o.sourceName} {o.isDemo && <DemoBadge />}
                            </td>
                            <td className="num py-1.5 text-right">{money(o.originalPrice, o.originalCurrency)}</td>
                            <td className="num py-1.5 text-right">{rub(o.priceRub)}</td>
                            <td className="py-1.5 pl-4">{date(o.observedAt)}</td>
                            <td className="py-1.5">
                              <a href={safeHref(o.sourceUrl)} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-accent hover:underline">
                                ссылка <ExternalLink className="size-3" />
                              </a>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {data.priceChanges.length > 0 && (
                  <div>
                    <h3 className="mb-1 text-sm font-semibold">Изменения цен между наблюдениями</h3>
                    <ul className="space-y-1 text-sm">
                      {data.priceChanges.slice(0, 8).map((c, i) => (
                        <li key={i} className="flex flex-wrap items-center gap-2">
                          <Badge tone={Number(c.deltaAbs) > 0 ? 'warn' : 'info'}>{signedPct(c.deltaPct)}</Badge>
                          <span>
                            {c.kind === 'SUPPLIER_PRICE' ? 'Поставщик' : 'Конкурент'} «{c.sourceName}»: {money(c.from.price, c.currency)} ({date(c.from.observedAt)}) → {money(c.to.price, c.currency)} ({date(c.to.observedAt)})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <ObservationList productId={p.id} onDelete={(oid) => del.mutate(oid)} />
              </>
            )}
          </>
        )}
      </div>
    </Card>
  );
}


function ObservationList({ productId, onDelete }: { productId: number; onDelete: (id: number) => void }) {
  const readOnly = useReadOnly();
  const verify = useSetVerified(productId);
  const { data } = useQuery({ queryKey: ['observations', productId], queryFn: () => api<Observation[]>(`/products/${productId}/observations`) });
  if (!data?.length) return null;
  return (
    <details className="rounded-lg border border-line" open={data.some((o) => !o.verified && o.origin !== 'DEMO')}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">Все сохранённые наблюдения ({data.length})</summary>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-xs">
          <thead className="bg-surface2 text-muted">
            <tr>
              <th className="px-3 py-1.5">Тип</th>
              <th className="px-3 py-1.5">Источник</th>
              <th className="px-3 py-1.5">Исходное значение</th>
              <th className="px-3 py-1.5">Дата</th>
              <th className="px-3 py-1.5">Происхождение</th>
              <th className="px-3 py-1.5">Отмечено вами как проверенное</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((o) => (
              <tr key={o.id} className="border-t border-line">
                <td className="px-3 py-1.5">{o.kind === 'SUPPLIER_PRICE' ? 'Поставщик' : 'Конкурент'}</td>
                <td className="px-3 py-1.5">
                  <a href={safeHref(o.sourceUrl)} target="_blank" rel="noopener noreferrer nofollow" className="text-accent hover:underline">
                    {o.sourceName}
                  </a>
                </td>
                <td className="num px-3 py-1.5">
                  {o.rawValue} → {money(o.price, o.currency)}
                </td>
                <td className="px-3 py-1.5">{date(o.observedAt)}</td>
                <td className="px-3 py-1.5">{ORIGIN_LABEL[o.origin]}</td>
                <td className="px-3 py-1.5">
                  {o.verified ? `да${o.verifiedAt ? `, ${date(o.verifiedAt)}` : ''}` : 'нет'}
                  {o.origin !== 'DEMO' && (
                    <button
                      className="ml-2 text-accent underline disabled:opacity-40"
                      disabled={readOnly || verify.isPending}
                      title={readOnly ? READ_ONLY_HINT : undefined}
                      aria-label={o.verified ? `Снять отметку: ${o.sourceName}` : `Подтвердить цену: ${o.sourceName}`}
                      onClick={() => {
                        if (o.verified || confirm(`Вы открыли ссылку и убедились, что цена ${o.price} ${o.currency} верна?\n${o.sourceUrl}`)) verify.mutate({ id: o.id, verified: !o.verified });
                      }}
                    >
                      {o.verified ? 'снять' : 'подтвердить'}
                    </button>
                  )}
                </td>
                <td className="px-3 py-1.5 text-right">
                  <button className="text-bad hover:underline disabled:opacity-40" disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined} onClick={() => confirm('Удалить наблюдение?') && onDelete(o.id)}>
                    удалить
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ObservationForm({ productId, onDone }: { productId: number; onDone: () => void }) {
  const save = useSaveObservation(productId);
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ kind: 'COMPETITOR_PRICE', sourceName: '', sourceUrl: '', price: '', currency: 'RUB', observedAt: today, verified: false, rawValue: '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    save.mutate({ ...f, rawValue: f.rawValue || undefined }, { onSuccess: onDone, onError: (err) => setError(errorMessage(err)) });
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-line bg-surface2/50 p-3" aria-label="Новая цена">
      {error && <Notice tone="bad">{error}</Notice>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Тип">
          <Select value={f.kind} onChange={set('kind')}>
            <option value="COMPETITOR_PRICE">Цена конкурента</option>
            <option value="SUPPLIER_PRICE">Цена поставщика</option>
          </Select>
        </Field>
        <Field label="Источник (название)">
          <Input value={f.sourceName} onChange={set('sourceName')} required />
        </Field>
        <Field label="Ссылка на источник">
          <Input value={f.sourceUrl} onChange={set('sourceUrl')} required type="url" placeholder="https://…" />
        </Field>
        <Field label="Цена">
          <Input value={f.price} onChange={set('price')} required inputMode="decimal" />
        </Field>
        <Field label="Валюта">
          <Select value={f.currency} onChange={set('currency')}>
            {['RUB', 'USD', 'EUR', 'CNY'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Дата получения">
          <Input type="date" max={today} value={f.observedAt} onChange={set('observedAt')} required />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Исходное значение (как на странице)" hint="Необязательно, например «12 990 руб.»">
            <Input value={f.rawValue} onChange={set('rawValue')} />
          </Field>
        </div>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" checked={f.verified} onChange={(e) => setF((s) => ({ ...s, verified: e.target.checked }))} />
          Я проверил цену по ссылке
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Отмена
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending}>
          Сохранить
        </Button>
      </div>
    </form>
  );
}

function AiHistory({ id }: { id: number }) {
  const { data } = useAiRuns(id);
  const ok = data?.filter((r) => r.status === 'SUCCESS') ?? [];
  return (
    <Card>
      <CardHeader title="AI-анализы по товару" action={<Link to={`/ai?ids=${id}`} className="text-sm font-medium text-accent hover:underline">Запустить →</Link>} />
      {ok.length === 0 ? (
        <p className="p-4 text-sm text-muted">Анализов пока нет.</p>
      ) : (
        <ul className="divide-y divide-line">
          {ok.slice(0, 5).map((r) => {
            const b = r.brief?.find((x) => x.productId === id);
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-sm">
                <span className="text-muted">{new Date(r.createdAt).toLocaleString('ru-RU')}</span>
                {b && <Badge tone="info">{VERDICT_LABEL[b.verdict]}</Badge>}
                {b && <span className="text-muted">уверенность: {CONFIDENCE_LABEL[b.confidence] ?? b.confidence}</span>}
                <Link to={`/history?run=${r.id}`} className="ml-auto text-accent hover:underline">
                  подробнее
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

