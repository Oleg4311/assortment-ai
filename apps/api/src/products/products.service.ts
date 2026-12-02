import { Injectable, OnModuleInit } from '@nestjs/common';
import { Product, Supplier } from '@prisma/client';
import { csvCell } from '../common/csv';
import { notFound } from '../common/errors';
import { z } from 'zod';
import { decimalInput, parseWith } from '../common/zod';
import { EconomicsService } from '../finance/economics.service';
import { calculateScenario } from '../finance/finance';
import { FxService } from '../market/fx.service';
import { PrismaService } from '../prisma/prisma.service';
import { countQuery, pageIdsQuery, searchTextOf } from './list-sql';
import { CATEGORY_LABELS, listQuerySchema, productInputSchema, productUpdateSchema } from './product.schema';

const scenarioSchema = z.object({
  units: z.coerce.number().int().min(0).max(10_000_000),
  fixedCosts: decimalInput({ min: 0 }).default('0'),
});

type Row = Product & { supplier: Supplier | null };

export function serializeProduct(p: Row) {
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    category: p.category,
    brand: p.brand,
    model: p.model,
    purchasePrice: p.purchasePrice.toString(),
    sellPrice: p.sellPrice?.toString() ?? null,
    currency: p.currency,
    supplier: p.supplier ? { id: p.supplier.id, name: p.supplier.name } : null,
    logisticsCost: p.logisticsCost?.toString() ?? null,
    dutyPct: p.dutyPct?.toString() ?? null,
    commissionPct: p.commissionPct?.toString() ?? null,
    adCost: p.adCost?.toString() ?? null,
    taxPct: p.taxPct?.toString() ?? null,
    otherCost: p.otherCost?.toString() ?? null,
    notes: p.notes,
    isDemo: p.isDemo,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

const pickDefined = (o: Partial<{ name: string; sku: string; brand: string; model: string }>) =>
  Object.fromEntries(Object.entries(o).filter(([k, v]) => ['name', 'sku', 'brand', 'model'].includes(k) && v !== undefined)) as Partial<{ name: string; sku: string; brand: string; model: string }>;

@Injectable()
export class ProductsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly economics: EconomicsService,
    private readonly fx: FxService,
  ) {}

  /** Заполняет поисковый текст для строк, созданных до миграции или напрямую в БД */
  async onModuleInit(): Promise<void> {
    for (;;) {
      const rows = await this.prisma.product.findMany({ where: { searchText: '' }, select: { id: true, name: true, sku: true, brand: true, model: true }, take: 1000 });
      if (rows.length === 0) return;
      await this.prisma.$transaction(rows.map((r) => this.prisma.product.update({ where: { id: r.id }, data: { searchText: searchTextOf(r) } })));
    }
  }

  async upsertSupplier(name: string | null | undefined, isDemo = false): Promise<number | null> {
    const clean = name?.trim();
    if (!clean) return null;
    const s = await this.prisma.supplier.upsert({
      where: { name: clean },
      create: { name: clean, isDemo },
      update: {},
    });
    return s.id;
  }

  async list(rawQuery: unknown) {
    const q = parseWith(listQuerySchema, rawQuery);
    // фильтры, поиск, сортировка и пагинация — в PostgreSQL; в память попадает одна страница
    const [idRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: number }>>(pageIdsQuery(q)),
      this.prisma.$queryRaw<Array<{ total: number }>>(countQuery(q)),
    ]);
    const ids = idRows.map((r) => r.id);
    const rows = await this.prisma.product.findMany({ where: { id: { in: ids } }, include: { supplier: true } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const ordered = ids.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => r !== undefined);
    const econ = await this.economics.computeMany(ordered);
    const total = countRows[0]?.total ?? 0;
    const items = ordered.map((p) => ({ ...serializeProduct(p), economics: econ.get(p.id)! }));
    return { items, total, page: q.page, pageSize: q.pageSize, pages: Math.max(1, Math.ceil(total / q.pageSize)) };
  }

  async get(id: number) {
    const p = await this.prisma.product.findUnique({ where: { id }, include: { supplier: true } });
    if (!p) throw notFound('Товар');
    const rates = await this.fx.latestRates();
    const fx = rates.get(p.currency) ?? null;
    return {
      ...serializeProduct(p),
      economics: this.economics.compute(p, fx?.rate ?? null, fx?.rateDate ?? null),
      fx: p.currency === 'RUB' ? null : fx,
    };
  }

  async create(body: unknown) {
    const data = parseWith(productInputSchema, body);
    const { supplierName, ...rest } = data;
    const supplierId = await this.upsertSupplier(supplierName);
    const p = await this.prisma.product.create({
      data: { ...rest, sellPrice: rest.sellPrice ?? null, notes: rest.notes ?? null, supplierId, searchText: searchTextOf(rest) },
      include: { supplier: true },
    });
    return serializeProduct(p);
  }

  async update(id: number, body: unknown) {
    const existing = await this.prisma.product.findUnique({ where: { id }, select: { name: true, sku: true, brand: true, model: true } });
    if (!existing) throw notFound('Товар');
    const data = parseWith(productUpdateSchema, body);
    const { supplierName, ...rest } = data;
    const supplierId = supplierName === undefined ? undefined : await this.upsertSupplier(supplierName);
    const p = await this.prisma.product.update({
      where: { id },
      data: { ...rest, ...(supplierId !== undefined ? { supplierId } : {}), searchText: searchTextOf({ ...existing, ...pickDefined(rest) }) },
      include: { supplier: true },
    });
    return serializeProduct(p);
  }

  async remove(id: number): Promise<void> {
    await this.ensure(id);
    await this.prisma.product.delete({ where: { id } });
  }

  async scenario(id: number, query: unknown) {
    const { units, fixedCosts } = parseWith(scenarioSchema, query);
    const product = await this.get(id);
    return { economics: product.economics, scenario: calculateScenario(product.economics, { units, fixedCosts }) };
  }

  async exportCsv(): Promise<string> {
    const rows = await this.prisma.product.findMany({ include: { supplier: true }, orderBy: { id: 'asc' } });
    const head = [
      'sku', 'name', 'category', 'brand', 'model', 'purchase_price', 'sell_price', 'currency', 'supplier',
      'logistics', 'duty_pct', 'commission_pct', 'ad_cost', 'tax_pct', 'other_cost',
    ];
    const lines = rows.map((p) =>
      [
        p.sku, p.name, p.category, p.brand, p.model, p.purchasePrice.toString(), p.sellPrice?.toString() ?? '',
        p.currency, p.supplier?.name ?? '', p.logisticsCost?.toString() ?? '', p.dutyPct?.toString() ?? '',
        p.commissionPct?.toString() ?? '', p.adCost?.toString() ?? '', p.taxPct?.toString() ?? '', p.otherCost?.toString() ?? '',
      ].map(csvCell).join(','),
    );
    return [head.join(','), ...lines].join('\r\n') + '\r\n';
  }

  async categories() {
    return Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ value, label }));
  }

  private async ensure(id: number): Promise<void> {
    const found = await this.prisma.product.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw notFound('Товар');
  }
}
