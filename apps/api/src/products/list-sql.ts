/**
 * Выборка страницы каталога на стороне PostgreSQL: фильтры, поиск, сортировка (в том числе по вычисляемой
 * маржинальности) и пагинация выполняются в SQL, в приложение попадает только одна страница.
 *
 * Формула в SQL повторяет finance.ts (расходы с неизвестными статьями считаются как 0, а результат
 * помечается приблизительным уже в коде). Согласованность порядка проверяется интеграционным тестом.
 */
import { Prisma } from '@prisma/client';
import { moscowToday } from '../common/dates';
import type { ListQuery } from './product.schema';

export function searchTextOf(p: { name: string; sku: string; brand: string; model: string }): string {
  return [p.name, p.sku, p.brand, p.model].join(' ').toLocaleLowerCase('ru');
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Курс «рублей за единицу» для строки каталога: 1 для RUB, иначе последний известный курс (NULL — неизвестен) */
export const RATE = Prisma.sql`CASE WHEN p."currency" = 'RUB' THEN 1 ELSE fx."rate" END`;

export const CONTRIBUTION = Prisma.sql`(
  p."sellPrice" - (
    p."purchasePrice" * (${RATE}) * (1 + COALESCE(p."dutyPct", 0) / 100) + COALESCE(p."logisticsCost", 0)
    + p."sellPrice" * (COALESCE(p."commissionPct", 0) + COALESCE(p."taxPct", 0)) / 100
    + COALESCE(p."adCost", 0) + COALESCE(p."otherCost", 0)
  )
)`;

export const MARGIN = Prisma.sql`(${CONTRIBUTION} / NULLIF(p."sellPrice", 0))`;

const ORDER_EXPR: Record<ListQuery['sort'], Prisma.Sql> = {
  name: Prisma.sql`p."name"`,
  sku: Prisma.sql`p."sku"`,
  brand: Prisma.sql`p."brand"`,
  category: Prisma.sql`p."category"::text`,
  purchasePrice: Prisma.sql`p."purchasePrice"`,
  sellPrice: Prisma.sql`p."sellPrice"`,
  createdAt: Prisma.sql`p."createdAt"`,
  marginPct: MARGIN,
  contributionPerUnit: CONTRIBUTION,
};

/** Действующий курс по каждой валюте — та же логика выбора, что и в FxService.latestRates */
export const fxCte = (today: string = moscowToday()) => Prisma.sql`WITH fx AS (
  SELECT DISTINCT ON ("currency") "currency", "rate" FROM "FxRate"
  ORDER BY "currency", ("rateDate" > ${today}::date) ASC,
    CASE WHEN "rateDate" <= ${today}::date THEN "rateDate" END DESC, "rateDate" ASC, "fetchedAt" DESC
)`;

function whereSql(q: ListQuery): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  if (q.category) parts.push(Prisma.sql`p."category" = ${q.category}::"Category"`);
  if (q.supplierId) parts.push(Prisma.sql`p."supplierId" = ${q.supplierId}`);
  if (q.currency) parts.push(Prisma.sql`p."currency" = ${q.currency}`);
  if (q.demo) parts.push(Prisma.sql`p."isDemo" = ${q.demo === 'true'}`);
  if (q.q) parts.push(Prisma.sql`p."searchText" LIKE ${`%${escapeLike(q.q.toLocaleLowerCase('ru'))}%`} ESCAPE '\\'`);
  return parts.length ? Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
}

export function pageIdsQuery(q: ListQuery): Prisma.Sql {
  const dir = q.order === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  // неизвестные значения всегда в конце, независимо от направления
  return Prisma.sql`${fxCte()}
    SELECT p."id" FROM "Product" p LEFT JOIN fx ON fx."currency" = p."currency"
    ${whereSql(q)}
    ORDER BY ${ORDER_EXPR[q.sort]} ${dir} NULLS LAST, p."id" ASC
    LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
}

export function countQuery(q: ListQuery): Prisma.Sql {
  return Prisma.sql`SELECT count(*)::int AS "total" FROM "Product" p ${whereSql(q)}`;
}
