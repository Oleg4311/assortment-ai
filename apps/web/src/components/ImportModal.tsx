import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { errorMessage } from '../lib/api';
import { useImport } from '../lib/queries';
import type { ImportReport } from '../lib/types';
import { Badge, Button, Modal, Notice } from './ui';

interface Props {
  title: string;
  endpoint: string;
  columnsHint: string;
  templateCsv: string;
  templateName: string;
  onClose: () => void;
}

/** Двухшаговый импорт CSV: проверка (dry-run) → подтверждение */
export function ImportModal({ title, endpoint, columnsHint, templateCsv, templateName, onClose }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const imp = useImport(endpoint);

  const run = (dryRun: boolean) => {
    if (!file) return;
    setError(null);
    imp.mutate(
      { file, dryRun },
      {
        onSuccess: (r) => {
          setReport(r);
          setDone(!dryRun);
        },
        onError: (e) => {
          setReport(null);
          setError(errorMessage(e));
        },
      },
    );
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob(['﻿' + templateCsv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = templateName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const accepted = report ? (report.validRows ?? report.accepted ?? 0) : 0;

  return (
    <Modal title={title} onClose={onClose} wide>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Колонки: <span className="font-mono text-xs">{columnsHint}</span>. Файл до 1 МБ, UTF-8, разделитель «,» или «;». Значения, начинающиеся с «=», «+», «-», «@», нейтрализуются
          (защита от формул).
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            type="file"
            accept=".csv,text/csv"
            aria-label="CSV-файл"
            className="block text-sm file:mr-3 file:rounded-lg file:border file:border-line file:bg-surface2 file:px-3 file:py-1.5 file:text-sm"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setReport(null);
              setDone(false);
              setError(null);
            }}
          />
          <Button variant="ghost" onClick={downloadTemplate}>
            <Download className="size-4" /> Шаблон CSV
          </Button>
        </div>

        {error && <Notice tone="bad">{error}</Notice>}

        {report && (
          <div className="space-y-3" data-testid="import-report">
            <div className="flex flex-wrap gap-2 text-sm">
              <Badge tone="info">Строк: {report.totalRows}</Badge>
              <Badge tone="good">Корректных: {accepted}</Badge>
              {report.willCreate !== undefined && !done && <Badge tone="muted">Новых: {report.willCreate}</Badge>}
              {report.willUpdate !== undefined && !done && <Badge tone="muted">Обновится: {report.willUpdate}</Badge>}
              {report.unchanged !== undefined && report.unchanged > 0 && <Badge tone="muted">Без изменений: {report.unchanged}</Badge>}
              {report.duplicates !== undefined && report.duplicates > 0 && <Badge tone="muted">Дубликатов: {report.duplicates}</Badge>}
              <Badge tone={report.errors.length ? 'bad' : 'muted'}>Ошибок: {report.errors.length}</Badge>
              <Badge tone={report.warnings.length ? 'warn' : 'muted'}>Предупреждений: {report.warnings.length}</Badge>
            </div>
            {done && (
              <Notice tone="good">
                Импорт выполнен: {report.created !== undefined ? `создано ${report.created}, обновлено ${report.updated}` : `добавлено наблюдений: ${report.imported}`}.
              </Notice>
            )}
            <IssueTable title="Ошибки (строки пропущены)" tone="bad" items={report.errors} />
            <IssueTable title="Предупреждения" tone="warn" items={report.warnings} />
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
          <Button variant="ghost" onClick={onClose}>
            {done ? 'Закрыть' : 'Отмена'}
          </Button>
          <Button onClick={() => run(true)} disabled={!file || done} loading={imp.isPending && imp.variables?.dryRun}>
            <Upload className="size-4" /> Проверить
          </Button>
          <Button variant="primary" onClick={() => run(false)} disabled={!file || done || !report || accepted === 0} loading={imp.isPending && imp.variables?.dryRun === false}>
            Импортировать {accepted > 0 && !done ? `(${accepted})` : ''}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function IssueTable({ title, items, tone }: { title: string; items: ImportReport['errors']; tone: 'bad' | 'warn' }) {
  if (items.length === 0) return null;
  const shown = items.slice(0, 50);
  return (
    <div>
      <p className={tone === 'bad' ? 'mb-1 text-sm font-medium text-bad' : 'mb-1 text-sm font-medium text-warn'}>{title}</p>
      <div className="max-h-56 overflow-auto rounded-lg border border-line">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-surface2 text-muted">
            <tr>
              <th className="px-2 py-1.5">Строка</th>
              <th className="px-2 py-1.5">SKU</th>
              <th className="px-2 py-1.5">Поле</th>
              <th className="px-2 py-1.5">Сообщение</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((i, idx) => (
              <tr key={idx} className="border-t border-line">
                <td className="px-2 py-1 num">{i.row}</td>
                <td className="px-2 py-1">{i.sku ?? '—'}</td>
                <td className="px-2 py-1">{i.field ?? '—'}</td>
                <td className="px-2 py-1">{i.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length > shown.length && <p className="mt-1 text-xs text-muted">Показаны первые {shown.length} из {items.length}</p>}
    </div>
  );
}
