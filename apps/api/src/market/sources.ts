/**
 * Расширяемая архитектура источников рыночных данных.
 *
 * Каждый источник описывается дескриптором и (для источников цен) реализует
 * PriceObservationProvider. Новые источники — маркетплейсы, API поставщиков,
 * внутренняя учётная система — подключаются реализацией интерфейса и
 * регистрацией в MarketSourceRegistry; остальная система (сравнение цен,
 * история изменений, AI-анализ) работает с единым форматом RawObservation.
 *
 * Принцип: только легальные источники — публичные API, официальные выгрузки,
 * файлы поставщиков и данные, введённые и проверенные человеком.
 * Обход CAPTCHA/антибот-защиты и неофициальные API не используются.
 */
import type { ObservationKind } from '@prisma/client';

export type SourceStatus = 'active' | 'planned';

export interface MarketSourceDescriptor {
  id: string;
  name: string;
  kind: 'fx' | 'supplier_price_list' | 'competitor_manual' | 'marketplace' | 'internal';
  status: SourceStatus;
  description: string;
  /** Откуда берутся данные и на каком основании их можно использовать */
  provenance: string;
}

/** Единый внутренний формат наблюдения цены, не зависящий от источника */
export interface RawObservation {
  sku: string;
  kind: ObservationKind;
  sourceName: string;
  sourceUrl: string;
  price: string;
  currency: string;
  rawValue: string;
  observedAt: string;
  verified: boolean;
  note?: string;
}

export interface PriceObservationProvider {
  readonly descriptor: MarketSourceDescriptor;
}

export class MarketSourceRegistry {
  private readonly items = new Map<string, MarketSourceDescriptor>();

  register(descriptor: MarketSourceDescriptor): this {
    if (this.items.has(descriptor.id)) throw new Error(`Источник ${descriptor.id} уже зарегистрирован`);
    this.items.set(descriptor.id, descriptor);
    return this;
  }

  list(): MarketSourceDescriptor[] {
    return [...this.items.values()];
  }
}

export function buildDefaultRegistry(): MarketSourceRegistry {
  return new MarketSourceRegistry()
    .register({
      id: 'cbr-fx',
      name: 'Курсы валют ЦБ РФ',
      kind: 'fx',
      status: 'active',
      description: 'Официальные курсы USD, EUR, CNY к рублю. Основной источник cbr.ru, резервный — публичное JSON-зеркало.',
      provenance: 'Публичные ежедневные курсы Банка России; дата и источник сохраняются с каждым курсом.',
    })
    .register({
      id: 'supplier-price-list',
      name: 'Прайс-листы поставщиков (CSV)',
      kind: 'supplier_price_list',
      status: 'active',
      description: 'Загрузка CSV-файла поставщика: SKU, цена, валюта, ссылка на источник, дата.',
      provenance: 'Файл, предоставленный поставщиком или выгруженный из его личного кабинета пользователем.',
    })
    .register({
      id: 'competitor-manual',
      name: 'Цены конкурентов (ручной ввод с проверкой)',
      kind: 'competitor_manual',
      status: 'active',
      description: 'Цена конкурента с обязательной ссылкой на страницу, датой получения и отметкой «проверено».',
      provenance: 'Человек открыл страницу по ссылке и зафиксировал цену. В расчётах участвуют только проверенные записи.',
    })
    .register({
      id: 'marketplace-api',
      name: 'API маркетплейсов',
      kind: 'marketplace',
      status: 'planned',
      description: 'Не реализовано. Официальные API маркетплейсов требуют ключей продавца; подключаются реализацией PriceObservationProvider.',
      provenance: 'Только официальные API с авторизацией владельца аккаунта.',
    })
    .register({
      id: 'internal-erp',
      name: 'Внутренние системы компании (ERP/1С)',
      kind: 'internal',
      status: 'planned',
      description: 'Не реализовано. Точка расширения для выгрузки закупочных цен и остатков.',
      provenance: 'Данные самой компании.',
    });
}
