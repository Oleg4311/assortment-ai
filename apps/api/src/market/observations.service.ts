import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import Decimal from 'decimal.js';
import { MarketObservation, ObservationKind, Prisma } from '@prisma/client';
import { z } from 'zod';
import { EARLIEST_DATE, isRealIsoDate } from '../common/dates';
import { CsvParseError, neutralizeFormula, normalizeDecimal, parseCsv } from '../common/csv';
import { AppError, badRequest, notFound } from '../common/errors';
import { CURRENCIES, decimalInput, parseWith } from '../common/zod';
import { ENV, type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { computeFlags } from '../analytics/flags';
import { EconomicsService } from '../finance/economics.service';
import { FxService } from './fx.service';
import {
  compareWithCompetitors,
  detectPriceChanges,
  type ObservationLike,
} from './market-analysis';

const today = () => new Date().toISOString().slice(0, 10);

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Формат даты: ГГГГ-ММ-ДД')
  .refine(isRealIsoDate, 'Такой даты нет в календаре')
  .refine((v) => v >= EARLIEST_DATE, `Дата не раньше ${EARLIEST_DATE}`)
  .refine((v) => v <= today(), 'Дата получения не может быть в будущем');

export const observationSchema = z.object({
  kind: z.enum(['SUPPLIER_PRICE', 'COMPETITOR_PRICE']),
  sourceName: z.string().trim().min(1).max(120),
  sourceUrl: z
    .string()
    .trim()
    .url('Нужна ссылка на источник')
    .refine((v) => /^https?:\/\//i.test(v), 'Допустимы только http(s)-ссылки'),
  price: decimalInput({ min: 0.0001 }),
  currency: z.enum(CURRENCIES),
  rawValue: z.string().trim().max(200).optional(),
  observedAt: isoDate,
  verified: z.boolean().default(false),
  note: z.string().trim().max(500).optional(),
});

export function toLike(o: MarketObservation): ObservationLike {
  return {
    id: o.id,
    kind: o.kind,
    sourceName: o.sourceName,
    sourceUrl: o.sourceUrl,
    price: o.price.toString(),
    currency: o.currency,
    observedAt: o.observedAt.toISOString().slice(0, 10),
    verified: o.verified,
    isDemo: o.isDemo,
  };
}

export function serializeObservation(o: MarketObservation) {
  return { ...toLike(o), verifiedAt: o.verifiedAt?.toISOString() ?? null, origin: o.origin, rawValue: o.rawValue, note: o.note, createdAt: o.createdAt.toISOString() };
}

export interface PriceListRowReport {
  row: number;
  sku?: string;
  message: string;
}

@Injectable()
export class ObservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fx: FxService,
    private readonly economics: EconomicsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async list(productId: number) {
    await this.assertProduct(productId);
    const rows = await this.prisma.marketObservation.findMany({
      where: { productId },
      orderBy: [{ observedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(serializeObservation);
  }

  async create(productId: number, body: unknown) {
    await this.assertProduct(productId);
    const data = parseWith(observationSchema, body);
    const row = await this.prisma.marketObservation.create({
      data: {
        productId,
        kind: data.kind as ObservationKind,
        sourceName: neutralizeFormula(data.sourceName).value,
        sourceUrl: data.sourceUrl,
        price: data.price,
        currency: data.currency,
        rawValue: neutralizeFormula(data.rawValue ?? data.price).value,
        observedAt: new Date(`${data.observedAt}T00:00:00.000Z`),
        verified: data.verified,
        verifiedAt: data.verified ? new Date() : null,
        note: data.note ? neutralizeFormula(data.note).value : null,
        origin: 'MANUAL',
      },
    });
    return serializeObservation(row);
  }

  /** Отметка пользователя «открыл ссылку и проверил цену» (или её снятие) */
  async setVerified(productId: number, id: number, body: unknown) {
    const { verified } = parseWith(z.object({ verified: z.boolean() }), body);
    const found = await this.prisma.marketObservation.findFirst({ where: { id, productId } });
    if (!found) throw notFound('Наблюдение');
    if (found.origin === 'DEMO') throw badRequest('DEMO_OBSERVATION', 'Демонстрационную запись нельзя отметить как проверенную');
    const row = await this.prisma.marketObservation.update({ where: { id }, data: { verified, verifiedAt: verified ? new Date() : null } });
    return serializeObservation(row);
  }

  async remove(productId: number, id: number): Promise<void> {
    const found = await this.prisma.marketObservation.findFirst({ where: { id, productId } });
    if (!found) throw notFound('Наблюдение');
    await this.prisma.marketObservation.delete({ where: { id } });
  }

  /** Сравнение со своей ценой, цены поставщиков и отслеживание изменений */
  async marketView(productId: number) {
    const product = await this.prisma.product.findUnique({ where: { id: productId } });
    if (!product) throw notFound('Товар');
    const [rows, rates] = await Promise.all([
      this.prisma.marketObservation.findMany({
        where: { productId },
        orderBy: [{ observedAt: 'asc' }, { id: 'asc' }],
      }),
      this.fx.latestRates(),
    ]);
    const likes = rows.map(toLike);
    const fxMap = new Map([...rates].map(([k, v]) => [k, v.rate]));
    const competitors = compareWithCompetitors(product.sellPrice?.toString() ?? null, likes, fxMap);
    const supplierObs = likes.filter((o) => o.kind === 'SUPPLIER_PRICE');
    const latestSupplier = [...supplierObs].sort((a, b) => b.observedAt.localeCompare(a.observedAt) || b.id - a.id)[0] ?? null;
    const priceChanges = detectPriceChanges(likes);
    const economics = this.economics.compute(product, rates.get(product.currency)?.rate ?? null, rates.get(product.currency)?.rateDate ?? null);
    return {
      productId,
      flags: computeFlags({ isDemo: product.isDemo, economics, competitors, priceChanges }),
      competitors,
      latestSupplierPrice: latestSupplier,
      priceChanges,
      /** Ряды для графика динамики цен: источник → точки */
      series: this.series(likes),
      observationCount: likes.length,
    };
  }

  private series(likes: ObservationLike[]) {
    const map = new Map<string, { kind: string; sourceName: string; currency: string; points: { date: string; price: string }[] }>();
    for (const o of likes) {
      if (o.kind === 'COMPETITOR_PRICE' && !o.verified) continue;
      const key = `${o.kind}|${o.sourceName}|${o.currency}`;
      const s = map.get(key) ?? { kind: o.kind, sourceName: o.sourceName, currency: o.currency, points: [] };
      s.points.push({ date: o.observedAt, price: o.price });
      map.set(key, s);
    }
    return [...map.values()];
  }

  /**
   * Загрузка прайс-листа поставщика (CSV): sku, price, currency, source_url, observed_at [, supplier, note].
   * dryRun=true — только проверка без записи.
   */
  async importPriceList(file: Express.Multer.File | undefined, dryRun: boolean) {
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
    const required = ['sku', 'price', 'currency', 'source_url', 'observed_at'];
    const missingCols = required.filter((c) => !parsed.headers.includes(c));
    if (missingCols.length) {
      throw badRequest('CSV_COLUMNS', `Нет обязательных колонок: ${missingCols.join(', ')}`);
    }
    const errors: PriceListRowReport[] = [];
    const warnings: PriceListRowReport[] = [];
    const sourceLabel = `Прайс-лист: ${neutralizeFormula(file.originalname.replace(/[^\w.\- а-яА-Я]/g, '_').slice(0, 80)).value}`;
    const skus = [...new Set(parsed.rows.map((r) => (r.sku ?? '').trim()).filter(Boolean))];
    const products = await this.prisma.product.findMany({ where: { sku: { in: skus } }, select: { id: true, sku: true } });
    const bySku = new Map(products.map((p) => [p.sku, p.id]));
    const toCreate: Prisma.MarketObservationCreateManyInput[] = [];

    parsed.rows.forEach((r, idx) => {
      const row = idx + 2;
      const sku = (r.sku ?? '').trim();
      const productId = bySku.get(sku);
      if (!sku) return void errors.push({ row, message: 'Пустой SKU' });
      if (!productId) return void warnings.push({ row, sku, message: 'SKU не найден в каталоге — строка пропущена' });
      const price = normalizeDecimal(r.price ?? '');
      if (!price || Number(price) <= 0) return void errors.push({ row, sku, message: 'Цена должна быть положительным числом' });
      const currency = (r.currency ?? '').trim().toUpperCase();
      if (!(CURRENCIES as readonly string[]).includes(currency)) {
        return void errors.push({ row, sku, message: `Неизвестная валюта «${r.currency}»` });
      }
      const url = (r.source_url ?? '').trim();
      if (!/^https?:\/\/\S+$/i.test(url)) return void errors.push({ row, sku, message: 'source_url должен быть http(s)-ссылкой' });
      const date = (r.observed_at ?? '').trim();
      if (!isRealIsoDate(date)) return void errors.push({ row, sku, message: 'observed_at: нужна настоящая дата в формате ГГГГ-ММ-ДД' });
      if (date < EARLIEST_DATE) return void errors.push({ row, sku, message: `observed_at раньше ${EARLIEST_DATE}` });
      if (date > today()) return void errors.push({ row, sku, message: 'observed_at в будущем' });
      const rawKind = (r.kind ?? '').trim().toLowerCase();
      if (rawKind && !['supplier', 'competitor'].includes(rawKind)) return void errors.push({ row, sku, message: 'kind: supplier или competitor' });
      const kind = rawKind === 'competitor' ? ('COMPETITOR_PRICE' as const) : ('SUPPLIER_PRICE' as const);
      const supplier = (r.supplier ?? '').trim();
      const label = supplier ? neutralizeFormula(supplier).value : sourceLabel;
      const note = (r.note ?? '').trim();
      toCreate.push({
        productId,
        kind,
        sourceName: label,
        sourceUrl: url,
        price,
        currency,
        rawValue: neutralizeFormula(`${r.price} ${r.currency}`.trim()).value,
        observedAt: new Date(`${date}T00:00:00.000Z`),
        verified: false, // прайс-лист — документ поставщика, а не проверка человеком
        origin: 'PRICE_LIST',
        note: note ? neutralizeFormula(note).value : null,
      });
    });

    // защита от дубликатов: внутри файла и относительно уже сохранённых наблюдений (повторная загрузка того же файла безопасна)
    const key = (o: Prisma.MarketObservationCreateManyInput) =>
      [o.kind, o.productId, o.sourceName, o.sourceUrl, (o.observedAt as Date).toISOString().slice(0, 10), o.currency, new Decimal(o.price as string).toFixed(4)].join('|');
    const existing = await this.prisma.marketObservation.findMany({
      where: { productId: { in: [...new Set(toCreate.map((o) => o.productId))] } },
      select: { kind: true, productId: true, sourceName: true, sourceUrl: true, observedAt: true, currency: true, price: true },
    });
    const seen = new Set(existing.map((o) => key({ ...o, price: o.price.toString() } as Prisma.MarketObservationCreateManyInput)));
    const fresh: Prisma.MarketObservationCreateManyInput[] = [];
    let duplicates = 0;
    for (const o of toCreate) {
      const k = key(o);
      if (seen.has(k)) duplicates += 1;
      else {
        seen.add(k);
        fresh.push(o);
      }
    }
    if (duplicates) warnings.push({ row: 0, message: `Пропущено дубликатов (уже загружено ранее или повтор в файле): ${duplicates}` });
    if (!dryRun && fresh.length > 0) {
      // всё или ничего: частично загруженный прайс-лист не сохраняется
      await this.prisma.$transaction([this.prisma.marketObservation.createMany({ data: fresh, skipDuplicates: true })]);
    }
    return {
      dryRun,
      totalRows: parsed.rows.length,
      accepted: fresh.length,
      duplicates,
      imported: dryRun ? 0 : fresh.length,
      errors,
      warnings,
    };
  }

  private async assertProduct(id: number): Promise<void> {
    const found = await this.prisma.product.findUnique({ where: { id }, select: { id: true } });
    if (!found) throw notFound('Товар');
  }
}
