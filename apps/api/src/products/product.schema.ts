import { z } from 'zod';
import { CURRENCIES, decimalInput } from '../common/zod';

export const CATEGORIES = ['PRINTER', 'FILAMENT', 'PARTS', 'CONSUMABLES'] as const;
export const CATEGORY_LABELS: Record<(typeof CATEGORIES)[number], string> = {
  PRINTER: '3D-принтеры',
  FILAMENT: 'Пластик/филамент',
  PARTS: 'Запчасти',
  CONSUMABLES: 'Расходные материалы',
};

const text = (max: number) => z.string().trim().min(1, 'Обязательное поле').max(max);
const pctField = decimalInput({ min: 0, max: 100 });
const moneyField = decimalInput({ min: 0 });

export const productInputSchema = z.object({
  sku: text(64).regex(/^[\w.\-/]+$/, 'SKU: латиница, цифры, . - _ /'),
  name: text(200),
  category: z.enum(CATEGORIES),
  brand: text(100),
  model: text(100),
  purchasePrice: decimalInput({ min: 0.0001 }),
  sellPrice: moneyField.nullable().optional(),
  currency: z.enum(CURRENCIES).default('RUB'),
  supplierName: z.string().trim().max(120).nullable().optional(),
  logisticsCost: moneyField.nullable().optional(),
  dutyPct: pctField.nullable().optional(),
  commissionPct: pctField.nullable().optional(),
  adCost: moneyField.nullable().optional(),
  taxPct: pctField.nullable().optional(),
  otherCost: moneyField.nullable().optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

export type ProductInput = z.infer<typeof productInputSchema>;
export const productUpdateSchema = productInputSchema.partial();

export const SORT_FIELDS = [
  'name',
  'sku',
  'brand',
  'category',
  'purchasePrice',
  'sellPrice',
  'createdAt',
  'marginPct',
  'contributionPerUnit',
] as const;

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  supplierId: z.coerce.number().int().positive().optional(),
  currency: z.enum(CURRENCIES).optional(),
  demo: z.enum(['true', 'false']).optional(),
  sort: z.enum(SORT_FIELDS).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListQuery = z.infer<typeof listQuerySchema>;
