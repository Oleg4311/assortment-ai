import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DEMO_PRODUCTS, DEMO_SUPPLIERS } from './demo-data';

const dayOffset = (days: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - days);
  return d;
};

@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);

  constructor(private readonly prisma: PrismaService) {}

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
        data: { ...rest, brand: 'DEMO', isDemo: true, supplierId: supplierIds.get(supplier) ?? null, notes: 'Демонстрационная запись: вымышленные данные' },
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
            isDemo: true,
            note: 'Демонстрационная запись, не реальная цена',
          },
        });
      }
      created++;
    }
    this.logger.log(`Демо-данные: создано ${created}, пропущено ${skipped}`);
    return { created, skipped };
  }

  /** Удаляет только демо-записи; пользовательские данные не затрагиваются */
  async remove(): Promise<{ products: number }> {
    const del = await this.prisma.product.deleteMany({ where: { isDemo: true } });
    await this.prisma.supplier.deleteMany({ where: { isDemo: true, products: { none: {} } } });
    return { products: del.count };
  }
}
