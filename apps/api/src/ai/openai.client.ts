import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../common/errors';
import { ENV, type Env } from '../config/env';
import { OUTPUT_JSON_SCHEMA } from './output';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatResult {
  content: string;
  promptTokens: number | null;
  completionTokens: number | null;
  model: string;
  finishReason: string | null;
  refusal: string | null;
  attempts: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Тонкий клиент OpenAI Chat Completions (fetch). Ключ — только из серверного окружения.
 * Таймаут, ограниченные повторы при 429/5xx/сетевых сбоях с экспоненциальной паузой (с учётом Retry-After).
 */
@Injectable()
export class OpenAiClient {
  private readonly logger = new Logger(OpenAiClient.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  get configured(): boolean {
    return Boolean(this.env.OPENAI_API_KEY);
  }

  get model(): string {
    return this.env.OPENAI_MODEL;
  }

  async chat(messages: ChatMessage[]): Promise<ChatResult> {
    if (!this.env.OPENAI_API_KEY) {
      throw new AppError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'AI_NOT_CONFIGURED',
        'AI-анализ не настроен: задайте OPENAI_API_KEY в серверном окружении (см. .env.example) и перезапустите API.',
      );
    }
    const max = this.env.AI_MAX_RETRIES;
    let lastError: AppError | null = null;
    let made = 0;
    for (let attempt = 0; attempt <= max; attempt++) {
      made = attempt + 1;
      try {
        return { ...(await this.once(messages)), attempts: attempt + 1 };
      } catch (e) {
        if (!(e instanceof UpstreamError)) throw e;
        lastError = e.toAppError();
        if (!e.retriable || attempt === max) break;
        const wait = Math.min(e.retryAfterMs ?? this.env.AI_RETRY_BASE_MS * 2 ** attempt, 10_000);
        this.logger.warn(`OpenAI: ${e.message}; повтор ${attempt + 1}/${max} через ${wait} мс`);
        await sleep(wait);
      }
    }
    // число фактических обращений нужно для истории и суточного лимита расходов
    throw Object.assign(lastError!, { attempts: made });
  }

  private get reasoningEffort(): string | undefined {
    const v = this.env.AI_REASONING_EFFORT;
    if (v === 'omit') return undefined;
    return v ?? (this.env.OPENAI_MODEL.startsWith('gpt-6') ? 'low' : undefined);
  }

  private responseFormat() {
    return this.env.AI_RESPONSE_FORMAT === 'json_object'
      ? { type: 'json_object' }
      : { type: 'json_schema', json_schema: { name: 'procurement_analysis', strict: true, schema: OUTPUT_JSON_SCHEMA } };
  }

  private async once(messages: ChatMessage[]): Promise<Omit<ChatResult, 'attempts'>> {
    let res: Response;
    try {
      res = await fetch(`${this.env.OPENAI_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: this.env.OPENAI_MODEL,
          messages,
          ...(this.env.AI_TEMPERATURE === undefined ? {} : { temperature: this.env.AI_TEMPERATURE }),
          max_completion_tokens: this.env.AI_MAX_OUTPUT_TOKENS,
          response_format: this.responseFormat(),
          ...(this.reasoningEffort ? { reasoning_effort: this.reasoningEffort } : {}),
        }),
        signal: AbortSignal.timeout(this.env.AI_TIMEOUT_MS),
      });
    } catch (e) {
      const name = (e as { name?: string } | null)?.name; // duck typing: DOMException может быть из другого realm
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new UpstreamError(`таймаут ${this.env.AI_TIMEOUT_MS} мс`, 'AI_TIMEOUT', HttpStatus.GATEWAY_TIMEOUT, false);
      }
      throw new UpstreamError(`сетевая ошибка: ${e instanceof Error ? e.message : String(e)}`, 'AI_UPSTREAM', HttpStatus.BAD_GATEWAY, true);
    }
    if (!res.ok) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const body = await res.text().catch(() => '');
      const detail = safeErrorMessage(body);
      if (res.status === 429) {
        throw new UpstreamError(`лимит запросов OpenAI (429)${detail}`, 'AI_UPSTREAM_RATE_LIMITED', HttpStatus.TOO_MANY_REQUESTS, true, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined);
      }
      if (res.status === 401 || res.status === 403) {
        throw new UpstreamError('ключ OpenAI отклонён (проверьте OPENAI_API_KEY)', 'AI_AUTH', HttpStatus.BAD_GATEWAY, false);
      }
      throw new UpstreamError(`ошибка OpenAI ${res.status}${detail}`, 'AI_UPSTREAM', HttpStatus.BAD_GATEWAY, res.status >= 500);
    }
    const json = (await res.json().catch(() => null)) as {
      model?: string;
      choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    } | null;
    const choice = json?.choices?.[0];
    const content = choice?.message?.content ?? '';
    const finishReason = choice?.finish_reason ?? null;
    const refusal = choice?.message?.refusal ?? null;
    // отказ и обрезка по лимиту возвращаются вызывающему: токены уже потрачены и должны попасть в историю
    if (!content && !refusal && finishReason !== 'length') throw new UpstreamError('пустой ответ модели', 'AI_UPSTREAM', HttpStatus.BAD_GATEWAY, true);
    return {
      content,
      promptTokens: json?.usage?.prompt_tokens ?? null,
      completionTokens: json?.usage?.completion_tokens ?? null,
      model: json?.model ?? this.env.OPENAI_MODEL,
      finishReason,
      refusal,
    };
  }
}

function safeErrorMessage(body: string): string {
  try {
    const m = (JSON.parse(body) as { error?: { message?: string } }).error?.message;
    return m ? `: ${m.slice(0, 200)}` : '';
  } catch {
    return '';
  }
}

class UpstreamError extends Error {
  constructor(
    message: string,
    private readonly code: string,
    private readonly status: number,
    readonly retriable: boolean,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }

  toAppError(): AppError {
    return new AppError(this.status, this.code, `AI-сервис: ${this.message}`);
  }
}
