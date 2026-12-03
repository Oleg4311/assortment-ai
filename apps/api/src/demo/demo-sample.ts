import type { AiInput } from '../ai/facts';
import { applyGuards, validateOutput, type AiResult, type Verdict } from '../ai/output';

export const DEMO_SAMPLE_MODEL = 'demo-sample';
export const DEMO_SAMPLE_NOTE =
  'ДЕМОНСТРАЦИОННЫЙ ПРИМЕР: текст составлен по шаблону из фактов демо-данных, вызов LLM не выполнялся. Реальный анализ доступен в режиме владельца с ключом OpenAI.';

/**
 * Заранее сохранённый пример результата AI-анализа для публичной демонстрации (без обращения к платному API).
 * Формулировки строятся из реальных рассчитанных фактов входного снимка, ссылки на факты проверяются той же
 * серверной валидацией, что и ответ настоящей модели.
 */
export function buildDemoSampleResult(input: AiInput): AiResult {
  const f = input.facts;
  const items = input.products.map((p) => {
    const k = (n: string) => `p${p.productId}.${n}`;
    const margin = f[k('marginPct')];
    const marginNum = margin ? Number.parseFloat(margin) : null;
    const verdict: Verdict = marginNum === null ? 'STUDY' : marginNum < 0 ? 'REPRICE' : marginNum >= 15 ? 'TEST_SMALL_BATCH' : 'STUDY';
    const advantages = [] as Array<{ text: string; evidence: string[] }>;
    if (margin) advantages.push({ text: `Рассчитанная маржинальность — ${margin}.`, evidence: [k('marginPct')] });
    if (f[k('competitorMedian')]) advantages.push({ text: `Есть подтверждённые предложения конкурентов (медиана ${f[k('competitorMedian')]}).`, evidence: [k('competitorMedian')] });
    const risks = [{ text: `Подтверждённых предложений конкурентов: ${f[k('competitorOffers')]} — рыночная картина ограничена.`, evidence: [k('competitorOffers')] }];
    if (f[k('economicsApproximate')]) risks.push({ text: 'Часть статей расходов неизвестна — расчёт приблизительный.', evidence: [k('economicsApproximate')] });
    return {
      productId: p.productId,
      verdict,
      confidence: 'medium' as const,
      rationale: margin
        ? `Закупка ${f[k('purchasePrice')]}, маржинальность ${margin}. Вывод основан только на демонстрационных данных.`
        : `Для вывода не хватает данных: маржинальность неизвестна. Закупка ${f[k('purchasePrice')]}.`,
      advantages,
      risks,
      dataGaps: ['Спрос на рынке не оценивался', 'Данные демонстрационные, не отражают реальный рынок'],
      nextActions: ['Проверить цены минимум у двух поставщиков', 'Подтвердить цены конкурентов по ссылкам'],
    };
  });
  const out = validateOutput(
    {
      summary: `${DEMO_SAMPLE_NOTE}`,
      items,
      comparison: items.length > 1 ? 'Сравнение по известным показателям: см. маржинальность и положение относительно конкурентов в карточках товаров.' : null,
    },
    input,
  );
  const result = applyGuards(out, input);
  return { ...result, guards: [DEMO_SAMPLE_NOTE, ...result.guards] };
}
