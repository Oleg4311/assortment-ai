import { Injectable } from '@nestjs/common';
import { Prisma, Product, Supplier } from '@prisma/client';
import Decimal from 'decimal.js';
import { csvCell } from '../common/csv';
import { notFound } from '../common/errors';
import { z } from 'zod';
import { decimalInput, parseWith } from '../common/zod';
import { EconomicsService } from '../finance/economics.service';
import { calculateScenario } from '../finance/finance';
import { FxService } from '../market/fx.service';
import { PrismaService } from '../prisma/prisma.service';
import { CATEGORY_LABELS, ListQuery, listQuerySchema, productInputSchema, productUpdateSchema } from './product.schema';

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

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly economics: EconomicsService,
    private readonly fx: FxService,
  ) {}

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

  private where(q: ListQuery): Prisma.ProductWhereInput {
    const and: Prisma.ProductWhereInput[] = [];
    if (q.category) and.push({ category: q.category });
    if (q.supplierId) and.push({ supplierId: q.supplierId });
    if (q.currency) and.push({ currency: q.currency });
    if (q.demo) and.push({ isDemo: q.demo === 'true' });
    return and.length ? { AND: and } : {};
  }

  async list(rawQuery: unknown) {
    const q = parseWith(listQuerySchema, rawQuery);
    let rows = await this.prisma.product.findMany({ where: this.where(q), include: { supplier: true } });
    if (q.q) {
      // Поиск выполняется в приложении: регистронезависимость кириллицы не зависит от локали БД
      const needle = q.q.toLocaleLowerCase('ru');
      rows = rows.filter((p) => [p.name, p.sku, p.brand, p.model].some((f) => f.toLocaleLowerCase('ru').includes(needle)));
    }
    const econ = await this.economics.computeMany(rows);
    const dir = q.order === 'asc' ? 1 : -1;
    const cmpNum = (a: string | null, b: string | null): number => {
      // неизвестные значения всегда в конце, независимо от направления
      if (a === null && b === null) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return new Decimal(a).comparedTo(b) * dir;
    };
    const sorted = [...rows].sort((a, b) => {
      const ea = econ.get(a.id)!;
      const eb = econ.get(b.id)!;
      switch (q.sort) {
        case 'marginPct':
          return cmpNum(ea.marginPct, eb.marginPct) || a.id - b.id;
        case 'contributionPerUnit':
          return cmpNum(ea.contributionPerUnit, eb.contributionPerUnit) || a.id - b.id;
        case 'purchasePrice':
          return cmpNum(a.purchasePrice.toString(), b.purchasePrice.toString()) || a.id - b.id;
        case 'sellPrice':
          return cmpNum(a.sellPrice?.toString() ?? null, b.sellPrice?.toString() ?? null) || a.id - b.id;
        case 'createdAt':
          return (a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id) * dir;
        default:
          return String(a[q.sort]).localeCompare(String(b[q.sort]), 'ru') * dir || a.id - b.id;
      }
    });
    const total = sorted.length;
    const items = sorted.slice((q.page - 1) * q.pageSize, q.page * q.pageSize).map((p) => ({
      ...serializeProduct(p),
      economics: econ.get(p.id)!,
    }));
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
      data: { ...rest, sellPrice: rest.sellPrice ?? null, notes: rest.notes ?? null, supplierId },
      include: { supplier: true },
    });
    return serializeProduct(p);
  }

  async update(id: number, body: unknown) {
    await this.ensure(id);
    const data = parseWith(productUpdateSchema, body);
    const { supplierName, ...rest } = data;
    const supplierId = supplierName === undefined ? undefined : await this.upsertSupplier(supplierName);
    const p = await this.prisma.product.update({
      where: { id },
      data: { ...rest, ...(supplierId !== undefined ? { supplierId } : {}) },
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
