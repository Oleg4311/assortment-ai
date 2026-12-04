import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ENV, type Env } from '../config/env';
import { Prisma } from '@prisma/client';
import { AnalyticsService } from '../analytics/analytics.service';
import { DataVersionService } from '../common/data-version';
import { buildAiInput, hashInput } from '../ai/facts';
import { CALC_VERSION } from '../finance/finance';
import { PrismaService } from '../prisma/prisma.service';
import { searchTextOf } from '../products/list-sql';
import { buildDemoSampleResult, DEMO_SAMPLE_MODEL } from './demo-sample';
import { DEMO_PRODUCTS, DEMO_SUPPLIERS } from './demo-data';

const dayOffset = (days: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
};

@Injectable()
export class DemoService implements OnApplicationBootstrap {
  private readonly logger = new Logger(DemoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly analytics: AnalyticsService,
    private readonly version: DataVersionService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Публичный деморежим показывает всё содержимое базы без входа — поэтому на базе владельца он не запускается */
  async onApplicationBootstrap(): Promise<void> {
    if (this.env.APP_MODE !== 'demo') return;
    const [products, observations, runs] = await Promise.all([
      this.prisma.product.count({ where: { isDemo: false } }),
      this.prisma.marketObservation.count({ where: { isDemo: false } }),
      this.prisma.analysisRun.count({ where: { model: { not: DEMO_SAMPLE_MODEL } } }),
    ]);
    if (products + observations + runs > 0) {
      throw new Error(
        `APP_MODE=demo не запущен: в базе есть данные владельца (товаров: ${products}, наблюдений: ${observations}, анализов: ${runs}). Укажите отдельную пустую базу или схему.`,
      );
    }
  }

  /** Сохранённый пример AI-анализа для демонстрации без платного API (создаётся один раз) */
  async ensureSampleAnalysis(): Promise<boolean> {
    const exists = await this.prisma.analysisRun.findFirst({ where: { model: DEMO_SAMPLE_MODEL }, select: { id: true } });
    if (exists) return false;
    const products = await this.prisma.product.findMany({ where: { sku: { in: ['DEMO-FDM-100', 'DEMO-PLA-1K'] } }, select: { id: true } });
    if (products.length === 0) return false;
    const ids = products.map((p) => p.id).sort((a, b) => a - b);
    const input = buildAiInput(await this.analytics.context(ids));
    const result = buildDemoSampleResult(input);
    await this.prisma.analysisRun.create({
      data: {
        productIds: ids,
        inputHash: hashInput(input, 'demo-sample', DEMO_SAMPLE_MODEL),
        input: input as unknown as Prisma.InputJsonValue,
        calcVersion: CALC_VERSION,
        promptVersion: 'demo-sample',
        model: DEMO_SAMPLE_MODEL,
        status: 'SUCCESS',
        result: result as unknown as Prisma.InputJsonValue,
        sources: input.sources as unknown as Prisma.InputJsonValue,
        durationMs: 0,
        attempts: 0,
      },
    });
    return true;
  }

  /** Идемпотентная загрузка: существующие SKU не затрагиваются */
  async load(): Promise<{ created: number; skipped: number }> {
    const supplierIds = new Map<string, number>();
    for (const name of DEMO_SUPPLIERS) {
      const s = await this.prisma.supplier.upsert({ where: { name }, create: { name, isDemo: true }, update: {} });
      supplierIds.set(name, s.id);
    }
    let created = 0;
    let skipped = 0;
    for (const d of DEMO_PRODUCTS) {
      const exists = await this.prisma.product.findUnique({ where: { sku: d.sku }, select: { id: true } });
      if (exists) {
        skipped++;
        continue;
      }
      const { competitors, supplier, ...rest } = d;
      const product = await this.prisma.product.create({
        data: { ...rest, brand: 'DEMO', searchText: searchTextOf({ ...rest, brand: 'DEMO' }), isDemo: true, supplierId: supplierIds.get(supplier) ?? null, notes: 'Демонстрационная запись: вымышленные данные' },
      });
      for (const [name, price, daysAgo] of competitors) {
        await this.prisma.marketObservation.create({
          data: {
            productId: product.id,
            kind: 'COMPETITOR_PRICE',
            sourceName: name,
            sourceUrl: `https://example.com/demo/${d.sku.toLowerCase()}`,
            price,
            currency: 'RUB',
            rawValue: `${price} ₽ (демо)`,
            observedAt: dayOffset(daysAgo),
            verified: true,
            origin: 'DEMO',
            isDemo: true,
            note: 'Демонстрационная запись, не реальная цена',
          },
        });
      }
      created++;
    }
    await this.ensureSampleAnalysis();
    this.version.bump();
    this.logger.log(`Демо-данные: создано ${created}, пропущено ${skipped}`);
    return { created, skipped };
  }

  /** Удаляет только демо-записи; пользовательские данные не затрагиваются */
  async remove(): Promise<{ products: number }> {
    const del = await this.prisma.product.deleteMany({ where: { isDemo: true } });
    await this.prisma.analysisRun.deleteMany({ where: { model: DEMO_SAMPLE_MODEL } });
    await this.prisma.supplier.deleteMany({ where: { isDemo: true, products: { none: {} } } });
    return { products: del.count };
  }
}
