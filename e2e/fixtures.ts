import { test as base, expect, type APIResponse, type Page } from '@playwright/test';

export const PASSWORD = 'e2e-admin-password-123';
export const API = '/api';

export interface OwnerApi {
  get(url: string): Promise<APIResponse>;
  post(url: string, opts?: { data?: unknown }): Promise<APIResponse>;
  put(url: string, opts?: { data?: unknown }): Promise<APIResponse>;
  delete(url: string): Promise<APIResponse>;
}

/** Вход владельца в контексте браузера: cookie сессии общая для страницы и вспомогательных API-вызовов */
export async function loginOwner(page: Page): Promise<OwnerApi> {
  const res = await page.request.post(`${API}/auth/login`, { data: { username: 'admin', password: PASSWORD } });
  expect(res.status()).toBe(200);
  const csrf = ((await res.json()) as { csrfToken: string }).csrfToken;
  const headers = { 'x-csrf-token': csrf };
  return {
    get: (u) => page.request.get(u),
    post: (u, o) => page.request.post(u, { ...o, headers }),
    put: (u, o) => page.request.put(u, { ...o, headers }),
    delete: (u) => page.request.delete(u, { headers }),
  };
}

export const test = base.extend<{ api: OwnerApi }>({
  api: [
    async ({ page }, use) => {
      await use(await loginOwner(page));
    },
    { auto: true },
  ],
});

export { expect };
