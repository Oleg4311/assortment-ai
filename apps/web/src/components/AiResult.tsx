import { Link } from 'react-router-dom';
import { CONFIDENCE_LABEL, VERDICT_LABEL, date, dateTime, durationMs } from '../lib/format';
import { safeHref } from '../lib/safe-url';
import type { AiClaim, AiRun, Verdict } from '../lib/types';
import { Badge, Card, CardHeader, Notice } from './ui';

const VERDICT_TONE: Record<Verdict, 'good' | 'info' | 'warn' | 'bad'> = {
  TEST_SMALL_BATCH: 'good',
  STUDY: 'info',
  REPRICE: 'warn',
  REJECT: 'bad',
};

function Claims({ title, tone, claims, facts }: { title: string; tone: 'good' | 'bad'; claims: AiClaim[]; facts: Record<string, string> }) {
  if (claims.length === 0) return null;
  return (
    <div>
      <h4 className={tone === 'good' ? 'mb-1 text-sm font-semibold text-good' : 'mb-1 text-sm font-semibold text-bad'}>{title}</h4>
      <ul className="space-y-2">
        {claims.map((c, i) => (
          <li key={i} className="text-sm">
            <p>{c.text}</p>
            <p className="mt-1 flex flex-wrap gap-1">
              {c.evidence.map((k) => (
                <span key={k} title={k} className="rounded bg-surface2 px-1.5 py-0.5 text-xs text-muted">
                  <span className="font-mono">{k.replace(/^p\d+\./, '')}</span>: <span className="num text-fg">{facts[k] ?? '—'}</span>
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AiResultView({ run }: { run: AiRun }) {
  const facts = run.input?.facts ?? {};
  const names = new Map((run.input?.products ?? []).map((p) => [p.productId, p]));

  if (run.status === 'FAILED' || !run.result) {
    return <Notice tone="bad">Анализ не выполнен: {run.error ?? 'неизвестная ошибка'}</Notice>;
  }
  const r = run.result;
  return (
    <div className="space-y-4" data-testid="ai-result">
      <Card className="p-4">
        <p className="text-xs font-medium text-muted">Общий вывод</p>
        <p className="mt-1 text-sm">{r.summary}</p>
        {r.comparison && (
          <>
            <p className="mt-3 text-xs font-medium text-muted">Сравнение товаров</p>
            <p className="mt-1 text-sm">{r.comparison}</p>
          </>
        )}
      </Card>

      {r.guards.length > 0 && (
        <Notice tone="warn">
          <p className="font-medium">Программные ограничения скорректировали ответ модели:</p>
          <ul className="mt-1 list-disc pl-5">
            {r.guards.map((g, i) => (
              <li key={i}>{g}</li>
            ))}
          </ul>
        </Notice>
      )}

      {r.items.map((item) => {
        const info = names.get(item.productId);
        return (
          <Card key={item.productId}>
            <CardHeader
              title={
                <span className="flex flex-wrap items-center gap-2">
                  <Link to={`/products/${item.productId}`} className="text-accent hover:underline">
                    {info?.name ?? `Товар #${item.productId}`}
                  </Link>
                  {info && <span className="font-mono text-xs font-normal text-muted">{info.sku}</span>}
                </span>
              }
              action={
                <div className="flex items-center gap-2">
                  <Badge tone={VERDICT_TONE[item.verdict]}>{VERDICT_LABEL[item.verdict]}</Badge>
                  <Badge tone="muted">уверенность: {CONFIDENCE_LABEL[item.confidence]}</Badge>
                </div>
              }
            />
            <div className="space-y-4 p-4">
              <p className="text-sm">{item.rationale}</p>
              <div className="grid gap-4 md:grid-cols-2">
                <Claims title="Преимущества" tone="good" claims={item.advantages} facts={facts} />
                <Claims title="Риски" tone="bad" claims={item.risks} facts={facts} />
              </div>
              {item.dataGaps.length > 0 && (
                <div>
                  <h4 className="mb-1 text-sm font-semibold text-warn">Слабые места данных</h4>
                  <ul className="list-disc pl-5 text-sm">
                    {item.dataGaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
              {info && info.unknown.length > 0 && <p className="text-xs text-muted">Неизвестные показатели (не передавались модели как факты): {info.unknown.join(', ')}</p>}
              <div>
                <h4 className="mb-1 text-sm font-semibold">Следующие действия</h4>
                <ol className="list-decimal pl-5 text-sm">
                  {item.nextActions.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ol>
              </div>
            </div>
          </Card>
        );
      })}

      <Card>
        <CardHeader title="Прозрачность анализа" hint="Какие данные и версии лежат в основе вывода" />
        <div className="grid gap-4 p-4 text-sm md:grid-cols-2">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="text-muted">Модель</dt>
            <dd>{run.model}</dd>
            <dt className="text-muted">Версия промпта</dt>
            <dd>{run.promptVersion}</dd>
            <dt className="text-muted">Версия расчётов</dt>
            <dd>{run.calcVersion}</dd>
            <dt className="text-muted">Время</dt>
            <dd>{dateTime(run.createdAt)}, {durationMs(run.durationMs)}</dd>
            <dt className="text-muted">Токены</dt>
            <dd className="num">
              {run.promptTokens !== null ? `${run.promptTokens} вход / ${run.completionTokens ?? '?'} выход` : 'нет данных'}
            </dd>
            <dt className="text-muted">Стоимость</dt>
            <dd>{run.costUsd !== null ? `$${run.costUsd}` : 'неизвестна (не заданы тарифы в окружении)'}</dd>
            <dt className="text-muted">Попыток запроса</dt>
            <dd>{run.attempts}</dd>
          </dl>
          <div>
            <p className="mb-1 text-muted">Использованные источники</p>
            <ul className="max-h-48 space-y-1 overflow-auto text-xs">
              {run.sources.map((s, i) => (
                <li key={i}>
                  {safeHref(s.url) ? (
                    <a href={safeHref(s.url)} target="_blank" rel="noopener noreferrer nofollow" className="text-accent hover:underline">
                      {s.label}
                    </a>
                  ) : (
                    s.label
                  )}
                  {s.date ? ` · ${date(s.date)}` : ''} {s.isDemo && <Badge tone="warn">демо</Badge>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>
      <p className="text-xs text-muted">
        LLM интерпретирует рассчитанные программой факты и может ошибаться в формулировках. Рекомендации — основание для проверки, а не решение о закупке. Спрос на рынке этим анализом не оценивается.
      </p>
    </div>
  );
}
