import { RefreshCw, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ImportModal } from '../components/ImportModal';
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Notice, Select, Spinner } from '../components/ui';
import { errorMessage } from '../lib/api';
import { date } from '../lib/format';
import { useFx, useManualFx, useSources, useSyncFx } from '../lib/queries';
import { READ_ONLY_HINT, useReadOnly } from '../lib/auth';
import { PRICE_LIST_TEMPLATE } from '../lib/templates';

export function MarketPage() {
  const fx = useFx();
  const sources = useSources();
  const sync = useSyncFx();
  const manual = useManualFx();
  const readOnly = useReadOnly();
  const [showImport, setShowImport] = useState(false);
  const [m, setM] = useState({ currency: 'USD', rate: '' });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    manual.mutate(m, { onSuccess: () => setM((s) => ({ ...s, rate: '' })) });
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Рынок и источники данных</h1>
        <p className="text-sm text-muted">Курсы валют, прайс-листы поставщиков и реестр источников. Только легальные источники — без обхода защиты и неофициальных API.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Курсы валют ЦБ РФ"
            action={
              <Button loading={sync.isPending} onClick={() => sync.mutate()} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
                <RefreshCw className="size-4" /> Загрузить курсы
              </Button>
            }
          />
          <div className="space-y-3 p-4">
            {sync.error && <Notice tone="bad">{errorMessage(sync.error)}</Notice>}
            {sync.data && <Notice tone="good">Курсы на {date(sync.data.date)} получены: {sync.data.source}.</Notice>}
            {fx.isLoading ? (
              <Spinner />
            ) : fx.error || !fx.data ? (
              <ErrorState error={fx.error} />
            ) : fx.data.length === 0 ? (
              <p className="text-sm text-muted">Курсы ещё не загружены. Расчёт в рублях для товаров в иностранной валюте невозможен — значения будут «неизвестно».</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 text-left font-medium">Валюта</th>
                    <th className="py-1 text-right font-medium">Курс, ₽</th>
                    <th className="py-1 pl-4 text-left font-medium">Дата</th>
                    <th className="py-1 text-left font-medium">Источник</th>
                  </tr>
                </thead>
                <tbody>
                  {fx.data.map((r) => (
                    <tr key={r.currency} className="border-t border-line">
                      <td className="py-1.5 font-medium">{r.currency}</td>
                      <td className="num py-1.5 text-right">{Number(r.rate).toFixed(4)}</td>
                      <td className="py-1.5 pl-4">{date(r.rateDate)}</td>
                      <td className="py-1.5 text-xs">{r.source === 'Ручной ввод' ? <Badge tone="warn">ручной ввод</Badge> : r.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form onSubmit={submit} className="flex flex-wrap items-end gap-2 border-t border-line pt-3" aria-label="Ручной ввод курса">
              <Field label="Ввести курс вручную">
                <Select value={m.currency} onChange={(e) => setM({ ...m, currency: e.target.value })} aria-label="Валюта">
                  {['USD', 'EUR', 'CNY'].map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Рублей за 1 ед.">
                <Input value={m.rate} onChange={(e) => setM({ ...m, rate: e.target.value })} inputMode="decimal" required aria-label="Курс" />
              </Field>
              <Button type="submit" loading={manual.isPending} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
                Сохранить
              </Button>
            </form>
            {manual.error && <Notice tone="bad">{errorMessage(manual.error)}</Notice>}
            <p className="text-xs text-muted">Ручной курс помечается «Ручной ввод» и не выдаётся за официальный.</p>
          </div>
        </Card>

        <Card>
          <CardHeader title="Прайс-листы поставщиков" hint="CSV: sku, price, currency, source_url, observed_at" />
          <div className="space-y-3 p-4 text-sm">
            <p className="text-muted">
              Каждая строка сохраняется как наблюдение цены поставщика со ссылкой на источник, датой, валютой и исходным значением. Повторная загрузка нового прайса позволяет отслеживать изменения закупочных цен.
            </p>
            <Button variant="primary" onClick={() => setShowImport(true)} disabled={readOnly} title={readOnly ? READ_ONLY_HINT : undefined}>
              <Upload className="size-4" /> Загрузить прайс-лист
            </Button>
            <p className="text-xs text-muted">Цены конкурентов можно загрузить тем же файлом (kind = competitor) или добавить на карточке товара. Загруженные цены не проверены: подтвердите их по ссылке на карточке.</p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Реестр источников" hint="Архитектура расширяема: новые источники подключаются реализацией интерфейса провайдера" />
        {sources.isLoading ? (
          <Spinner />
        ) : sources.error || !sources.data ? (
          <ErrorState error={sources.error} />
        ) : (
          <ul className="divide-y divide-line">
            {sources.data.map((s) => (
              <li key={s.id} className="space-y-1 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  <Badge tone={s.status === 'active' ? 'good' : 'muted'}>{s.status === 'active' ? 'подключён' : 'не реализован'}</Badge>
                </div>
                <p className="text-muted">{s.description}</p>
                <p className="text-xs text-muted">Происхождение данных: {s.provenance}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {showImport && (
        <ImportModal
          title="Загрузка прайс-листа поставщика"
          endpoint="/market/price-list"
          columnsHint="sku, price, currency, source_url, observed_at, supplier, kind (supplier | competitor), note"
          templateCsv={PRICE_LIST_TEMPLATE}
          templateName="price-list-template.csv"
          onClose={() => setShowImport(false)}
        />
      )}
    </div>
  );
}
