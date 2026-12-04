import { ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { CONFIDENCE_LABEL, date, rub } from '../lib/format';
import { useAssessment, useAssessments } from '../lib/queries';
import { safeHref } from '../lib/safe-url';
import type { AssessmentVerdict, FactorKind } from '../lib/types';
import { Badge, Card, CardHeader, DemoBadge, ErrorState, Spinner } from './ui';

type Tone = 'good' | 'warn' | 'bad' | 'info' | 'muted';
const VERDICT_TONE: Record<AssessmentVerdict, Tone> = {
  CANDIDATE: 'good',
  MARGINAL: 'info',
  REVIEW_PRICE: 'warn',
  NEEDS_DATA: 'warn',
  INSUFFICIENT_DATA: 'muted',
  LOW_PROMISE: 'warn',
  NOT_COMPETITIVE: 'bad',
  NOT_PROFITABLE: 'bad',
};
const KIND: Record<FactorKind, { label: string; tone: Tone; hint: string }> = {
  fact: { label: 'факт', tone: 'good', hint: 'Подтверждённый факт: официальный источник или цена, проверенная вами по ссылке' },
  calc: { label: 'расчёт', tone: 'info', hint: 'Расчёт по известным данным' },
  estimate: { label: 'оценка', tone: 'warn', hint: 'Приблизительная оценка: допущение, непроверенный источник или граница' },
  unknown: { label: 'неизвестно', tone: 'muted', hint: 'Показатель неизвестен и не подменяется догадкой' },
};

export function VerdictBadge({ verdict, title }: { verdict: AssessmentVerdict; title: string }) {
  return <Badge tone={VERDICT_TONE[verdict]}>{title}</Badge>;
}

export function AssessmentCard({ productId }: { productId: number }) {
  const { data: a, isLoading, error, refetch } = useAssessment(productId);
  return (
    <Card data-testid="assessment">
      <CardHeader title="Оценка перспективности закупки" hint="Считается по правилам из данных этого сервиса, без LLM" />
      {isLoading ? (
        <Spinner />
      ) : error || !a ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span data-testid="assessment-verdict">
              <VerdictBadge verdict={a.verdict} title={a.title} />
            </span>
            <Badge tone={a.confidence === 'high' ? 'good' : a.confidence === 'medium' ? 'info' : 'warn'}>достоверность данных: {CONFIDENCE_LABEL[a.confidence]}</Badge>
          </div>
          <p className="text-sm">{a.reason}</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">Основание</th>
                  <th className="py-1.5 pr-3 font-medium">Значение</th>
                  <th className="py-1.5 font-medium">Вид данных</th>
                </tr>
              </thead>
              <tbody>
                {a.factors.map((f) => (
                  <tr key={f.key} className="border-t border-line align-top">
                    <td className="py-1.5 pr-3 text-muted">{f.label}</td>
                    <td className="num py-1.5 pr-3">
                      {f.value}
                      {f.note && <div className="text-xs text-muted">{f.note}</div>}
                    </td>
                    <td className="py-1.5">
                      <Badge tone={KIND[f.kind].tone} title={KIND[f.kind].hint}>
                        {KIND[f.kind].label}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {a.nextSteps.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Что сделать дальше</h3>
              <ol className="list-decimal pl-5 text-sm">
                {a.nextSteps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          )}
          {a.sources.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">Источники вывода</h3>
              <ul className="space-y-1 text-xs">
                {a.sources.map((s, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-1.5">
                    <a href={safeHref(s.url)} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-accent hover:underline">
                      {s.label} <ExternalLink className="size-3" aria-hidden />
                    </a>
                    <span className="text-muted">{date(s.date)}</span>
                    <Badge tone={s.verified ? 'good' : 'warn'}>{s.verified ? 'подтверждён' : 'не проверен'}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted">Правила {a.rulesVersion}: целевая маржинальность 15 %, минимальная 10 %, не менее двух свежих (до 90 дней) проверенных цен конкурентов. Спрос не оценивается.</p>
        </div>
      )}
    </Card>
  );
}

/** Сводка по ассортименту на дашборде: что рассматривать в первую очередь */
export function AssortmentOverview() {
  const { data, isLoading, error, refetch } = useAssessments();
  return (
    <Card data-testid="assortment-overview">
      <CardHeader title="Что рассматривать для закупки" hint="Оценка по правилам: сначала кандидаты, затем товары, где не хватает данных" />
      {isLoading ? (
        <Spinner />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 px-4 pt-3">
            {Object.entries(data.counts).map(([v, n]) => {
              const title = data.items.find((i) => i.verdict === v)?.title ?? v;
              return <Badge key={v} tone={VERDICT_TONE[v as AssessmentVerdict]}>{`${title}: ${n}`}</Badge>;
            })}
          </div>
          <div className="max-h-96 overflow-auto p-2">
            <table className="w-full text-left text-sm">
              <tbody>
                {data.items.slice(0, 20).map((i) => (
                  <tr key={i.id} className="border-t border-line align-top first:border-0">
                    <td className="px-2 py-2">
                      <Link to={`/products/${i.id}`} className="font-medium text-accent hover:underline">
                        {i.name}
                      </Link>{' '}
                      {i.isDemo && <DemoBadge />}
                      <p className="text-xs text-muted">{i.reason}</p>
                      {i.atMarketPrice && (
                        <p className="num text-xs text-muted">
                          По медиане {i.atMarketPrice.basis === 'verified' ? 'проверенных' : 'непроверенных'} цен {rub(i.atMarketPrice.priceRub)}: доход {i.atMarketPrice.approximate ? '≤ ' : ''}
                          {rub(i.atMarketPrice.contribution)}
                        </p>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <VerdictBadge verdict={i.verdict} title={i.title} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(data.items.length > 20 || data.truncated) && (
            <p className="px-4 pb-3 text-xs text-muted">
              Показаны 20 из {data.total}. {data.truncated ? `Оценены первые ${data.evaluated} товаров.` : ''} Остальные — в каталоге.
            </p>
          )}
        </>
      )}
    </Card>
  );
}
