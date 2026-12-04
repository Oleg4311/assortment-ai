import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { AiResultView } from '../components/AiResult';
import { Badge, Card, CardHeader, EmptyState, ErrorState, Select, Spinner, cx } from '../components/ui';
import { api } from '../lib/api';
import { CONFIDENCE_LABEL, VERDICT_LABEL, bound, dateTime, durationMs, pct, rub } from '../lib/format';
import { useAiRuns } from '../lib/queries';
import type { AiRun } from '../lib/types';

/** Значение факта вида «16.67 %» или «32.40 % (верхняя граница: …)» → форматированный процент */
function factPct(fact: string | null | undefined): string {
  const value = fact?.match(/^-?[0-9.]+/)?.[0] ?? null;
  return bound('≤', value, pct(value), Boolean(fact?.includes('граница')));
}

export function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const productId = params.get('product') ? Number(params.get('product')) : undefined;
  const runId = params.get('run') ? Number(params.get('run')) : undefined;
  const { data, isLoading, error, refetch } = useAiRuns(productId);
  const all = useAiRuns(undefined);
  const detail = useQuery({ queryKey: ['ai-run', runId], queryFn: () => api<AiRun>(`/ai/runs/${runId}`), enabled: runId !== undefined });

  const products = new Map<number, string>();
  all.data?.forEach((r) => r.brief?.forEach((b) => products.set(b.productId, b.name ?? `#${b.productId}`)));

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };

  // изменения по выбранному товару: сравнение со следующим (более старым) успешным запуском
  const timeline = productId
    ? (data ?? [])
        .filter((r) => r.status === 'SUCCESS')
        .map((r) => ({ run: r, brief: r.brief?.find((b) => b.productId === productId) }))
        .filter((x) => x.brief)
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">История анализа</h1>
          <p className="text-sm text-muted">Сохранённые результаты, входные данные и изменения рекомендаций во времени</p>
        </div>
        <div className="w-full sm:w-72">
          <Select aria-label="Фильтр по товару" value={productId ?? ''} onChange={(e) => set({ product: e.target.value || null, run: null })}>
            <option value="">Все товары</option>
            {[...products].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {isLoading ? (
        <Spinner />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <Card>
          <EmptyState title="Анализов пока нет" text="Запустите AI-анализ в соответствующем разделе — результат сохранится здесь вместе с входными данными, версиями и стоимостью." />
        </Card>
      ) : (
        <>
          {productId && timeline.length > 0 && (
            <Card>
              <CardHeader title="Изменения рекомендаций по товару" hint="От новых запусков к старым; стрелка показывает, что изменилось относительно предыдущего анализа" />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm" data-testid="timeline">
                  <thead className="text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Дата</th>
                      <th className="px-4 py-2 font-medium">Рекомендация</th>
                      <th className="px-4 py-2 font-medium">Уверенность</th>
                      <th className="px-4 py-2 text-right font-medium">Цена продажи</th>
                      <th className="px-4 py-2 text-right font-medium">Маржинальность</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeline.map((t, i) => {
                      const prev = timeline[i + 1]?.brief;
                      const b = t.brief!;
                      const changed = (a: unknown, c: unknown) => prev !== undefined && a !== c;
                      return (
                        <tr key={t.run.id} className="border-t border-line">
                          <td className="px-4 py-2">{dateTime(t.run.createdAt)}</td>
                          <td className="px-4 py-2">
                            <Badge tone={changed(b.verdict, prev?.verdict) ? 'warn' : 'info'}>{VERDICT_LABEL[b.verdict]}</Badge>
                            {changed(b.verdict, prev?.verdict) && prev && <span className="ml-1 text-xs text-muted">← {VERDICT_LABEL[prev.verdict]}</span>}
                          </td>
                          <td className="px-4 py-2">{CONFIDENCE_LABEL[b.confidence] ?? b.confidence}</td>
                          <td className="num px-4 py-2 text-right">
                            {rub(b.sellPrice?.replace(' RUB', '') ?? null)}
                            {changed(b.sellPrice, prev?.sellPrice) && prev && <span className="ml-1 text-xs text-muted">← {rub(prev.sellPrice?.replace(' RUB', '') ?? null)}</span>}
                          </td>
                          <td className="num px-4 py-2 text-right">
                            {factPct(b.marginPct)}
                            {changed(b.marginPct, prev?.marginPct) && prev && <span className="ml-1 text-xs text-muted">← {factPct(prev.marginPct)}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          <Card>
            <CardHeader title={`Запуски (${data.length})`} />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Дата</th>
                    <th className="px-4 py-2 font-medium">Товары и рекомендации</th>
                    <th className="px-4 py-2 font-medium">Модель</th>
                    <th className="px-4 py-2 font-medium">Статус</th>
                    <th className="px-4 py-2 text-right font-medium">Токены</th>
                    <th className="px-4 py-2 text-right font-medium">Стоимость</th>
                    <th className="px-4 py-2 text-right font-medium">Время</th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => set({ run: String(r.id) })}
                      className={cx('cursor-pointer border-t border-line hover:bg-surface2/60', runId === r.id && 'bg-accent-soft/50')}
                      tabIndex={0}
                      onKeyDown={(e) => e.key === 'Enter' && set({ run: String(r.id) })}
                    >
                      <td className="px-4 py-2">{dateTime(r.createdAt)}</td>
                      <td className="px-4 py-2">
                        {r.brief?.length ? (
                          <div className="space-y-0.5">
                            {r.brief.slice(0, 3).map((b) => (
                              <div key={b.productId} className="flex items-center gap-1.5">
                                <span className="max-w-[260px] truncate">{b.name ?? `#${b.productId}`}</span>
                                <Badge tone="info">{VERDICT_LABEL[b.verdict]}</Badge>
                              </div>
                            ))}
                            {r.brief.length > 3 && <span className="text-xs text-muted">и ещё {r.brief.length - 3}</span>}
                          </div>
                        ) : (
                          <span className="text-muted">товаров: {r.productIds.length}</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {r.model}
                        <div className="text-muted">промпт {r.promptVersion}, расчёты {r.calcVersion}</div>
                      </td>
                      <td className="px-4 py-2">
                        <Badge tone={r.status === 'SUCCESS' ? 'good' : 'bad'}>{r.status === 'SUCCESS' ? 'успешно' : 'ошибка'}</Badge>
                      </td>
                      <td className="num px-4 py-2 text-right">{r.promptTokens !== null ? (r.promptTokens + (r.completionTokens ?? 0)).toLocaleString('ru-RU') : '—'}</td>
                      <td className="num px-4 py-2 text-right">{r.costUsd !== null ? `$${r.costUsd}` : '—'}</td>
                      <td className="num px-4 py-2 text-right">{durationMs(r.durationMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {runId !== undefined && (
            <section aria-label="Детали анализа" className="space-y-3">
              <h2 className="text-base font-semibold">Анализ #{runId}</h2>
              {detail.isLoading ? <Spinner /> : detail.error || !detail.data ? <ErrorState error={detail.error} /> : <AiResultView run={detail.data} />}
            </section>
          )}
        </>
      )}
    </div>
  );
}
