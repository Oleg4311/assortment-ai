import { Bot } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AiResultView } from '../components/AiResult';
import { Badge, Button, Card, CardHeader, EmptyState, ErrorState, Notice, Spinner } from '../components/ui';
import { errorMessage, ApiError } from '../lib/api';
import { api } from '../lib/api';
import { useQuery } from '@tanstack/react-query';
import { useAiStatus, useAnalyze } from '../lib/queries';
import type { AiRun, Paged, ProductListItem } from '../lib/types';
import { DemoBadge } from '../components/ui';

export function AiPage() {
  const [params, setParams] = useSearchParams();
  const status = useAiStatus();
  const analyze = useAnalyze();
  const initial = (params.get('ids') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const [selected, setSelected] = useState<number[]>(initial);
  const [force, setForce] = useState(false);
  const [run, setRun] = useState<(AiRun & { cached?: boolean }) | null>(null);

  const list = useQuery({ queryKey: ['ai-picker'], queryFn: () => api<Paged<ProductListItem>>('/products?pageSize=100&sort=name&order=asc') });

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (selected.length) next.set('ids', selected.join(','));
    else next.delete('ids');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 10 ? s : [...s, id]));
  const start = () => analyze.mutate({ productIds: selected, force }, { onSuccess: (r) => setRun(r) });

  if (status.isLoading) return <Spinner />;
  if (status.error || !status.data) return <ErrorState error={status.error} onRetry={() => status.refetch()} />;
  const s = status.data;
  const err = analyze.error;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">AI-анализ</h1>
        <p className="text-sm text-muted">LLM интерпретирует уже рассчитанные факты: преимущества, риски, слабые места данных и следующие шаги</p>
      </div>

      {s.demo && (
        <Notice tone="warn">
          <span data-testid="ai-demo-note">{s.message} Запуск анализа отключён; откройте «История анализа», чтобы увидеть сохранённый демонстрационный пример.</span>
        </Notice>
      )}

      {!s.configured && !s.demo && (
        <Card className="border-warn/40">
          <div className="space-y-2 p-4 text-sm" data-testid="ai-not-configured">
            <div className="flex items-center gap-2">
              <Badge tone="warn">AI не настроен</Badge>
              <span className="font-medium">Задайте ключ OpenAI на сервере</span>
            </div>
            <p className="text-muted">{s.message}</p>
            <pre className="overflow-x-auto rounded-lg bg-surface2 p-3 text-xs">{`# .env (серверное окружение, не коммитится)\nOPENAI_API_KEY=sk-...\nOPENAI_MODEL=${s.model}`}</pre>
            <p className="text-xs text-muted">Каталог, расчёты, рыночные данные и сравнение работают и без ключа. Ключ никогда не передаётся в браузер.</p>
          </div>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[360px_1fr]">
        <Card className="self-start">
          <CardHeader title="Товары для анализа" hint={`Выбрано: ${selected.length} из 10`} />
          <div className="max-h-[420px] overflow-auto">
            {list.isLoading ? (
              <Spinner />
            ) : list.error || !list.data ? (
              <ErrorState error={list.error} />
            ) : list.data.items.length === 0 ? (
              <EmptyState title="Каталог пуст" text="Добавьте товары или загрузите демо-данные на Dashboard." />
            ) : (
              <ul className="divide-y divide-line">
                {list.data.items.map((p) => (
                  <li key={p.id}>
                    <label className="flex cursor-pointer items-start gap-2 px-4 py-2 text-sm hover:bg-surface2/60">
                      <input type="checkbox" className="mt-1" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} aria-label={`Выбрать ${p.sku}`} />
                      <span>
                        <span className="flex items-center gap-1.5">
                          {p.name} {p.isDemo && <DemoBadge />}
                        </span>
                        <span className="font-mono text-xs text-muted">{p.sku}</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-2 border-t border-line p-3">
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
              Повторить запрос, даже если данные не менялись (платный вызов)
            </label>
            <Button variant="primary" className="w-full" disabled={selected.length === 0 || !s.configured || s.demo} loading={analyze.isPending} onClick={start}>
              <Bot className="size-4" /> Проанализировать ({selected.length})
            </Button>
            <p className="text-xs text-muted">Одинаковые входные данные повторно в LLM не отправляются: показывается сохранённый результат. Лимит: {s.rateLimitPerMinute} запросов в минуту.</p>
          </div>
        </Card>

        <div className="min-w-0 space-y-3">
          {analyze.isPending && <Spinner label="Модель анализирует факты… обычно до минуты" />}
          {err && (
            <Notice tone="bad">
              <p data-testid="ai-error">{errorMessage(err)}</p>
              {err instanceof ApiError && err.code === 'AI_NOT_CONFIGURED' && <p className="mt-1 text-xs">Настройте OPENAI_API_KEY, как описано выше.</p>}
            </Notice>
          )}
          {run && !analyze.isPending && (
            <>
              {run.cached && <Notice tone="info">Входные данные не менялись с предыдущего анализа — показан сохранённый результат без повторного обращения к модели ({new Date(run.createdAt).toLocaleString('ru-RU')}).</Notice>}
              <AiResultView run={run} />
            </>
          )}
          {!run && !analyze.isPending && !err && (
            <Card>
              <EmptyState title="Выберите товары и запустите анализ" text="Результат содержит рекомендацию по каждому товару, ссылки на факты и перечень слабых мест данных. Предыдущие результаты — в разделе «История анализа»." />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
