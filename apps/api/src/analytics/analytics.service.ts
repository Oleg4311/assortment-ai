import { Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { badRequest, notFound } from '../common/errors';
import { EconomicsService } from '../finance/economics.service';
import { FxService } from '../market/fx.service';
import { compareWithCompetitors, detectPriceChanges } from '../market/market-analysis';
import { toLike } from '../market/observations.service';
import { PrismaService } from '../prisma/prisma.service';
import { CATEGORY_LABELS } from '../products/product.schema';
import { serializeProduct } from '../products/products.service';
import { computeFlags } from './flags';

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly economics: EconomicsService,
    private readonly fx: FxService,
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
        flags: computeFlags({ isDemo: p.isDemo, economics: econ, competitors, priceChanges }),
      };
    });
  }

  async dashboard() {
    const [ctx, rates, aiRuns, lastRun] = await Promise.all([
      this.context(),
      this.fx.listLatest(),
      this.prisma.analysisRun.count(),
      this.prisma.analysisRun.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true, status: true } }),
    ]);
    const byCategory = Object.entries(CATEGORY_LABELS).map(([category, label]) => {
      const items = ctx.filter((c) => c.product.category === category);
      const margins = items.map((c) => c.economics.marginPct).filter((m): m is string => m !== null).map((m) => new Decimal(m));
      return {
        category,
        label,
        count: items.length,
        avgMarginPct: margins.length ? Decimal.sum(...margins).div(margins.length).toDecimalPlaces(2).toFixed(2) : null,
        withKnownMargin: margins.length,
      };
    });
    const allMargins = ctx.map((c) => c.economics.marginPct).filter((m): m is string => m !== null).map((m) => new Decimal(m));
    const severityRank = { critical: 0, warning: 1, info: 2 } as const;
    const attention = ctx
      .map((c) => ({
        id: c.product.id,
        sku: c.product.sku,
        name: c.product.name,
        isDemo: c.product.isDemo,
        marginPct: c.economics.marginPct,
        flags: c.flags.filter((f) => f.code !== 'DEMO_DATA' && f.severity !== 'info'),
      }))
      .filter((a) => a.flags.length > 0)
      .sort(
        (a, b) =>
          Math.min(...a.flags.map((f) => severityRank[f.severity])) - Math.min(...b.flags.map((f) => severityRank[f.severity])) ||
          b.flags.length - a.flags.length,
      )
      .slice(0, 10);
    return {
      totals: {
        products: ctx.length,
        demoProducts: ctx.filter((c) => c.product.isDemo).length,
        withKnownMargin: allMargins.length,
        avgMarginPct: allMargins.length ? Decimal.sum(...allMargins).div(allMargins.length).toDecimalPlaces(2).toFixed(2) : null,
        withoutMarketData: ctx.filter((c) => c.competitors.offers.length === 0).length,
        negativeMargin: ctx.filter((c) => c.flags.some((f) => f.code === 'NEGATIVE_MARGIN')).length,
        observations: ctx.reduce((s, c) => s + c.observationCount, 0),
      },
      byCategory,
      attention,
      fx: rates,
      ai: { runs: aiRuns, lastRunAt: lastRun?.createdAt.toISOString() ?? null },
    };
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
