import { z } from 'zod';

const optionalNumber = z
  .string()
  .optional()
  .transform((v) => (v === undefined || v.trim() === '' ? undefined : Number(v)))
  .pipe(z.number().nonnegative().finite().optional());

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL обязателен'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  /** Секрет хранится только на сервере. Пусто — AI-раздел показывает инструкцию по настройке. */
  OPENAI_API_KEY: z.string().optional().transform((v) => (v && v.trim() ? v.trim() : undefined)),
  /** По документации OpenAI (проверено 2026-12-03) gpt-4o-mini объявлен устаревшим, рекомендованная замена — gpt-6-luna */
  OPENAI_MODEL: z.string().default('gpt-6-luna'),
  /** json_schema — Structured Outputs (strict); json_object — для совместимых эндпойнтов без него */
  AI_RESPONSE_FORMAT: z.enum(['json_schema', 'json_object']).default('json_schema'),
  /** reasoning_effort; пусто — для моделей gpt-6* отправляется low, для остальных не отправляется; omit — не отправлять */
  AI_REASONING_EFFORT: z
    .string()
    .optional()
    .transform((v) => (v && v.trim() ? v.trim() : undefined))
    .pipe(z.enum(['none', 'low', 'medium', 'high', 'xhigh', 'max', 'omit']).optional()),
  /** Передаётся в запрос только если задана: не все модели принимают temperature */
  AI_TEMPERATURE: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === '' ? undefined : Number(v)))
    .pipe(z.number().min(0).max(2).optional()),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
  AI_RETRY_BASE_MS: z.coerce.number().int().nonnegative().default(500),
  /** Максимум токенов ответа модели */
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(200).max(32000).default(8000),
  /** Максимальный размер пользовательского сообщения (символов) — защита от раздутого запроса */
  AI_MAX_INPUT_CHARS: z.coerce.number().int().min(1000).default(60000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  /** Лимит фактических обращений к провайдеру за 24 часа (с повторами; кэш не считается). Новый анализ не начинается, когда лимит выбран */
  AI_DAILY_RUN_LIMIT: z.coerce.number().int().positive().default(100),
  AI_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(5),
  /** Тарифы модели, USD за 1 млн токенов. Не заданы — стоимость показывается как «неизвестна». */
  OPENAI_PRICE_INPUT_PER_1M: optionalNumber,
  OPENAI_PRICE_OUTPUT_PER_1M: optionalNumber,
  GENERAL_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(300),
  CSV_MAX_BYTES: z.coerce.number().int().positive().default(1_048_576),
  CBR_URL: z.string().url().default('https://www.cbr.ru/scripts/XML_daily.asp'),
  CBR_FALLBACK_URL: z.string().url().default('https://www.cbr-xml-daily.ru/daily_json.js'),
  /** owner — закрытый режим владельца (вход обязателен); demo — публичный режим только для чтения */
  APP_MODE: z.enum(['owner', 'demo']).default('owner'),
  ADMIN_USERNAME: z.string().min(1).default('admin'),
  /** Пароль владельца (не менее 12 символов); при старте хэшируется в памяти. Лучше задавать ADMIN_PASSWORD_HASH. */
  ADMIN_PASSWORD: z.string().optional().transform((v) => (v && v.length > 0 ? v : undefined)),
  /** Хэш scrypt (npm run hash-password -w apps/api) */
  ADMIN_PASSWORD_HASH: z.string().optional().transform((v) => (v && v.length > 0 ? v : undefined)),
  SESSION_TTL_HOURS: z.coerce.number().positive().max(168).default(12),
  SESSION_IDLE_MINUTES: z.coerce.number().positive().max(1440).default(120),
  /** true — cookie только по HTTPS (обязательно при публичном развёртывании) */
  COOKIE_SECURE: z.string().optional().transform((v) => v === 'true' || v === '1'),
  /** Лимит запросов входа в минуту с одного адреса */
  LOGIN_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(10),
  LOGIN_MAX_FAILURES: z.coerce.number().int().positive().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().positive().default(15),
  AUTO_SEED_DEMO: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Некорректная конфигурация окружения: ${details}`);
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');
