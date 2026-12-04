import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AnalysisRun, Prisma } from '@prisma/client';
import { z } from 'zod';
import { AnalyticsService } from '../analytics/analytics.service';
import { AppError, notFound } from '../common/errors';
import { parseWith } from '../common/zod';
import { ENV, type Env } from '../config/env';
import { CALC_VERSION } from '../finance/finance';
import { PrismaService } from '../prisma/prisma.service';
import { buildAiInput, hashInput, type AiInput } from './facts';
import { OpenAiClient, type ChatMessage, type ChatResult } from './openai.client';
import { applyGuards, OutputValidationError, validateOutput, type AiResult } from './output';
import { buildRepairMessage, buildUserMessage, PROMPT_VERSION, SYSTEM_PROMPT } from './prompt';

export const analyzeSchema = z.object({
  productIds: z.array(z.number().int().positive()).min(1).max(10),
  /** true — игнорировать сохранённый результат для идентичных входных данных (платный повторный запрос) */
  force: z.boolean().default(false),
});

@Injectable()
export class AiService {
  private readonly inflight = new Map<string, Promise<ReturnType<AiService['serialize']>>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly analytics: AnalyticsService,
    private readonly client: OpenAiClient,
    @Inject(ENV) private readonly env: Env,
  ) {}

  status() {
    if (this.env.APP_MODE === 'demo') {
      return {
        configured: false,
        demo: true,
        model: 'demo-sample',
        promptVersion: PROMPT_VERSION,
        calcVersion: CALC_VERSION,
        costTrackingEnabled: false,
        rateLimitPerMinute: 0,
        dailyRunLimit: 0,
        message: 'Публичная демонстрация: вызовы платного AI отключены. В истории анализа доступен сохранённый демонстрационный пример.',
      };
    }
    return {
      demo: false,
      configured: this.client.configured,
      model: this.client.model,
      promptVersion: PROMPT_VERSION,
      calcVersion: CALC_VERSION,
      costTrackingEnabled: this.env.OPENAI_PRICE_INPUT_PER_1M !== undefined && this.env.OPENAI_PRICE_OUTPUT_PER_1M !== undefined,
      rateLimitPerMinute: this.env.AI_RATE_LIMIT_PER_MIN,
      dailyRunLimit: this.env.AI_DAILY_RUN_LIMIT,
      message: this.client.configured
        ? null
        : 'AI-анализ не настроен: задайте OPENAI_API_KEY в серверном окружении (см. .env.example) и перезапустите API. Остальные разделы работают без ключа.',
    };
  }

  async analyze(body: unknown) {
    const data = parseWith(analyzeSchema, body);
    if (!this.client.configured) await this.client.chat([]); // бросает AI_NOT_CONFIGURED
    const ids = [...new Set(data.productIds)];
    const contexts = await this.analytics.context(ids);
    if (contexts.length !== ids.length) throw notFound('Один из товаров');
    const input = buildAiInput(contexts);
    const inputHash = hashInput(input, PROMPT_VERSION, this.client.model);

    if (!data.force) {
      const cached = await this.prisma.analysisRun.findFirst({
        where: { inputHash, status: 'SUCCESS' },
        orderBy: { createdAt: 'desc' },
      });
      if (cached) return { ...this.serialize(cached, true), cached: true };
    }
    const pending = this.inflight.get(inputHash);
    if (pending) return { ...(await pending), cached: true };

    const job = this.run(ids, input, inputHash).finally(() => this.inflight.delete(inputHash));
    this.inflight.set(inputHash, job);
    return { ...(await job), cached: false };
  }

  private async run(ids: number[], input: AiInput, inputHash: string) {
    const since = new Date(Date.now() - 24 * 3600 * 1000);
    // считаются фактические обращения к провайдеру (с повторами и неудачами), а не только запуски
    const used = (await this.prisma.analysisRun.aggregate({ _sum: { attempts: true }, where: { createdAt: { gte: since } } }))._sum.attempts ?? 0;
    if (used >= this.env.AI_DAILY_RUN_LIMIT) {
      throw new AppError(
        HttpStatus.TOO_MANY_REQUESTS,
        'AI_BUDGET_EXCEEDED',
        `Достигнут суточный лимит обращений к модели (${this.env.AI_DAILY_RUN_LIMIT}). Одинаковые запросы по-прежнему берутся из кэша.`,
      );
    }
    const userMessage = buildUserMessage(input);
    if (userMessage.length > this.env.AI_MAX_INPUT_CHARS) {
      throw new AppError(HttpStatus.PAYLOAD_TOO_LARGE, 'AI_INPUT_TOO_LARGE', 'Слишком много данных для одного запроса: выберите меньше товаров.');
    }
    const started = Date.now();
    const messages: ChatMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userMessage },
    ];
    let promptTokens: number | null = null;
    let completionTokens: number | null = null;
    let attempts = 0;
    let model = this.client.model;
    const addUsage = (r: ChatResult) => {
      attempts += r.attempts;
      model = r.model;
      if (r.promptTokens !== null) promptTokens = (promptTokens ?? 0) + r.promptTokens;
      if (r.completionTokens !== null) completionTokens = (completionTokens ?? 0) + r.completionTokens;
    };
    const finish = async (status: 'SUCCESS' | 'FAILED', result: AiResult | null, error: string | null) => {
      const row = await this.prisma.analysisRun.create({
        data: {
          productIds: ids,
          inputHash,
          input: input as unknown as Prisma.InputJsonValue,
          calcVersion: CALC_VERSION,
          promptVersion: PROMPT_VERSION,
          model,
          status,
          result: result ? (result as unknown as Prisma.InputJsonValue) : Prisma.JsonNull,
          error,
          sources: input.sources as unknown as Prisma.InputJsonValue,
          durationMs: Date.now() - started,
          promptTokens,
          completionTokens,
          costUsd: this.cost(promptTokens, completionTokens),
          attempts,
        },
      });
      return row;
    };

    try {
      let reply = await this.client.chat(messages);
      addUsage(reply);
      let problems: string[] = [];
      for (let repair = 0; repair < 2; repair++) {
        if (reply.refusal) throw new AppError(HttpStatus.BAD_GATEWAY, 'AI_REFUSED', `Модель отказалась отвечать: ${reply.refusal.slice(0, 200)}`);
        if (reply.finishReason === 'length') {
          throw new AppError(
            HttpStatus.BAD_GATEWAY,
            'AI_OUTPUT_TRUNCATED',
            'Ответ модели обрезан по лимиту токенов. Увеличьте AI_MAX_OUTPUT_TOKENS, уменьшите число товаров или AI_REASONING_EFFORT.',
          );
        }
        try {
          const raw = JSON.parse(reply.content) as unknown;
          const valid = validateOutput(raw, input);
          const row = await finish('SUCCESS', applyGuards(valid, input), null);
          return this.serialize(row, true);
        } catch (e) {
          if (e instanceof SyntaxError) problems = ['ответ не является корректным JSON'];
          else if (e instanceof OutputValidationError) problems = e.problems;
          else throw e;
        }
        if (repair === 1) break;
        messages.push({ role: 'assistant', content: reply.content }, { role: 'user', content: buildRepairMessage(problems) });
        reply = await this.client.chat(messages);
        addUsage(reply);
      }
      throw new AppError(
        HttpStatus.BAD_GATEWAY,
        'AI_INVALID_OUTPUT',
        `Модель вернула ответ, не прошедший проверку: ${problems.join('; ')}`,
      );
    } catch (e) {
      attempts += (e as { attempts?: number }).attempts ?? 0;
      const err =
        e instanceof AppError ? e : new AppError(HttpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL', 'Внутренняя ошибка AI-анализа');
      if (err.code !== 'AI_NOT_CONFIGURED') await finish('FAILED', null, `${err.code}: ${err.message}`);
      throw err;
    }
  }

  private cost(promptTokens: number | null, completionTokens: number | null): string | null {
    const pin = this.env.OPENAI_PRICE_INPUT_PER_1M;
    const pout = this.env.OPENAI_PRICE_OUTPUT_PER_1M;
    if (pin === undefined || pout === undefined || promptTokens === null || completionTokens === null) return null;
    return ((promptTokens * pin + completionTokens * pout) / 1_000_000).toFixed(6);
  }

  serialize(r: AnalysisRun, withInput: boolean) {
    return {
      id: r.id,
      productIds: r.productIds,
      status: r.status,
      result: r.result as AiResult | null,
      error: r.error,
      model: r.model,
      promptVersion: r.promptVersion,
      calcVersion: r.calcVersion,
      sources: r.sources as unknown as AiInput['sources'],
      durationMs: r.durationMs,
      promptTokens: r.promptTokens,
      completionTokens: r.completionTokens,
      costUsd: r.costUsd?.toString() ?? null,
      attempts: r.attempts,
      inputHash: r.inputHash,
      createdAt: r.createdAt.toISOString(),
      ...(withInput ? { input: r.input as unknown as AiInput } : {}),
    };
  }

  async listRuns(rawProductId?: string) {
    const productId = rawProductId ? Number(rawProductId) : undefined;
    const rows = await this.prisma.analysisRun.findMany({
      where: productId ? { productIds: { has: productId } } : {},
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => ({ ...this.serialize(r, false), brief: this.brief(r) }));
  }

  /** Краткая сводка запуска для списка/сравнения версий: вердикт и маржинальность по каждому товару */
  private brief(r: AnalysisRun) {
    const result = r.result as AiResult | null;
    const facts = (r.input as unknown as AiInput).facts ?? {};
    const names = new Map(((r.input as unknown as AiInput).products ?? []).map((p) => [p.productId, p]));
    return (result?.items ?? []).map((i) => ({
      productId: i.productId,
      sku: names.get(i.productId)?.sku ?? null,
      name: names.get(i.productId)?.name ?? null,
      verdict: i.verdict,
      confidence: i.confidence,
      marginPct: facts[`p${i.productId}.marginPct`] ?? null,
      sellPrice: facts[`p${i.productId}.sellPrice`] ?? null,
    }));
  }

  async getRun(id: number) {
    const r = await this.prisma.analysisRun.findUnique({ where: { id } });
    if (!r) throw notFound('Запуск анализа');
    return this.serialize(r, true);
  }
}
