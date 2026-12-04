import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { isRealIsoDate, moscowToday } from '../common/dates';
import { AppError } from '../common/errors';
import { CURRENCIES, decimalInput, parseWith } from '../common/zod';
import { ENV, type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { parseCbrJson, parseCbrXml, type ParsedRates } from './cbr';

export interface FxInfo {
  currency: string;
  rate: string;
  rateDate: string;
  source: string;
  sourceUrl: string | null;
}

const FOREIGN = CURRENCIES.filter((c) => c !== 'RUB');

export const manualFxSchema = z.object({
  currency: z.enum(FOREIGN as [string, ...string[]]),
  rate: decimalInput({ min: 0.0001 }),
  rateDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

@Injectable()
export class FxService {
  private readonly logger = new Logger(FxService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Самый свежий курс по каждой валюте (по дате курса, затем по времени загрузки) */
  async latestRates(): Promise<Map<string, FxInfo>> {
    const rows = await this.prisma.fxRate.findMany({ orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }] });
    // действующий курс: самый свежий с датой не позже сегодняшней; будущий — только если другого нет
    const today = moscowToday();
    const effective = [...rows.filter((r) => r.rateDate.toISOString().slice(0, 10) <= today), ...rows.filter((r) => r.rateDate.toISOString().slice(0, 10) > today).reverse()];
    const map = new Map<string, FxInfo>();
    for (const r of effective) {
      if (map.has(r.currency)) continue;
      map.set(r.currency, {
        currency: r.currency,
        rate: r.rate.toString(),
        rateDate: r.rateDate.toISOString().slice(0, 10),
        source: r.source,
        sourceUrl: r.sourceUrl,
      });
    }
    return map;
  }

  async listLatest(): Promise<FxInfo[]> {
    return [...(await this.latestRates()).values()].sort((a, b) => a.currency.localeCompare(b.currency));
  }

  async history(currency: string, limit = 60): Promise<FxInfo[]> {
    const rows = await this.prisma.fxRate.findMany({
      where: { currency },
      orderBy: [{ rateDate: 'desc' }, { fetchedAt: 'desc' }],
      take: limit,
    });
    return rows.map((r) => ({
      currency: r.currency,
      rate: r.rate.toString(),
      rateDate: r.rateDate.toISOString().slice(0, 10),
      source: r.source,
      sourceUrl: r.sourceUrl,
    }));
  }

  private async fetchText(url: string, encoding: string): Promise<string> {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'assortment-ai/1.0' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new TextDecoder(encoding).decode(await res.arrayBuffer());
  }

  /** Адрес cbr.ru с явной датой: без неё сервис отдаёт последний объявленный курс, часто уже завтрашний */
  private cbrUrlForToday(): string {
    const [y, m, d] = moscowToday().split('-');
    return `${this.env.CBR_URL}${this.env.CBR_URL.includes('?') ? '&' : '?'}date_req=${d}/${m}/${y}`;
  }

  /** Загрузка официальных курсов ЦБ РФ: основной источник — cbr.ru, резервный — публичное JSON-зеркало */
  async syncFromCbr(): Promise<{ source: string; sourceUrl: string; date: string; rates: Record<string, string> }> {
    const attempts: Array<{ name: string; url: string; run: () => Promise<ParsedRates> }> = [
      {
        name: 'ЦБ РФ (cbr.ru)',
        url: this.cbrUrlForToday(),
        run: async () => parseCbrXml(await this.fetchText(this.cbrUrlForToday(), 'windows-1251'), FOREIGN),
      },
      {
        name: 'ЦБ РФ (зеркало cbr-xml-daily.ru)',
        url: this.env.CBR_FALLBACK_URL,
        run: async () => parseCbrJson(await this.fetchText(this.env.CBR_FALLBACK_URL, 'utf-8'), FOREIGN),
      },
    ];
    const errors: string[] = [];
    for (const a of attempts) {
      try {
        const parsed = await a.run();
        await this.store(parsed, a.name, a.url);
        return { source: a.name, sourceUrl: a.url, date: parsed.date, rates: parsed.rates };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        this.logger.warn(`Источник курсов «${a.name}» недоступен: ${msg}`);
        errors.push(`${a.name}: ${msg}`);
      }
    }
    throw new AppError(
      HttpStatus.BAD_GATEWAY,
      'FX_SOURCE_UNAVAILABLE',
      'Не удалось получить курсы ЦБ РФ. Курсы можно ввести вручную.',
      errors,
    );
  }

  private async store(parsed: ParsedRates, source: string, sourceUrl: string): Promise<void> {
    const rateDate = new Date(`${parsed.date}T00:00:00.000Z`);
    for (const [currency, rate] of Object.entries(parsed.rates)) {
      await this.prisma.fxRate.upsert({
        where: { currency_rateDate_source: { currency, rateDate, source } },
        create: { currency, rate, rateDate, source, sourceUrl },
        update: { rate, sourceUrl, fetchedAt: new Date() },
      });
    }
  }

  async setManual(body: unknown): Promise<FxInfo> {
    const data = parseWith(manualFxSchema, body);
    const date = data.rateDate ?? moscowToday();
    if (!isRealIsoDate(date)) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Такой даты нет в календаре');
    }
    if (date > moscowToday()) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Дата курса не может быть в будущем');
    }
    const rateDate = new Date(`${date}T00:00:00.000Z`);
    const source = 'Ручной ввод';
    const row = await this.prisma.fxRate.upsert({
      where: { currency_rateDate_source: { currency: data.currency, rateDate, source } },
      create: { currency: data.currency, rate: data.rate, rateDate, source },
      update: { rate: data.rate, fetchedAt: new Date() },
    });
    return {
      currency: row.currency,
      rate: row.rate.toString(),
      rateDate: date,
      source,
      sourceUrl: null,
    };
  }
}
