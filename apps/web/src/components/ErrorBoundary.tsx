import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/** Последний рубеж: сбой отрисовки не должен оставлять пользователя с белым экраном */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Ошибка интерфейса', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div role="alert" className="mx-auto mt-20 max-w-md rounded-xl border border-line bg-surface p-6 text-center">
        <p className="text-base font-semibold">Что-то пошло не так</p>
        <p className="mt-2 text-sm text-muted">Произошла ошибка при отображении страницы. Данные не потеряны.</p>
        <button className="mt-4 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-accent-fg" onClick={() => location.assign('/')}>
          На главную
        </button>
      </div>
    );
  }
}
