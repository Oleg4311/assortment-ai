import { z } from 'zod';
import { BLOCKING_VERDICTS, type Verdict as RuleVerdict } from '../analytics/assessment';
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
export type AiResult = AiOutput & { guards: string[]; unverifiedNumbers: string[] };

const text = { type: 'string' } as const;
const textList = { type: 'array', items: text } as const;
const claimJson = { type: 'object', additionalProperties: false, required: ['text', 'evidence'], properties: { text, evidence: textList } } as const;

/** Схема для Structured Outputs (strict). Ограничения длины и количества проверяет сервер (aiOutputSchema). */
export const OUTPUT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'items', 'comparison'],
  properties: {
    summary: text,
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['productId', 'verdict', 'confidence', 'rationale', 'advantages', 'risks', 'dataGaps', 'nextActions'],
        properties: {
          productId: { type: 'integer' },
          verdict: { type: 'string', enum: VERDICTS },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
          rationale: text,
          advantages: { type: 'array', items: claimJson },
          risks: { type: 'array', items: claimJson },
          dataGaps: textList,
          nextActions: textList,
        },
      },
    },
    comparison: { type: ['string', 'null'] },
  },
} as const;

const NUMBER = /\d+(?:[ \u00a0\u202f]\d{3}(?!\d))*(?:[.,]\d+)?/g;
const toNumber = (raw: string) => Number(raw.replace(/[ \u00a0\u202f]/g, '').replace(',', '.'));

function numbersOf(value: string): number[] {
  return (value.match(NUMBER) ?? []).map(toNumber).filter(Number.isFinite);
}

/**
 * Числа в тексте модели, которых нет во входных фактах (с учётом округления). Мелкие счётчики без единиц
 * («2 поставщика», «3 дня») не считаются показателями. Это эвристика: она ловит выдуманные суммы, проценты
 * и объёмы, но не проверяет, к тому ли показателю относится верное число.
 */
export function findUnverifiedNumbers(texts: string[], input: AiInput): string[] {
  const allowed = [
    ...Object.values(input.facts).flatMap(numbersOf),
    ...input.products.flatMap((p) => numbersOf([p.name, p.sku, p.brand, p.model].join(' '))),
    ...input.products.map((p) => p.productId),
  ].map(Math.abs);
  const found = new Set<string>();
  for (const t of texts) {
    for (const m of t.matchAll(NUMBER)) {
      const raw = m[0];
      const after = t.slice((m.index ?? 0) + raw.length).trimStart().toLowerCase();
      const scale = after.startsWith('тыс') ? 1000 : after.startsWith('млн') ? 1_000_000 : 1;
      const value = toNumber(raw) * scale;
      const decimals = raw.match(/[.,](\d+)$/)?.[1].length ?? 0;
      const hasUnit = /^(%|₽|руб|usd|cny|eur|[$€¥]|шт)/.test(after) || scale !== 1;
      if (decimals === 0 && !hasUnit && value <= 31) continue;
      const step = scale / 10 ** decimals;
      if (allowed.some((a) => Math.abs(a - value) <= step / 2 + 1e-9)) continue;
      found.add(String(value));
    }
  }
  return [...found];
}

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
    const rule = facts[`p${item.productId}.assessment`]?.split(':')[0] as RuleVerdict | undefined;
    if (rule && BLOCKING_VERDICTS.includes(rule) && next.verdict === 'TEST_SMALL_BATCH') {
      const replacement = rule === 'NOT_PROFITABLE' || rule === 'NOT_COMPETITIVE' ? 'REPRICE' : 'STUDY';
      guards.push(`Товар ${item.productId}: правила оценки запрещают тестовую закупку (${rule}) — рекомендация заменена`);
      next.verdict = replacement;
    }
    if (facts[`p${item.productId}.isDemo`] !== undefined && next.confidence === 'high') {
      guards.push(`Товар ${item.productId}: демонстрационные данные — уверенность снижена до «средняя»`);
      next.confidence = 'medium';
    }
    return next;
  });
  const unverified = new Set<string>();
  const checked = items.map((item) => {
    const bad = findUnverifiedNumbers(
      [item.rationale, ...item.advantages.map((c) => c.text), ...item.risks.map((c) => c.text), ...item.dataGaps, ...item.nextActions],
      input,
    );
    if (bad.length === 0) return item;
    bad.forEach((n) => unverified.add(n));
    guards.push(`Товар ${item.productId}: в тексте есть числа, которых нет среди фактов (${bad.join(', ')}) — не полагайтесь на них; уверенность снижена`);
    return { ...item, confidence: 'low' as const, verdict: item.verdict === 'TEST_SMALL_BATCH' ? ('STUDY' as const) : item.verdict };
  });
  const overall = findUnverifiedNumbers([out.summary, out.comparison ?? ''], input);
  if (overall.length) {
    overall.forEach((n) => unverified.add(n));
    guards.push(`Общий вывод содержит числа, которых нет среди фактов (${overall.join(', ')}) — не полагайтесь на них`);
  }
  return { ...out, items: checked, guards, unverifiedNumbers: [...unverified] };
}
