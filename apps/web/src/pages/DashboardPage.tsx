import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AssortmentOverview } from '../components/Assessment';
import { FlagBadges, ProductLink } from '../components/shared';
import { Badge, Button, Card, CardHeader, DemoBadge, EmptyState, ErrorState, Notice, Spinner, Stat } from '../components/ui';
import { ImportModal } from '../components/ImportModal';
import { ProductForm } from '../components/ProductForm';
import { errorMessage } from '../lib/api';
import { date, pct } from '../lib/format';
import { useAiStatus, useDashboard, useDemo, useSyncFx } from '../lib/queries';
import { READ_ONLY_HINT, useReadOnly } from '../lib/auth';
import { PRODUCT_TEMPLATE } from '../lib/templates';

export function DashboardPage() {
  const { data, isLoading, error, refetch } = useDashboard();
  const ai = useAiStatus();
  const sync = useSyncFx();
  const demo = useDemo();
  const readOnly = useReadOnly();
  const [showImport, setShowImport] = useState(false);
  const [showForm, setShowForm] = useState(false);

  if (isLoading) return <Spinner />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;

  const t = data.totals;
  const chart = data.byCategory.map((c) => ({ name: c.label, margin: c.avgMarginPct === null ? 0 : Number(c.avgMarginPct), known: c.avgMarginPct !== null, count: c.count }));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Dashboard</h1>
        <p className="text-sm text-muted">Сводка по каталогу, экономике и рыночным данным</p>
      </div>

      {t.demoProducts > 0 && (
        <Notice tone="warn">
          В каталоге {t.demoProducts} демонстрационных товаров (бренд DEMO). Цены, поставщики и предложения конкурентов вымышлены и не отражают реальный рынок.{' '}
          {!readOnly && (
            <button className="font-medium underline" onClick={() => demo.remove.mutate()}>
              Удалить демо-данные
            </button>
          )}
        </Notice>
      )}

      {t.products === 0 ? (
        <Card>
          <EmptyState title="Каталог пуст" text="Загрузите явно помеченный демонстрационный набор, импортируйте свои данные из CSV или добавьте товар вручную.">
            <Button variant="primary" loading={demo.load.isPending} onClick={() => demo.load.mutate()} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
              Загрузить демо-данные
            </Button>
            <Button onClick={() => setShowImport(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>Импорт CSV</Button>
            <Button onClick={() => setShowForm(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>Добавить товар</Button>
          </EmptyState>
          {demo.load.error && <p className="px-4 pb-4 text-center text-sm text-bad">{errorMessage(demo.load.error)}</p>}
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Товаров в каталоге" value={t.products} hint={`из них демо: ${t.demoProducts}`} />
            <Stat
              label="Средняя маржинальность"
              value={pct(t.avgMarginPct)}
              hint={`по ${t.withKnownMargin} из ${t.products} товаров с известной ценой`}
              tone={t.avgMarginPct === null ? 'muted' : undefined}
            />
            <Stat label="Без рыночных данных" value={t.withoutMarketData} hint="нет подтверждённых цен конкурентов" tone={t.withoutMarketData ? 'warn' : undefined} />
            <Stat label="С отрицательной маржой" value={t.negativeMargin} tone={t.negativeMargin ? 'bad' : 'good'} />
          </div>

          <AssortmentOverview />

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader title="Средняя маржинальность по категориям, %" hint="Только по товарам с известной ценой продажи и курсом" />
              <div className="h-64 p-3" role="img" aria-label="Средняя маржинальность по категориям">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--muted)', fontSize: 12 }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fill: 'var(--muted)', fontSize: 12 }} tickLine={false} axisLine={false} unit="%" />
                    <Tooltip
                      cursor={{ fill: 'var(--surface2)' }}
                      contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--fg)' }}
                      formatter={(v, _n, p) => [(p.payload as { known: boolean }).known ? `${v} %` : 'неизвестно', 'Маржинальность']}
                    />
                    <Bar dataKey="margin" radius={[4, 4, 0, 0]}>
                      {chart.map((c, i) => (
                        <Cell key={i} fill={!c.known ? 'var(--line)' : c.margin < 0 ? 'var(--bad)' : 'var(--chart-1)'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Курсы валют"
                action={
                  <Button variant="secondary" loading={sync.isPending} onClick={() => sync.mutate()} aria-label="Обновить курсы ЦБ РФ" disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
                    <RefreshCw className="size-3.5" /> Обновить
                  </Button>
                }
              />
              <div className="space-y-2 p-4 text-sm">
                {sync.error && <Notice tone="bad">{errorMessage(sync.error)}</Notice>}
                {data.fx.length === 0 ? (
                  <p className="text-muted">Курсы не загружены — товары в валюте будут без расчёта в рублях. Нажмите «Обновить» или введите курс на странице «Рынок и источники».</p>
                ) : (
                  data.fx.map((r) => (
                    <div key={r.currency} className="flex items-center justify-between">
                      <span className="font-medium">{r.currency}</span>
                      <span className="num">{Number(r.rate).toFixed(4)} ₽</span>
                      <span className="text-xs text-muted" title={r.source}>
                        {date(r.rateDate)}
                      </span>
                    </div>
                  ))
                )}
                {data.fx.some((r) => r.source === 'Ручной ввод') && <p className="text-xs text-muted">Часть курсов введена вручную.</p>}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Требуют внимания" hint="Признаки считаются кодом по правилам: нет цены/курса, низкая или отрицательная маржа, нет или устарели рыночные данные" />
            {data.attention.length === 0 ? (
              <EmptyState title="Нет товаров, требующих внимания" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Товар</th>
                      <th className="px-4 py-2 font-medium">Маржинальность</th>
                      <th className="px-4 py-2 font-medium">Проблемы</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.attention.map((a) => (
                      <tr key={a.id} className="border-t border-line">
                        <td className="px-4 py-2">
                          <ProductLink id={a.id}>{a.name}</ProductLink>
                          <div className="flex items-center gap-1.5 text-xs text-muted">
                            {a.sku} {a.isDemo && <DemoBadge />}
                          </div>
                        </td>
                        <td className="num px-4 py-2">{pct(a.marginPct)}</td>
                        <td className="px-4 py-2">
                          <FlagBadges flags={a.flags} max={4} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <CardHeader title="AI-анализ" />
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  {ai.data?.configured ? <Badge tone="good">настроен: {ai.data.model}</Badge> : <Badge tone="warn">не настроен</Badge>}
                  <span className="text-muted">выполнено анализов: {data.ai.runs}</span>
                </div>
                {ai.data && !ai.data.configured && <p className="max-w-2xl text-muted">{ai.data.message}</p>}
              </div>
              <Link to="/ai" className="font-medium text-accent hover:underline">
                Перейти к AI-анализу →
              </Link>
            </div>
          </Card>
        </>
      )}

      {showImport && (
        <ImportModal
          title="Импорт товаров из CSV"
          endpoint="/products/import"
          columnsHint="sku, name, category, brand, model, purchase_price, sell_price, currency, supplier, logistics, duty_pct, commission_pct, ad_cost, tax_pct, other_cost, notes"
          templateCsv={PRODUCT_TEMPLATE}
          templateName="products-template.csv"
          onClose={() => setShowImport(false)}
        />
      )}
      {showForm && <ProductForm onClose={() => setShowForm(false)} />}
    </div>
  );
}
