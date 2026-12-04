/** Настоящая календарная дата YYYY-MM-DD (JS молча превращает 2026-02-31 в 3 марта — здесь такие даты отклоняются) */
export function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export const todayIso = (now: Date = new Date()) => now.toISOString().slice(0, 10);

/** Самая ранняя допустимая дата наблюдения (защита от опечаток вроде 0026-01-01) */
export const EARLIEST_DATE = '2015-01-01';

/** Сегодняшняя дата по Москве: курсы ЦБ РФ действуют по московским суткам, а курс на завтра публикуется заранее */
export const moscowToday = (now: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(now);
