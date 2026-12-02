import { z } from 'zod';
import type { AiInput } from './facts';

export const VERDICTS = ['STUDY', 'TEST_SMALL_BATCH', 'REPRICE', 'REJECT'] as const;
export type Verdict = (typeof VERDICTS)[number];

const claim = z.object({
  text: z.string().trim().min(3).max(600),
  /** Ключи фактов из входных данных, на которые опирается утверждение */
  evidence: z.array(z.string().min(1)).min(1).max(8),
});

export const aiOutputSchema = z.object({
  summary: z.string().trim().min(3).max(1500),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        verdict: z.enum(VERDICTS),
        confidence: z.enum(['low', 'medium', 'high']),
        rationale: z.string().trim().min(3).max(1500),
        advantages: z.array(claim).max(6),
        risks: z.array(claim).max(6),
        dataGaps: z.array(z.string().trim().min(1).max(300)).max(8),
        nextActions: z.array(z.string().trim().min(1).max(300)).min(1).max(5),
      }),
    )
    .min(1),
  comparison: z.string().trim().max(2000).nullable(),
});

export type AiOutput = z.infer<typeof aiOutputSchema>;
export type AiResult = AiOutput & { guards: string[] };

export class OutputValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join('; '));
  }
}

/** Схема + смысловая проверка: товары и ссылки на факты должны существовать во входных данных */
export function validateOutput(raw: unknown, input: AiInput): AiOutput {
  const parsed = aiOutputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new OutputValidationError(parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.')}: ${i.message}`));
  }
  const out = parsed.data;
  const problems: string[] = [];
  const expected = new Set(input.products.map((p) => p.productId));
  const seen = new Set<number>();
  for (const item of out.items) {
    if (!expected.has(item.productId)) problems.push(`productId ${item.productId} не запрашивался`);
    if (seen.has(item.productId)) problems.push(`productId ${item.productId} повторяется`);
    seen.add(item.productId);
    for (const c of [...item.advantages, ...item.risks]) {
      for (const key of c.evidence) {
        if (!(key in input.facts)) problems.push(`evidence «${key}» отсутствует среди фактов`);
        else if (!key.startsWith(`p${item.productId}.`)) problems.push(`evidence «${key}» относится к другому товару`);
      }
    }
  }
  for (const id of expected) if (!seen.has(id)) problems.push(`нет анализа для productId ${id}`);
  if (problems.length) throw new OutputValidationError(problems.slice(0, 10));
  return out;
}

/**
 * Программные ограничители поверх ответа модели: рекомендация не может противоречить
 * рассчитанным фактам. Любое изменение фиксируется в `guards`.
 */
export function applyGuards(out: AiOutput, input: AiInput): AiResult {
  const guards: string[] = [];
  const items = out.items.map((item) => {
    const facts = input.facts;
    const margin = facts[`p${item.productId}.marginPct`];
    const next = { ...item };
    if (margin === undefined) {
      if (next.confidence !== 'low') {
        guards.push(`Товар ${item.productId}: маржинальность неизвестна — уверенность снижена до «низкая»`);
        next.confidence = 'low';
      }
      if (next.verdict === 'TEST_SMALL_BATCH') {
        guards.push(`Товар ${item.productId}: без известной маржинальности тестовая закупка не рекомендуется — «изучить»`);
        next.verdict = 'STUDY';
      }
    } else if (Number.parseFloat(margin) < 0 && next.verdict === 'TEST_SMALL_BATCH') {
      guards.push(`Товар ${item.productId}: отрицательный маржинальный доход — «тестовая закупка» заменена на «пересмотреть цену»`);
      next.verdict = 'REPRICE';
    }
    if (facts[`p${item.productId}.economicsApproximate`] !== undefined) {
      if (next.confidence === 'high') {
        guards.push(`Товар ${item.productId}: расходы известны не полностью — уверенность снижена до «средняя»`);
        next.confidence = 'medium';
      }
      if (next.verdict === 'TEST_SMALL_BATCH') {
        guards.push(`Товар ${item.productId}: экономика приблизительная (неизвестны статьи расходов) — «тестовая закупка» заменена на «изучить»`);
        next.verdict = 'STUDY';
      }
    }
    if (facts[`p${item.productId}.isDemo`] !== undefined && next.confidence === 'high') {
      guards.push(`Товар ${item.productId}: демонстрационные данные — уверенность снижена до «средняя»`);
      next.confidence = 'medium';
    }
    return next;
  });
  return { ...out, items, guards };
}
