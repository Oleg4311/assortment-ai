/**
 * Статическая демонстрация без сервера (GitHub Pages): ответы API берутся из снимка настоящего деморежима.
 * Только чтение. Сценарии считаются той же функцией finance.ts, что и на сервере.
 */
import { calculateScenario, type UnitEconomics } from '../../../api/src/finance/finance';
import { ApiError } from '../lib/api-error';
import type { AiRun, AssessmentOverview, CompareItem, Dashboard, FxInfo, MarketView, Observation, ProductDetail, ProductListItem, SourceDescriptor } from '../lib/types';
import raw from './snapshot.json';

interface Snapshot {
  generatedAt: string;
  me: unknown;
  products: Record<string, ProductDetail>;
  market: Record<string, MarketView>;
  observations: Record<string, Observation[]>;
  compare: Record<string, CompareItem>;
  dashboard: Dashboard;
  assessments: AssessmentOverview;
  fx: FxInfo[];
  sources: SourceDescriptor[];
  aiStatus: Record<string, unknown>;
  aiRuns: AiRun[];
  aiRunDetails: Record<string, AiRun>;
}

const snapshot = raw as unknown as Snapshot;
export const snapshotDate = snapshot.generatedAt;

const notFound = () => new ApiError(404, 'NOT_FOUND', 'Не найдено');

function listProducts(params: URLSearchParams) {
  const q = (params.get('q') ?? '').trim().toLocaleLowerCase('ru');
  const sort = params.get('sort') ?? 'createdAt';
  const dir = params.get('order') === 'asc' ? 1 : -1;
  const page = Math.max(1, Number(params.get('page') ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize') ?? 20)));
  let items: ProductListItem[] = Object.values(snapshot.products);
  if (q) items = items.filter((p) => [p.name, p.sku, p.brand, p.model].join(' ').toLocaleLowerCase('ru').includes(q));
  for (const key of ['category', 'currency'] as const) {
    const v = params.get(key);
    if (v) items = items.filter((p) => p[key] === v);
  }
  const demo = params.get('demo');
  if (demo) items = items.filter((p) => String(p.isDemo) === demo);
  const numeric = (p: ProductListItem): string | null => {
    if (sort === 'marginPct') return p.economics.marginPct;
    if (sort === 'contributionPerUnit') return p.economics.contributionPerUnit;
    if (sort === 'purchasePrice') return p.purchasePrice;
    if (sort === 'sellPrice') return p.sellPrice;
    return null;
  };
  const isNumeric = ['marginPct', 'contributionPerUnit', 'purchasePrice', 'sellPrice'].includes(sort);
  items = [...items].sort((a, b) => {
    if (isNumeric) {
      const x = numeric(a);
      const y = numeric(b);
      if (x === null || y === null) return x === y ? a.id - b.id : x === null ? 1 : -1;
      return (Number(x) - Number(y)) * dir || a.id - b.id;
    }
    const key = (['name', 'sku', 'brand', 'category', 'createdAt'].includes(sort) ? sort : 'createdAt') as 'name';
    return String(a[key]).localeCompare(String(b[key]), 'ru') * dir || a.id - b.id;
  });
  const total = items.length;
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function staticApi(path: string, method: string): Promise<unknown> {
  if (method !== 'GET') {
    throw new ApiError(403, 'DEMO_READ_ONLY', 'Статическая демонстрация: изменения и вызовы AI недоступны.');
  }
  const url = new URL(path, 'http://static');
  const seg = url.pathname.split('/').filter(Boolean);
  const p = url.searchParams;
  const [a, b, c, d] = seg;
  if (a === 'auth' && b === 'me') return snapshot.me;
  if (a === 'products') {
    if (!b) return listProducts(p);
    const product = snapshot.products[b];
    if (!product) throw notFound();
    if (!c) return product;
    if (c === 'market') return snapshot.market[b];
    if (c === 'observations') return snapshot.observations[b];
    if (c === 'scenario') {
      const units = Number(p.get('units'));
      const fixed = p.get('fixedCosts') ?? '0';
      return { economics: product.economics, scenario: calculateScenario(product.economics as unknown as UnitEconomics, { units, fixedCosts: fixed }) };
    }
  }
  if (a === 'analytics' && b === 'dashboard') return snapshot.dashboard;
  if (a === 'analytics' && b === 'assessments') {
    if (c) {
      const item = snapshot.compare[c];
      if (!item) throw notFound();
      return item.assessment;
    }
    const ids = p.get('ids')?.split(',').map(Number);
    if (!ids) return snapshot.assessments;
    const items = snapshot.assessments.items.filter((i) => ids.includes(i.id));
    return { ...snapshot.assessments, total: items.length, evaluated: items.length, items };
  }
  if (a === 'analytics' && b === 'compare') {
    const ids = (p.get('ids') ?? '').split(',').filter(Boolean);
    return ids.map((id) => {
      const item = snapshot.compare[id];
      if (!item) throw notFound();
      return item;
    });
  }
  if (a === 'market' && b === 'fx' && !c) return snapshot.fx;
  if (a === 'market' && b === 'sources') return snapshot.sources;
  if (a === 'ai' && b === 'status') return snapshot.aiStatus;
  if (a === 'ai' && b === 'runs') {
    if (c && !d) {
      const run = snapshot.aiRunDetails[c];
      if (!run) throw notFound();
      return run;
    }
    const productId = p.get('productId');
    return productId ? snapshot.aiRuns.filter((r) => r.productIds.includes(Number(productId))) : snapshot.aiRuns;
  }
  throw notFound();
}
