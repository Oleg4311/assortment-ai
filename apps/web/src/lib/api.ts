import { ApiError } from './api-error';

export { ApiError };

/** true — сборка статической демонстрации (GitHub Pages): сервера нет, ответы берутся из снимка */
export const STATIC_DEMO = import.meta.env.VITE_STATIC_DEMO === '1';

const BASE = import.meta.env.VITE_API_URL ?? '/api';

/** CSRF-токен текущей сессии (хранится только в памяти страницы; cookie сессии недоступна скриптам) */
let csrfToken: string | null = null;
export function setCsrfToken(token: string | null): void {
  csrfToken = token;
}

export const UNAUTHORIZED_EVENT = 'app:unauthorized';

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* не JSON */
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | null)?.error;
    if (res.status === 401) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    throw new ApiError(res.status, err?.code ?? 'HTTP_ERROR', err?.message ?? `Ошибка сервера (${res.status})`, err?.details);
  }
  return json as T;
}

export async function api<T>(path: string, init?: { method?: string; body?: unknown; form?: FormData }): Promise<T> {
  const method = init?.method ?? 'GET';
  if (STATIC_DEMO) {
    const { staticApi } = await import('../static-demo/adapter');
    return (await staticApi(path, method)) as T;
  }
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['x-csrf-token'] = csrfToken;
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: 'same-origin',
      body: init?.form ?? (init?.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Нет связи с сервером. Проверьте, что API запущен.');
  }
  return parse<T>(res);
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'VALIDATION_ERROR' && Array.isArray(e.details)) {
      return `${e.message}: ${(e.details as Array<{ field: string; message: string }>).map((d) => `${d.field} — ${d.message}`).join('; ')}`;
    }
    return e.message;
  }
  return e instanceof Error ? e.message : 'Неизвестная ошибка';
}
