import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import http from 'node:http';
import request from 'supertest';
import type { AddressInfo } from 'node:net';

/** Создаёт приложение. Переменные окружения нужно задать ДО вызова (конфиг читается при импорте модуля). */
export async function createTestApp(env: Record<string, string> = {}): Promise<INestApplication> {
  // Файлы тестов выполняются в одном процессе: сбрасываем конфигурацию, чтобы окружение не «протекало» между наборами
  for (const key of Object.keys(process.env)) {
    if (/^(APP_MODE|ADMIN_|SESSION_|LOGIN_|COOKIE_|OPENAI_|AI_|CBR_|TRUST_PROXY|STATIC_|CSV_|AUTO_SEED)/.test(key)) delete process.env[key];
  }
  process.env.GENERAL_RATE_LIMIT_PER_MIN = '100000';
  process.env.ADMIN_PASSWORD = TEST_PASSWORD;
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/setup-app');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication();
  setupApp(app, 'http://localhost');
  try {
    await app.init();
  } catch (e) {
    await app.close().catch(() => undefined);
    throw e;
  }
  return app;
}

export async function resetDb(app: INestApplication): Promise<void> {
  const { PrismaService } = await import('../src/prisma/prisma.service');
  const prisma = app.get(PrismaService);
  await prisma.$executeRawUnsafe(
    'TRUNCATE "AnalysisRun","MarketObservation","Product","Supplier","FxRate" RESTART IDENTITY CASCADE',
  );
}

export const validProduct = (over: Record<string, unknown> = {}) => ({
  sku: 'T-001',
  name: 'Тестовый принтер',
  category: 'PRINTER',
  brand: 'TestBrand',
  model: 'M1',
  purchasePrice: '100',
  currency: 'USD',
  sellPrice: '15000',
  supplierName: 'Поставщик 1',
  logisticsCost: '500',
  dutyPct: '10',
  commissionPct: '12',
  adCost: '300',
  taxPct: '6',
  otherCost: '200',
  ...over,
});

export interface FakeOpenAi {
  url: string;
  requests: Array<{ body: { messages: Array<{ role: string; content: string }>; model: string }; auth: string | undefined }>;
  handler: (req: number, body: FakeOpenAi['requests'][number]['body']) => { status?: number; headers?: Record<string, string>; json?: unknown; delayMs?: number; raw?: string };
  close: () => Promise<void>;
}

/** Локальный фейковый сервер, совместимый с Chat Completions — для проверки обработки ошибок и ответов */
export async function startFakeOpenAi(): Promise<FakeOpenAi> {
  const fake: FakeOpenAi = {
    url: '',
    requests: [],
    handler: () => ({ status: 500 }),
    close: async () => undefined,
  };
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      const body = JSON.parse(data || '{}');
      fake.requests.push({ body, auth: req.headers.authorization });
      const out = fake.handler(fake.requests.length, body);
      setTimeout(() => {
        res.writeHead(out.status ?? 200, { 'content-type': 'application/json', ...(out.headers ?? {}) });
        res.end(out.raw ?? JSON.stringify(out.json ?? {}));
      }, out.delayMs ?? 0);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  fake.close = () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); });
  return fake;
}

/** Строит корректный ответ модели по присланным фактам: цитирует существующие ключи */
export function validCompletion(body: FakeOpenAi['requests'][number]['body'], usage = { prompt_tokens: 1000, completion_tokens: 200 }) {
  const user = JSON.parse(body.messages.find((m) => m.role === 'user')!.content) as {
    products: Array<{ productId: number }>;
    facts: Record<string, string>;
  };
  const items = user.products.map((p) => {
    const key = `p${p.productId}.purchasePrice`;
    return {
      productId: p.productId,
      verdict: 'TEST_SMALL_BATCH',
      confidence: 'high',
      rationale: `Закупочная цена известна (${user.facts[key]}), маржинальность рассчитана программно.`,
      advantages: [{ text: 'Известна закупочная цена', evidence: [key] }],
      risks: [{ text: 'Мало данных о рынке', evidence: [`p${p.productId}.competitorOffers`] }],
      dataGaps: ['Нет подтверждённого спроса'],
      nextActions: ['Запросить цены у второго поставщика'],
    };
  });
  return {
    model: 'fake-model-1',
    choices: [{ message: { content: JSON.stringify({ summary: 'Тестовый вывод', items, comparison: items.length > 1 ? 'Сравнение' : null }) } }],
    usage,
  };
}

export const TEST_PASSWORD = 'test-admin-password-123';

export interface ApiClient {
  get: (url: string) => request.Test;
  post: (url: string) => request.Test;
  put: (url: string) => request.Test;
  patch: (url: string) => request.Test;
  delete: (url: string) => request.Test;
  csrfToken: string;
}

/** Клиент владельца: входит по паролю, хранит cookie сессии и подставляет CSRF-токен в изменяющие запросы */
export async function authedApi(app: INestApplication): Promise<() => ApiClient> {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/auth/login').send({ username: 'admin', password: process.env.ADMIN_PASSWORD ?? TEST_PASSWORD }).expect(200);
  const csrf = res.body.csrfToken as string;
  const client: ApiClient = {
    get: (u) => agent.get(u),
    post: (u) => agent.post(u).set('x-csrf-token', csrf),
    put: (u) => agent.put(u).set('x-csrf-token', csrf),
    patch: (u) => agent.patch(u).set('x-csrf-token', csrf),
    delete: (u) => agent.delete(u).set('x-csrf-token', csrf),
    csrfToken: csrf,
  };
  return () => client;
};

/** Очистка базы без запуска приложения — для тестов, где конфигурация приложения должна быть единственной в файле */
export async function resetDbDirect(): Promise<void> {
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  await prisma.$executeRawUnsafe('TRUNCATE "AnalysisRun","MarketObservation","Product","Supplier","FxRate" RESTART IDENTITY CASCADE');
  await prisma.$disconnect();
}
