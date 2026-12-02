import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { CsvParseError, neutralizeFormula, normalizeDecimal, parseCsv } from '../common/csv';
import { AppError, badRequest } from '../common/errors';
import { CURRENCIES } from '../common/zod';
import { ENV, type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { CATEGORIES } from './product.schema';
import { ProductsService } from './products.service';

export interface RowIssue {
  row: number;
  sku?: string;
  field?: string;
  message: string;
}

const CATEGORY_ALIASES: Record<string, (typeof CATEGORIES)[number]> = {
  printer: 'PRINTER', принтер: 'PRINTER', '3d-принтеры': 'PRINTER',
  filament: 'FILAMENT', филамент: 'FILAMENT', пластик: 'FILAMENT', 'пластик/филамент': 'FILAMENT',
  parts: 'PARTS', запчасти: 'PARTS', комплектующие: 'PARTS',
  consumables: 'CONSUMABLES', расходники: 'CONSUMABLES', 'расходные материалы': 'CONSUMABLES',
};

const REQUIRED = ['sku', 'name', 'category', 'brand', 'model', 'purchase_price'];
const TEXT_FIELDS = ['sku', 'name', 'brand', 'model', 'supplier', 'notes'] as const;

function describeError(e: unknown): string {
  if (e instanceof AppError) {
    const details = e.details;
    if (Array.isArray(details)) {
      return details.map((d: { field?: string; message?: string }) => `${d.field ?? ''}: ${d.message ?? ''}`).join('; ');
    }
    return e.message;
  }
  return 'Ошибка сохранения';
}

@Injectable()
export class CsvImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Импорт товаров из CSV. Колонки: sku, name, category, brand, model, purchase_price, sell_price,
   * currency, supplier, logistics, duty_pct, commission_pct, ad_cost, tax_pct, other_cost, notes.
   * Существующие SKU обновляются. dryRun=true — только проверка.
   */
  async import(file: Express.Multer.File | undefined, dryRun: boolean) {
    if (!file) throw badRequest('FILE_REQUIRED', 'Приложите CSV-файл в поле file');
    if (file.size > this.env.CSV_MAX_BYTES) {
      throw new AppError(HttpStatus.PAYLOAD_TOO_LARGE, 'PAYLOAD_TOO_LARGE', 'Файл слишком большой');
    }
    let parsed;
    try {
      parsed = parseCsv(file.buffer);
    } catch (e) {
      if (e instanceof CsvParseError) throw badRequest('CSV_INVALID', e.message);
      throw e;
    }
    const missingCols = REQUIRED.filter((c) => !parsed.headers.includes(c));
    if (missingCols.length) throw badRequest('CSV_COLUMNS', `Нет обязательных колонок: ${missingCols.join(', ')}`);
    if (parsed.rows.length > 5000) throw badRequest('CSV_TOO_MANY_ROWS', 'Не более 5000 строк за один импорт');

    const errors: RowIssue[] = [];
    const warnings: RowIssue[] = [];
    type Ready = Record<string, unknown> & { sku: string };
    const ready: Array<{ row: number; data: Ready }> = [];
    const seen = new Map<string, number>();

    parsed.rows.forEach((raw, idx) => {
      const row = idx + 2;
      const rowErrors: RowIssue[] = [];
      const get = (k: string): string => (raw[k] ?? '').trim();
      const sku = get('sku');
      const fail = (field: string, message: string) => rowErrors.push({ row, sku: sku || undefined, field, message });

      const text: Record<string, string> = {};
      for (const f of TEXT_FIELDS) {
        const n = neutralizeFormula(get(f));
        text[f] = n.value;
        if (n.changed) warnings.push({ row, sku, field: f, message: 'Значение начиналось с =, +, - или @: добавлен апостроф (защита от формул)' });
      }
      if (!sku) fail('sku', 'Пустой SKU');
      else if (seen.has(sku)) fail('sku', `Дубликат SKU (первая строка: ${seen.get(sku)})`);
      else seen.set(sku, row);
      for (const f of ['name', 'brand', 'model'] as const) if (!text[f]) fail(f, 'Обязательное поле');

      const catRaw = get('category');
      const finalCategory =
        CATEGORY_ALIASES[catRaw.toLowerCase()] ??
        ((CATEGORIES as readonly string[]).includes(catRaw.toUpperCase()) ? (catRaw.toUpperCase() as (typeof CATEGORIES)[number]) : undefined);
      if (!finalCategory) fail('category', `Неизвестная категория «${get('category')}»`);

      const currency = (get('currency') || 'RUB').toUpperCase();
      if (!(CURRENCIES as readonly string[]).includes(currency)) fail('currency', `Неизвестная валюта «${get('currency')}»`);

      const num = (field: string, col: string, opts: { required?: boolean; max?: number; positive?: boolean } = {}): string | undefined => {
        const v = get(col);
        if (!v) {
          if (opts.required) fail(field, 'Обязательное поле');
          return undefined;
        }
        const n = normalizeDecimal(v);
        if (n === null) {
          fail(field, `«${v}» — не неотрицательное число`);
          return undefined;
        }
        if (opts.positive && Number(n) <= 0) fail(field, 'Должно быть больше нуля');
        if (opts.max !== undefined && Number(n) > opts.max) fail(field, `Не больше ${opts.max}`);
        return n;
      };
      const purchasePrice = num('purchase_price', 'purchase_price', { required: true, positive: true });
      const sellPrice = num('sell_price', 'sell_price');
      const logisticsCost = num('logistics', 'logistics');
      const dutyPct = num('duty_pct', 'duty_pct', { max: 100 });
      const commissionPct = num('commission_pct', 'commission_pct', { max: 100 });
      const adCost = num('ad_cost', 'ad_cost');
      const taxPct = num('tax_pct', 'tax_pct', { max: 100 });
      const otherCost = num('other_cost', 'other_cost');

      if (rowErrors.length) {
        errors.push(...rowErrors);
        return;
      }
      const unknownCols = ([['logistics', logisticsCost], ['duty_pct', dutyPct], ['commission_pct', commissionPct], ['ad_cost', adCost], ['tax_pct', taxPct], ['other_cost', otherCost]] as const).filter(([, v]) => v === undefined).map(([k]) => k);
      if (unknownCols.length) warnings.push({ row, sku, message: `Неизвестные статьи расходов (${unknownCols.join(', ')}) не приравниваются к нулю: расчёт будет приблизительным` });
      if (sellPrice === undefined) warnings.push({ row, sku, field: 'sell_price', message: 'Цена продажи не задана — маржинальность будет неизвестна' });
      else if (currency === 'RUB' && Number(sellPrice) < Number(purchasePrice)) {
        warnings.push({ row, sku, field: 'sell_price', message: 'Цена продажи ниже закупочной' });
      }
      if (Number(commissionPct ?? 0) + Number(taxPct ?? 0) >= 100) {
        warnings.push({ row, sku, message: 'Комиссия и налог в сумме ≥ 100% цены: цена безубыточности не определена' });
      }
      ready.push({
        row,
        data: {
          sku: text.sku,
          name: text.name,
          category: finalCategory,
          brand: text.brand,
          model: text.model,
          purchasePrice,
          sellPrice: sellPrice ?? null,
          currency,
          supplierName: text.supplier || null,
          // пустая ячейка = «неизвестно» (null), а не 0
          logisticsCost: logisticsCost ?? null, dutyPct: dutyPct ?? null, commissionPct: commissionPct ?? null,
          adCost: adCost ?? null, taxPct: taxPct ?? null, otherCost: otherCost ?? null,
          notes: text.notes || null,
        },
      });
    });

    const existing = await this.prisma.product.findMany({
      where: { sku: { in: ready.map((r) => r.data.sku) } },
      select: { sku: true, id: true },
    });
    const existingMap = new Map(existing.map((e) => [e.sku, e.id]));
    let created = 0;
    let updated = 0;
    if (!dryRun) {
      for (const { row, data } of ready) {
        try {
          const id = existingMap.get(data.sku);
          if (id) {
            await this.products.update(id, data);
            updated++;
          } else {
            await this.products.create(data);
            created++;
          }
        } catch (e) {
          errors.push({ row, sku: data.sku, message: describeError(e) });
        }
      }
    }
    return {
      dryRun,
      totalRows: parsed.rows.length,
      validRows: ready.length,
      willCreate: ready.filter((r) => !existingMap.has(r.data.sku)).length,
      willUpdate: ready.filter((r) => existingMap.has(r.data.sku)).length,
      created,
      updated,
      errors,
      warnings,
    };
  }
}
