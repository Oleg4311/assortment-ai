import { INestApplication } from '@nestjs/common';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { authedApi, createTestApp, resetDb, validProduct } from './helpers';

const moscowDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(d);
};

describe('Курс ЦБ РФ: применяется действующий на сегодня, а не объявленный на завтра', () => {
  let app: INestApplication;
  let cbr: http.Server;
  const urls: string[] = [];

  beforeAll(async () => {
    cbr = http.createServer((req, res) => {
      urls.push(req.url ?? '');
      const [y, m, d] = moscowDate().split('-');
      res.writeHead(200).end(`<ValCurs Date="${d}.${m}.${y}"><Valute><CharCode>USD</CharCode><Nominal>1</Nominal><Value>80,0000</Value></Valute></ValCurs>`);
    });
    await new Promise<void>((r) => cbr.listen(0, '127.0.0.1', r));
    app = await createTestApp({ CBR_URL: `http://127.0.0.1:${(cbr.address() as AddressInfo).port}/XML_daily.asp` });
  });
  afterAll(async () => {
    await app.close();
    cbr.closeAllConnections();
    await new Promise<void>((r) => cbr.close(() => r()));
  });

  it('расчёт, сортировка в SQL и список курсов берут курс на сегодня; будущий виден только в истории', async () => {
    await resetDb(app);
    const api = await authedApi(app);
    const { PrismaService } = await import('../src/prisma/prisma.service');
    const prisma = app.get(PrismaService);
    await prisma.fxRate.createMany({
      data: [
        { currency: 'USD', rate: '80', rateDate: new Date(`${moscowDate()}T00:00:00Z`), source: 'ЦБ РФ (cbr.ru)' },
        { currency: 'USD', rate: '120', rateDate: new Date(`${moscowDate(1)}T00:00:00Z`), source: 'ЦБ РФ (cbr.ru)' },
      ],
    });
    const id = (await api().post('/api/products').send(validProduct()).expect(201)).body.id;
    const detail = (await api().get(`/api/products/${id}`).expect(200)).body;
    expect(detail.fx.rate).toBe('80');
    expect(detail.economics.contributionPerUnit).toBe('2500.00');
    expect((await api().get('/api/market/fx').expect(200)).body[0].rate).toBe('80');
    // рублёвый товар с доходом между вариантами курса: порядок SQL-сортировки должен соответствовать курсу 80
    await api().post('/api/products').send(validProduct({ sku: 'RUB-1', currency: 'RUB', purchasePrice: '9000' })).expect(201);
    const sorted = (await api().get('/api/products?sort=contributionPerUnit&order=desc').expect(200)).body.items;
    expect(sorted[0].sku).toBe('T-001'); // 2500 при курсе 80 против 1500 у RUB-1
    expect((await api().get('/api/market/fx/USD/history').expect(200)).body).toHaveLength(2);
  });

  it('загрузка запрашивает у ЦБ курс на сегодняшнюю дату по Москве', async () => {
    const api = await authedApi(app);
    urls.length = 0;
    await api().post('/api/market/fx/sync').expect(200);
    const [y, m, d] = moscowDate().split('-');
    expect(decodeURIComponent(urls[0])).toContain(`date_req=${d}/${m}/${y}`);
  });
});
