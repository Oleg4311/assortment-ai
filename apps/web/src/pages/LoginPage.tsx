import { LockKeyhole } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Field, Input, Notice } from '../components/ui';
import { api, errorMessage, setCsrfToken } from '../lib/api';
import type { AuthState } from '../lib/auth';

export function LoginPage({ state, onDone }: { state: AuthState; onDone: () => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api<{ csrfToken: string }>('/auth/login', { method: 'POST', body: { username, password } });
      setCsrfToken(res.csrfToken);
      setPassword('');
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-line bg-surface p-6">
        <div className="mb-4 flex items-center gap-2">
          <span className="grid size-9 place-items-center rounded-lg bg-accent text-accent-fg">
            <LockKeyhole className="size-4" aria-hidden />
          </span>
          <div>
            <h1 className="text-base font-semibold">Ассортимент AI</h1>
            <p className="text-xs text-muted">Вход для владельца</p>
          </div>
        </div>
        {!state.configured ? (
          <Notice tone="warn">
            Вход не настроен на сервере. Задайте переменную окружения <span className="font-mono">ADMIN_PASSWORD</span> (не менее 12 символов) или{' '}
            <span className="font-mono">ADMIN_PASSWORD_HASH</span> и перезапустите API.
          </Notice>
        ) : (
          <form onSubmit={submit} className="space-y-3" aria-label="Вход">
            {error && <Notice tone="bad">{error}</Notice>}
            <Field label="Имя пользователя">
              <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
            </Field>
            <Field label="Пароль">
              <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            <Button type="submit" variant="primary" className="w-full" loading={loading}>
              Войти
            </Button>
          </form>
        )}
        <p className="mt-4 text-xs text-muted">Данные закупок и вызовы платного AI доступны только после входа.</p>
      </div>
    </main>
  );
}
