import { Injectable } from '@nestjs/common';
import { Category, Prisma } from '@prisma/client';
import { DataVersionService } from '../common/data-version';
import { fxCte, MARGIN } from '../products/list-sql';
import Decimal from 'decimal.js';
import { badRequest, notFound } from '../common/errors';
import { EconomicsService } from '../finance/economics.service';
import { FxService } from '../market/fx.service';
import { compareWithCompetitors, detectPriceChanges } from '../market/market-analysis';
import { toLike } from '../market/observations.service';
import { PrismaService } from '../prisma/prisma.service';
import { CATEGORY_LABELS } from '../products/product.schema';
import { serializeProduct } from '../products/products.service';
import { assessProduct, type Verdict } from './assessment';
import { computeFlags } from './flags';

const ASSESS_LIMIT = 500;
const ORDER: Verdict[] = ['CANDIDATE', 'MARGINAL', 'REVIEW_PRICE', 'NEEDS_DATA', 'INSUFFICIENT_DATA', 'LOW_PROMISE', 'NOT_COMPETITIVE', 'NOT_PROFITABLE'];

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly economics: EconomicsService,
    private readonly fx: FxService,
    private readonly version: DataVersionService,
  ) {}

  /** Полный контекст по товарам: данные, экономика, рынок, признаки проблем */
  async context(productIds?: number[]) {
    const products = await this.prisma.product.findMany({
      where: productIds ? { id: { in: productIds } } : {},
      include: { supplier: true, observations: { orderBy: [{ observedAt: 'asc' }, { id: 'asc' }] } },
      orderBy: { id: 'asc' },
    });
    const rates = await this.fx.latestRates();
    const fxMap = new Map([...rates].map(([k, v]) => [k, v.rate]));
    return products.map((p) => {
      const econ = this.economics.compute(p, rates.get(p.currency)?.rate ?? null, rates.get(p.currency)?.rateDate ?? null);
      const likes = p.observations.map(toLike);
      const competitors = compareWithCompetitors(p.sellPrice?.toString() ?? null, likes, fxMap);
      const priceChanges = detectPriceChanges(likes);
      const latestSupplier =
        likes.filter((o) => o.kind === 'SUPPLIER_PRICE').sort((a, b) => b.observedAt.localeCompare(a.observedAt) || b.id - a.id)[0] ?? null;
      return {
        product: serializeProduct(p),
        economics: econ,
        fx: p.currency === 'RUB' ? null : (rates.get(p.currency) ?? null),
        competitors,
        latestSupplierPrice: latestSupplier,
        priceChanges,
        observationCount: likes.length,
        assessment: assessProduct({
          isDemo: p.isDemo,
          purchasePrice: p.purchasePrice.toString(),
          currency: p.currency,
          sellPrice: p.sellPrice?.toString() ?? null,
          costs: {
            logisticsCost: p.logisticsCost?.toString() ?? null,
            dutyPct: p.dutyPct?.toString() ?? null,
            commissionPct: p.commissionPct?.toString() ?? null,
            adCost: p.adCost?.toString() ?? null,
            taxPct: p.taxPct?.toString() ?? null,
            otherCost: p.otherCost?.toString() ?? null,
          },
          economics: econ,
          fx: p.currency === 'RUB' ? null : (rates.get(p.currency) ?? null),
          competitors,
          observations: likes,
          priceChanges,
        }),
        flags: computeFlags({ isDemo: p.isDemo, economics: econ, competitors, priceChanges }),
      };
    });
  }

  private dashboardCache: { version: number; at: number; value: Awaited<ReturnType<AnalyticsService['computeDashboard']>> } | null = null;
  private dashboardInflight: Promise<unknown> | null = null;

  /** Агрегаты дашборда: кэш до 30 с и до первой записи; параллельные расчёты объединяются */
  async dashboard() {
    const c = this.dashboardCache;
    if (c && c.version === this.version.current && Date.now() - c.at < 30_000) return c.value;
    if (this.dashboardInflight) return (await this.dashboardInflight) as Awaited<ReturnType<AnalyticsService['computeDashboard']>>;
    const version = this.version.current;
    const job = this.computeDashboard().then((value) => {
      this.dashboardCache = { version, at: Date.now(), value };
      return value;
    });
    this.dashboardInflight = job.finally(() => {
      this.dashboardInflight = null;
    });
    return job;
  }

  /**
   * Итоги, категории и счётчики считаются агрегатами в PostgreSQL по тем же формулам, что и в коде;
   * для списка «требуют внимания» полный набор признаков считается только для небольшого числа кандидатов.
   */
  private async computeDashboard() {
    const margins = Prisma.sql`${fxCte()}, m AS (
      SELECT p."id", p."category"::text AS "category", p."isDemo", p."currency", (${MARGIN}) * 100 AS "margin",
        (p."sellPrice" IS NULL OR (p."currency" <> 'RUB' AND fx."rate" IS NULL)) AS "missing",
        ((p."logisticsCost" IS NULL)::int + (p."dutyPct" IS NULL)::int + (p."commissionPct" IS NULL)::int + (p."adCost" IS NULL)::int + (p."taxPct" IS NULL)::int + (p."otherCost" IS NULL)::int) AS "unknownCosts"
      FROM "Product" p LEFT JOIN fx ON fx."currency" = p."currency"
    )`;
    const [cats, totals, obsCount, candidates, rates, aiRuns, lastRun] = await Promise.all([
      this.prisma.$queryRaw<Array<{ category: Category; count: number; known: number; avg: Prisma.Decimal | null }>>(
        Prisma.sql`${margins} SELECT "category", count(*)::int AS "count", count("margin")::int AS "known", avg("margin") AS "avg" FROM m GROUP BY "category"`,
      ),
      this.prisma.$queryRaw<Array<{ total: number; demo: number; known: number; avg: Prisma.Decimal | null; neg: number; nomarket: number }>>(
        Prisma.sql`${margins} SELECT count(*)::int AS "total", (count(*) FILTER (WHERE m."isDemo"))::int AS "demo", count(m."margin")::int AS "known",
          avg(m."margin") AS "avg", (count(*) FILTER (WHERE m."margin" < 0))::int AS "neg",
          (count(*) FILTER (WHERE NOT EXISTS (
            SELECT 1 FROM "MarketObservation" o LEFT JOIN fx f2 ON f2."currency" = o."currency"
            WHERE o."productId" = m."id" AND o."kind" = 'COMPETITOR_PRICE' AND o."verified" AND (o."currency" = 'RUB' OR f2."rate" IS NOT NULL)
          )))::int AS "nomarket"
          FROM m`,
      ),
      this.prisma.marketObservation.count(),
      this.prisma.$queryRaw<Array<{ id: number }>>(
        Prisma.sql`${margins} SELECT m."id" FROM m
          WHERE m."margin" < 10 OR m."margin" IS NULL OR m."unknownCosts" > 0 OR m."missing"
          ORDER BY (m."margin" < 0) DESC NULLS LAST, m."missing" DESC, (m."margin" < 10) DESC NULLS LAST, m."unknownCosts" DESC, m."id" ASC
          LIMIT 40`,
      ),
      this.fx.listLatest(),
      this.prisma.analysisRun.count(),
      this.prisma.analysisRun.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true, status: true } }),
    ]);

    const byCategory = Object.entries(CATEGORY_LABELS).map(([category, label]) => {
      const row = cats.find((c) => c.category === category);
      return {
        category,
        label,
        count: row?.count ?? 0,
        avgMarginPct: row && row.avg !== null ? new Decimal(row.avg.toString()).toDecimalPlaces(2).toFixed(2) : null,
        withKnownMargin: row?.known ?? 0,
      };
    });
    const t = totals[0] ?? { total: 0, demo: 0, known: 0, avg: null, neg: 0, nomarket: 0 };

    const severityRank = { critical: 0, warning: 1, info: 2 } as const;
    const ctx = candidates.length ? await this.context(candidates.map((c) => c.id)) : [];
    const attention = ctx
      .map((c) => ({
        id: c.product.id,
        sku: c.product.sku,
        name: c.product.name,
        isDemo: c.product.isDemo,
        marginPct: c.economics.marginPct,
        approximate: c.economics.approximate,
        flags: c.flags.filter((f) => f.code !== 'DEMO_DATA' && f.severity !== 'info'),
      }))
      .filter((a) => a.flags.length > 0)
      .sort(
        (a, b) =>
          Math.min(...a.flags.map((f) => severityRank[f.severity])) - Math.min(...b.flags.map((f) => severityRank[f.severity])) ||
          b.flags.length - a.flags.length ||
          a.id - b.id,
      )
      .slice(0, 10);

    return {
      totals: {
        products: t.total,
        demoProducts: t.demo,
        withKnownMargin: t.known,
        avgMarginPct: t.avg !== null ? new Decimal(t.avg.toString()).toDecimalPlaces(2).toFixed(2) : null,
        withoutMarketData: t.nomarket,
        negativeMargin: t.neg,
        observations: obsCount,
      },
      byCategory,
      attention,
      fx: rates,
      ai: { runs: aiRuns, lastRunAt: lastRun?.createdAt.toISOString() ?? null },
    };
  }

  async assessment(id: number) {
    const [ctx] = await this.context([id]);
    if (!ctx) throw notFound('Товар');
    return ctx.assessment;
  }

  /** Сводка оценок по ассортименту: сначала то, что стоит рассматривать. Считается не более чем для 500 товаров. */
  async assessments(rawIds?: string) {
    const requested = rawIds
      ? [...new Set(rawIds.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 2_147_483_647))].slice(0, 100)
      : null;
    const total = requested ? requested.length : await this.prisma.product.count();
    const ids = requested ?? (await this.prisma.product.findMany({ select: { id: true }, orderBy: { id: 'asc' }, take: ASSESS_LIMIT })).map((p) => p.id);
    const ctx = ids.length ? await this.context(ids) : [];
    const items = ctx
      .map((c) => ({
        id: c.product.id,
        sku: c.product.sku,
        name: c.product.name,
        isDemo: c.product.isDemo,
        verdict: c.assessment.verdict,
        title: c.assessment.title,
        reason: c.assessment.reason,
        confidence: c.assessment.confidence,
        atMarketPrice: c.assessment.atMarketPrice,
      }))
      .sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || a.id - b.id);
    const counts: Partial<Record<Verdict, number>> = {};
    for (const i of items) counts[i.verdict] = (counts[i.verdict] ?? 0) + 1;
    return { total, evaluated: items.length, truncated: total > items.length, counts, items };
  }

  async compare(rawIds: unknown) {
    const ids = String(rawIds ?? '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    const unique = [...new Set(ids)];
    if (unique.length < 2 || unique.length > 8) throw badRequest('VALIDATION_ERROR', 'Для сравнения нужно от 2 до 8 товаров (параметр ids)');
    const ctx = await this.context(unique);
    if (ctx.length !== unique.length) throw notFound('Один из товаров');
    return unique.map((id) => ctx.find((c) => c.product.id === id)!);
  }
}
