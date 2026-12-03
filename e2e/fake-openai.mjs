// Локальный фейковый сервер, совместимый с OpenAI Chat Completions, — только для E2E-тестов.
// Строит корректный JSON по присланным фактам; GET /__count возвращает число обращений.
import http from 'node:http';

const port = Number(process.env.FAKE_OPENAI_PORT ?? 4010);
let count = 0;

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/__count') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ count }));
    return;
  }
  let data = '';
  req.on('data', (c) => (data += c));
  req.on('end', () => {
    count++;
    const body = JSON.parse(data || '{}');
    const user = JSON.parse(body.messages.find((m) => m.role === 'user').content);
    const items = user.products.map((p) => {
      const price = `p${p.productId}.purchasePrice`;
      const margin = `p${p.productId}.marginPct`;
      const hasMargin = margin in user.facts;
      return {
        productId: p.productId,
        verdict: hasMargin ? 'TEST_SMALL_BATCH' : 'STUDY',
        confidence: hasMargin ? 'medium' : 'low',
        rationale: `Закупочная цена ${user.facts[price]}; ${hasMargin ? `маржинальность ${user.facts[margin]}` : 'маржинальность неизвестна'}.`,
        advantages: hasMargin ? [{ text: 'Маржинальность рассчитана программно', evidence: [margin] }] : [],
        risks: [{ text: 'Подтверждённых цен конкурентов мало', evidence: [`p${p.productId}.competitorOffers`] }],
        dataGaps: ['Спрос на рынке не оценивался'],
        nextActions: ['Проверить цены у второго поставщика'],
      };
    });
    const content = JSON.stringify({
      summary: 'Тестовый ответ фейкового LLM по присланным фактам.',
      items,
      comparison: items.length > 1 ? 'Сравнение по известным показателям.' : null,
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ model: 'fake-llm-e2e', choices: [{ message: { content } }], usage: { prompt_tokens: 900, completion_tokens: 150 } }));
  });
});

server.listen(port, process.env.FAKE_OPENAI_HOST ?? '127.0.0.1', () => console.log(`fake-openai on ${port}`));
