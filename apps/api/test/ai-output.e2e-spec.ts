import { INestApplication } from '@nestjs/common';
import { authedApi, createTestApp, resetDb, startFakeOpenAi, validCompletion, validProduct, type FakeOpenAi } from './helpers';

describe('AI: формат запроса, обрезанные ответы и выдуманные числа', () => {
  let app: INestApplication;
  let fake: FakeOpenAi;
  let id: number;
  let api: Awaited<ReturnType<typeof authedApi>>;

  beforeAll(async () => {
    fake = await startFakeOpenAi();
    app = await createTestApp({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: fake.url, OPENAI_MODEL: 'gpt-6-luna', AI_RATE_LIMIT_PER_MIN: '1000' });
    api = await authedApi(app);
  });
  afterAll(async () => {
    await app.close();
    await fake.close();
  });
  beforeEach(async () => {
    await resetDb(app);
    fake.requests.length = 0;
    fake.handler = (_n, body) => ({ json: validCompletion(body) });
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '80' }).expect(200);
    id = (await api().post('/api/products').send(validProduct()).expect(201)).body.id;
  });

  const withContent = (mutate: (c: { summary: string; items: Array<{ rationale: string; verdict: string; confidence: string; nextActions: string[] }> }) => void) => {
    fake.handler = (_n, body) => {
      const completion = validCompletion(body);
      const content = JSON.parse(completion.choices[0].message.content);
      mutate(content);
      return { json: { ...completion, choices: [{ message: { content: JSON.stringify(content) } }] } };
    };
  };

  it('для gpt-6-luna отправляется Structured Outputs (json_schema, strict) и reasoning_effort; temperature не передаётся', async () => {
    await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(200);
    const body = fake.requests[0].body as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(body.response_format.type).toBe('json_schema');
    expect(body.response_format.json_schema.strict).toBe(true);
    expect(body.reasoning_effort).toBe('low');
    expect(body.temperature).toBeUndefined();
    // strict-режим: каждый объект закрыт и все его свойства обязательны
    const walk = (s: Record<string, any>) => { // eslint-disable-line @typescript-eslint/no-explicit-any
      if (s.type === 'object') {
        expect(s.additionalProperties).toBe(false);
        expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
        Object.values(s.properties).forEach((p) => walk(p as Record<string, unknown>));
      }
      if (s.items) walk(s.items);
    };
    walk(body.response_format.json_schema.schema);
  });

  it('обрезанный по лимиту токенов ответ — понятная ошибка без платного «исправления»', async () => {
    fake.handler = () => ({ json: { choices: [{ finish_reason: 'length', message: { content: '{"summary":"обор' } }], usage: { prompt_tokens: 10, completion_tokens: 8000 } } });
    const res = await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(502);
    expect(res.body.error.code).toBe('AI_OUTPUT_TRUNCATED');
    expect(fake.requests).toHaveLength(1);
    const runs = (await api().get('/api/ai/runs').expect(200)).body;
    expect(runs[0]).toMatchObject({ status: 'FAILED', completionTokens: 8000 });
  });

  it('отказ модели (refusal) — понятная ошибка без повторов', async () => {
    fake.handler = () => ({ json: { choices: [{ finish_reason: 'stop', message: { content: null, refusal: 'не могу помочь' } }] } });
    expect((await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(502)).body.error.code).toBe('AI_REFUSED');
    expect(fake.requests).toHaveLength(1);
  });

  it('выдуманные показатели в тексте помечаются, уверенность снижается, «тестовая закупка» отменяется', async () => {
    withContent((c) => {
      c.items[0].rationale = 'Спрос оценивается в 5000 штук в месяц, ожидаемая прибыль 120 000 ₽ и рост рынка 35 %.';
    });
    const res = await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(200);
    const guards = res.body.result.guards.join(' ');
    expect(guards).toMatch(/нет среди фактов/);
    expect(guards).toContain('5000');
    expect(guards).toContain('120000');
    expect(guards).toContain('35');
    expect(res.body.result.items[0]).toMatchObject({ confidence: 'low', verdict: 'STUDY' });
    expect(res.body.result.unverifiedNumbers).toEqual(expect.arrayContaining(['5000', '120000', '35']));
  });

  it('числа из фактов (в том числе округлённые и в русском формате) и мелкие счётчики не считаются выдумкой', async () => {
    withContent((c) => {
      c.summary = 'Маржинальность 16,67 % при цене 15 000 ₽.';
      c.items[0].rationale = 'Маржинальность около 17 %, закупка 100 USD, курс 80 ₽, себестоимость 9 300,00 ₽.';
      c.items[0].nextActions = ['Проверить цены у 2 поставщиков', 'Повторить анализ через 3 дня'];
    });
    const res = await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(200);
    expect(res.body.result.unverifiedNumbers).toEqual([]);
    expect(res.body.result.guards.join(' ')).not.toMatch(/нет среди фактов/);
  });

  it('при неизвестных расходах факты помечены как границы, а не точные значения', async () => {
    const ap = (await api().post('/api/products').send(validProduct({ sku: 'AP', logisticsCost: null })).expect(201)).body.id;
    const res = await api().post('/api/ai/analyze').send({ productIds: [ap] }).expect(200);
    expect(res.body.input.facts[`p${ap}.breakEvenPrice`]).toMatch(/нижняя граница/);
    expect(res.body.input.facts[`p${ap}.landedCost`]).toMatch(/нижняя граница/);
    expect(res.body.input.facts[`p${ap}.marginPct`]).toMatch(/верхняя граница/);
  });
});
