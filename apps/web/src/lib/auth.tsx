import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { api, setCsrfToken, UNAUTHORIZED_EVENT } from './api';

export interface AuthState {
  mode: 'owner' | 'demo';
  authenticated: boolean;
  /** true — публичная демонстрация: данные только для чтения */
  readOnly: boolean;
  configured: boolean;
  csrfToken: string | null;
}

interface AuthContextValue {
  state: AuthState;
  logout: () => Promise<void>;
  refresh: () => Promise<unknown>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const READ_ONLY_HINT = 'Недоступно в демонстрационном режиме (только чтение)';

export function AuthProvider({ children, fallback, loginView }: { children: ReactNode; fallback: ReactNode; loginView: (s: AuthState, onDone: () => void) => ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['auth-me'], queryFn: () => api<AuthState>('/auth/me'), staleTime: 0, retry: 0 });

  useEffect(() => {
    setCsrfToken(q.data?.csrfToken ?? null);
  }, [q.data]);

  useEffect(() => {
    const onUnauthorized = () => {
      setCsrfToken(null);
      qc.invalidateQueries({ queryKey: ['auth-me'] });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [qc]);

  const value = useMemo<AuthContextValue | null>(() => {
    if (!q.data) return null;
    return {
      state: q.data,
      refresh: () => qc.invalidateQueries({ queryKey: ['auth-me'] }),
      logout: async () => {
        await api<void>('/auth/logout', { method: 'POST' }).catch(() => undefined);
        setCsrfToken(null);
        // кэш чужих данных удаляется, а состояние авторизации перезапрашивается активными подписчиками
        qc.removeQueries({ predicate: (query) => query.queryKey[0] !== 'auth-me' });
        await qc.resetQueries({ queryKey: ['auth-me'] });
      },
    };
  }, [q.data, qc]);

  if (q.isLoading) return <>{fallback}</>;
  if (q.error || !value) {
    return (
      <div role="alert" className="mx-auto mt-24 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
        <p className="font-semibold">Сервер недоступен</p>
        <p className="mt-2 text-sm text-muted">Не удалось получить состояние авторизации. Проверьте, что API запущен, и обновите страницу.</p>
        <button className="mt-4 rounded-lg border border-line px-3 py-1.5 text-sm" onClick={() => q.refetch()}>
          Повторить
        </button>
      </div>
    );
  }
  if (value.state.mode === 'owner' && !value.state.authenticated) {
    return <>{loginView(value.state, () => void value.refresh())}</>;
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth вне AuthProvider');
  return ctx;
}

/** Удобный флаг: интерфейс только для чтения (публичная демонстрация) */
export function useReadOnly(): boolean {
  return useAuth().state.readOnly;
}
