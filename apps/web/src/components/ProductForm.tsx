import { useState, type FormEvent } from 'react';
import { errorMessage } from '../lib/api';
import { CATEGORY_LABEL } from '../lib/format';
import { useSaveProduct } from '../lib/queries';
import type { Category, Currency, Product } from '../lib/types';
import { Button, Field, Input, Modal, Notice, Select } from './ui';

interface Props {
  product?: Product;
  onClose: () => void;
  onSaved?: (p: Product) => void;
}

const num = (v: string | null | undefined) => (v ?? '').toString();

export function ProductForm({ product, onClose, onSaved }: Props) {
  const save = useSaveProduct();
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState({
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    category: (product?.category ?? 'PRINTER') as Category,
    brand: product?.brand ?? '',
    model: product?.model ?? '',
    purchasePrice: num(product?.purchasePrice),
    currency: (product?.currency ?? 'USD') as Currency,
    sellPrice: num(product?.sellPrice),
    supplierName: product?.supplier?.name ?? '',
    logisticsCost: num(product?.logisticsCost),
    dutyPct: num(product?.dutyPct),
    commissionPct: num(product?.commissionPct),
    adCost: num(product?.adCost),
    taxPct: num(product?.taxPct),
    otherCost: num(product?.otherCost),
    notes: product?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const body = {
      ...f,
      sellPrice: f.sellPrice.trim() === '' ? null : f.sellPrice,
      // пустое поле расхода = «неизвестно» (null), а не 0
      logisticsCost: f.logisticsCost.trim() === '' ? null : f.logisticsCost,
      dutyPct: f.dutyPct.trim() === '' ? null : f.dutyPct,
      commissionPct: f.commissionPct.trim() === '' ? null : f.commissionPct,
      adCost: f.adCost.trim() === '' ? null : f.adCost,
      taxPct: f.taxPct.trim() === '' ? null : f.taxPct,
      otherCost: f.otherCost.trim() === '' ? null : f.otherCost,
      supplierName: f.supplierName.trim() === '' ? null : f.supplierName,
      notes: f.notes.trim() === '' ? null : f.notes,
    };
    save.mutate(
      { id: product?.id, body },
      {
        onSuccess: (p) => {
          onSaved?.(p);
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  };

  return (
    <Modal title={product ? `Редактирование: ${product.sku}` : 'Новый товар'} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-4">
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="SKU">
            <Input value={f.sku} onChange={set('sku')} required maxLength={64} placeholder="PRN-001" />
          </Field>
          <Field label="Категория">
            <Select value={f.category} onChange={set('category')}>
              {Object.entries(CATEGORY_LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label="Название">
              <Input value={f.name} onChange={set('name')} required maxLength={200} />
            </Field>
          </div>
          <Field label="Бренд">
            <Input value={f.brand} onChange={set('brand')} required />
          </Field>
          <Field label="Модель">
            <Input value={f.model} onChange={set('model')} required />
          </Field>
          <Field label="Закупочная цена за единицу">
            <Input value={f.purchasePrice} onChange={set('purchasePrice')} required inputMode="decimal" placeholder="100.00" />
          </Field>
          <Field label="Валюта закупки">
            <Select value={f.currency} onChange={set('currency')}>
              {(['RUB', 'USD', 'EUR', 'CNY'] as const).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Цена продажи, ₽" hint="Не знаете — оставьте пустым: маржинальность будет «неизвестна»">
            <Input value={f.sellPrice} onChange={set('sellPrice')} inputMode="decimal" />
          </Field>
          <Field label="Поставщик">
            <Input value={f.supplierName} onChange={set('supplierName')} />
          </Field>
        </div>

        <fieldset className="rounded-lg border border-line p-3">
          <legend className="px-1 text-xs font-semibold text-muted">Допущения по расходам на единицу</legend>
          <p className="mb-2 text-xs text-muted">Пустое поле = «неизвестно»: расчёт будет помечен как приблизительный. Если расхода точно нет, введите 0.</p>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Логистика, ₽">
              <Input value={f.logisticsCost} onChange={set('logisticsCost')} inputMode="decimal" placeholder="неизвестно" />
            </Field>
            <Field label="Пошлина, % закупки">
              <Input value={f.dutyPct} onChange={set('dutyPct')} inputMode="decimal" placeholder="неизвестно" />
            </Field>
            <Field label="Комиссия, % цены">
              <Input value={f.commissionPct} onChange={set('commissionPct')} inputMode="decimal" placeholder="неизвестно" />
            </Field>
            <Field label="Реклама, ₽">
              <Input value={f.adCost} onChange={set('adCost')} inputMode="decimal" placeholder="неизвестно" />
            </Field>
            <Field label="Налог, % выручки">
              <Input value={f.taxPct} onChange={set('taxPct')} inputMode="decimal" placeholder="неизвестно" />
            </Field>
            <Field label="Прочие расходы, ₽">
              <Input value={f.otherCost} onChange={set('otherCost')} inputMode="decimal" placeholder="неизвестно" />
            </Field>
          </div>
        </fieldset>

        <Field label="Заметки">
          <Input value={f.notes} onChange={set('notes')} maxLength={2000} />
        </Field>

        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <Button type="button" variant="ghost" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" variant="primary" loading={save.isPending}>
            Сохранить
          </Button>
        </div>
      </form>
    </Modal>
  );
}
