import { ArrowDown, ArrowUp, Bot, Download, GitCompare, Plus, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { VerdictBadge } from '../components/Assessment';
import { ImportModal } from '../components/ImportModal';
import { ProductForm } from '../components/ProductForm';
import { FlagBadges, MarginBadge, ProductLink } from '../components/shared';
import { Badge, Button, Card, DemoBadge, EmptyState, ErrorState, Input, Select, Spinner, cx } from '../components/ui';
import { CATEGORY_LABEL, money, rub } from '../lib/format';
import { useAssessments, useProducts } from '../lib/queries';
import { READ_ONLY_HINT, useReadOnly } from '../lib/auth';
import { STATIC_DEMO } from '../lib/api';
import { PRODUCT_TEMPLATE } from '../lib/templates';
import type { Flag } from '../lib/types';

const SORTABLE: Array<{ key: string; label: string; align?: 'right' }> = [
  { key: 'sku', label: 'SKU' },
  { key: 'name', label: 'Товар' },
  { key: 'category', label: 'Категория' },
  { key: 'purchasePrice', label: 'Закупка', align: 'right' },
  { key: 'sellPrice', label: 'Цена продажи', align: 'right' },
  { key: 'contributionPerUnit', label: 'Марж. доход/ед.', align: 'right' },
  { key: 'marginPct', label: 'Маржинальность', align: 'right' },
];

function flagsOf(e: { missing: string[]; marginPct: string | null; approximate: boolean }): Flag[] {
  const out: Flag[] = [];
  if (e.approximate) out.push({ code: 'INCOMPLETE_COSTS', severity: 'warning', message: 'Расходы известны не полностью — расчёт приблизительный' });
  if (e.missing.includes('sellPrice')) out.push({ code: 'NO_SELL_PRICE', severity: 'warning', message: 'Нет цены продажи' });
  if (e.missing.includes('fxRate')) out.push({ code: 'NO_FX_RATE', severity: 'warning', message: 'Нет курса валюты' });
  if (e.marginPct !== null && Number(e.marginPct) < 0) out.push({ code: 'NEGATIVE_MARGIN', severity: 'critical', message: 'Отрицательная маржа' });
  else if (e.marginPct !== null && Number(e.marginPct) < 10) out.push({ code: 'LOW_MARGIN', severity: 'warning', message: 'Низкая маржа' });
  return out;
}

export function CatalogPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const readOnly = useReadOnly();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [selected, setSelected] = useState<number[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next, { replace: true });
  };

  // дебаунс поиска
  useEffect(() => {
    const id = setTimeout(() => {
      if ((params.get('q') ?? '') !== search) update({ q: search });
    }, 300);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const sort = params.get('sort') ?? 'createdAt';
  const order = params.get('order') ?? 'desc';
  const qs = new URLSearchParams({
    ...(params.get('q') ? { q: params.get('q')! } : {}),
    ...(params.get('category') ? { category: params.get('category')! } : {}),
    ...(params.get('currency') ? { currency: params.get('currency')! } : {}),
    ...(params.get('demo') ? { demo: params.get('demo')! } : {}),
    sort,
    order,
    page: params.get('page') ?? '1',
    pageSize: '15',
  }).toString();
  const { data, isLoading, isFetching, error, refetch } = useProducts(qs);
  const assessments = useAssessments(data?.items.map((p) => p.id) ?? []);
  const verdictOf = (id: number) => assessments.data?.items.find((i) => i.id === id);

  const toggleSort = (key: string) => {
    if (sort === key) update({ order: order === 'asc' ? 'desc' : 'asc' });
    else update({ sort: key, order: key === 'name' || key === 'sku' || key === 'category' ? 'asc' : 'desc' });
  };
  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const filtersActive = ['q', 'category', 'currency', 'demo'].some((k) => params.get(k));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Каталог</h1>
          <p className="text-sm text-muted">Товары, закупочные цены и рассчитанная экономика единицы</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!STATIC_DEMO && (
            <a href="/api/products/export.csv" download>
              <Button variant="secondary" type="button">
                <Download className="size-4" /> Экспорт CSV
              </Button>
            </a>
          )}
          <Button onClick={() => setShowImport(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
            <Upload className="size-4" /> Импорт CSV
          </Button>
          <Button variant="primary" onClick={() => setShowForm(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
            <Plus className="size-4" /> Добавить товар
          </Button>
        </div>
      </div>

      <Card className="p-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <Input placeholder="Поиск: название, SKU, бренд, модель" aria-label="Поиск" value={search} onChange={(e) => setSearch(e.target.value)} />
          <Select aria-label="Категория" value={params.get('category') ?? ''} onChange={(e) => update({ category: e.target.value })}>
            <option value="">Все категории</option>
            {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </Select>
          <Select aria-label="Валюта закупки" value={params.get('currency') ?? ''} onChange={(e) => update({ currency: e.target.value })}>
            <option value="">Любая валюта</option>
            {['RUB', 'USD', 'EUR', 'CNY'].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
          <Select aria-label="Тип данных" value={params.get('demo') ?? ''} onChange={(e) => update({ demo: e.target.value })}>
            <option value="">Реальные и демо</option>
            <option value="false">Только мои данные</option>
            <option value="true">Только демо</option>
          </Select>
        </div>
      </Card>

      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-sm">
          <span className="font-medium text-accent">Выбрано: {selected.length}</span>
          <Button disabled={selected.length < 2 || selected.length > 8} onClick={() => navigate(`/compare?ids=${selected.join(',')}`)}>
            <GitCompare className="size-4" /> Сравнить
          </Button>
          <Button disabled={selected.length > 10} onClick={() => navigate(`/ai?ids=${selected.join(',')}`)}>
            <Bot className="size-4" /> AI-анализ
          </Button>
          <Button variant="ghost" onClick={() => setSelected([])}>
            Снять выбор
          </Button>
          {selected.length === 1 && <span className="text-xs text-muted">Для сравнения выберите 2–8 товаров</span>}
        </div>
      )}

      <Card className="overflow-hidden">
        {isLoading ? (
          <Spinner />
        ) : error || !data ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={filtersActive ? 'Ничего не найдено' : 'Каталог пуст'}
            text={filtersActive ? 'Измените или сбросьте фильтры.' : 'Добавьте товар, импортируйте CSV или загрузите демо-данные на Dashboard.'}
          >
            {filtersActive && (
              <Button
                onClick={() => {
                  setSearch('');
                  setParams({}, { replace: true });
                }}
              >
                Сбросить фильтры
              </Button>
            )}
          </EmptyState>
        ) : (
          <div className={cx('overflow-x-auto', isFetching && 'opacity-70')}>
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead className="bg-surface2 text-xs text-muted">
                <tr>
                  <th className="w-10 px-3 py-2" />
                  {SORTABLE.map((c) => (
                    <th key={c.key} className={cx('px-3 py-2 font-medium', c.align === 'right' && 'text-right')} aria-sort={sort === c.key ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button onClick={() => toggleSort(c.key)} className="inline-flex items-center gap-1 hover:text-fg">
                        {c.label}
                        {sort === c.key && (order === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                      </button>
                    </th>
                  ))}
                  <th className="px-3 py-2 font-medium">Оценка</th>
                  <th className="px-3 py-2 font-medium">Внимание</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((p) => (
                  <tr key={p.id} className="border-t border-line hover:bg-surface2/60">
                    <td className="px-3 py-2">
                      <input type="checkbox" aria-label={`Выбрать ${p.sku}`} checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{p.sku}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <ProductLink id={p.id}>{p.name}</ProductLink>
                        {p.isDemo && <DemoBadge />}
                      </div>
                      <p className="text-xs text-muted">
                        {p.brand} · {p.model}
                        {p.supplier ? ` · ${p.supplier.name}` : ''}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <Badge>{CATEGORY_LABEL[p.category]}</Badge>
                    </td>
                    <td className="num px-3 py-2 text-right">{money(p.purchasePrice, p.currency)}</td>
                    <td className="num px-3 py-2 text-right">{rub(p.sellPrice)}</td>
                    <td className="num px-3 py-2 text-right">{rub(p.economics.contributionPerUnit)}</td>
                    <td className="px-3 py-2 text-right">
                      <MarginBadge value={p.economics.marginPct} approximate={p.economics.approximate} />
                    </td>
                    <td className="px-3 py-2">{verdictOf(p.id) ? <VerdictBadge verdict={verdictOf(p.id)!.verdict} title={verdictOf(p.id)!.title} /> : <span className="text-xs text-muted">…</span>}</td>
                    <td className="px-3 py-2">
                      <FlagBadges flags={flagsOf(p.economics)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-sm">
            <span className="text-muted">
              Найдено: {data.total}. Страница {data.page} из {data.pages}
            </span>
            <div className="flex gap-2">
              <Button disabled={data.page <= 1} onClick={() => update({ page: String(data.page - 1) })}>
                Назад
              </Button>
              <Button disabled={data.page >= data.pages} onClick={() => update({ page: String(data.page + 1) })}>
                Вперёд
              </Button>
            </div>
          </div>
        )}
      </Card>

      {showForm && <ProductForm onClose={() => setShowForm(false)} onSaved={(p) => navigate(`/products/${p.id}`)} />}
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
    </div>
  );
}
