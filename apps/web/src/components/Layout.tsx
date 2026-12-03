import { BarChart3, Bot, GitCompare, History, LayoutDashboard, Menu, Moon, Package, Globe, Sun, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { STATIC_DEMO } from '../lib/api';
import { useAuth } from '../lib/auth';
import { Badge, cx } from './ui';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/catalog', label: 'Каталог', icon: Package },
  { to: '/compare', label: 'Сравнение', icon: GitCompare },
  { to: '/ai', label: 'AI-анализ', icon: Bot },
  { to: '/history', label: 'История анализа', icon: History },
  { to: '/market', label: 'Рынок и источники', icon: Globe },
];

function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('theme', dark ? 'dark' : 'light');
    } catch {
      /* localStorage недоступен */
    }
  }, [dark]);
  return { dark, toggle: () => setDark((d) => !d) };
}

export function Layout() {
  const { dark, toggle } = useTheme();
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);

  const nav = (
    <nav aria-label="Основная навигация" className="flex flex-col gap-1 p-3">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cx(
              'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-surface2 hover:text-fg',
            )
          }
        >
          <Icon className="size-4" aria-hidden />
          {label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-line bg-surface lg:flex">
        <Brand />
        {nav}
        <p className="mt-auto p-4 text-xs text-muted">Расчёты выполняет код, а не нейросеть. LLM только интерпретирует факты.</p>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 bg-black/50 lg:hidden" onClick={() => setOpen(false)}>
          <aside className="h-full w-64 bg-surface" onClick={(e) => e.stopPropagation()}>
            <Brand />
            {nav}
          </aside>
        </div>
      )}

      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface/90 px-4 py-2.5 backdrop-blur lg:px-6">
          <button className="rounded-lg p-1.5 text-muted hover:bg-surface2 lg:hidden" onClick={() => setOpen((o) => !o)} aria-label="Меню">
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <span className="text-sm font-semibold lg:hidden">Ассортимент AI</span>
          <span className="hidden text-sm text-muted lg:block">Оценка закупок: 3D-принтеры, филамент, комплектующие</span>
          <div className="flex items-center gap-2">
            {auth.state.readOnly ? (
              <Badge tone="warn" title="Публичная демонстрация: данные вымышленные и доступны только для чтения">
                ДЕМО · только чтение
              </Badge>
            ) : (
              <button onClick={() => void auth.logout()} className="rounded-lg border border-line px-2.5 py-1.5 text-sm text-muted hover:bg-surface2 hover:text-fg">
                Выйти
              </button>
            )}
          <button
            onClick={toggle}
            aria-label={dark ? 'Включить светлую тему' : 'Включить тёмную тему'}
            className="rounded-lg border border-line p-2 text-muted hover:bg-surface2 hover:text-fg"
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] px-4 py-5 lg:px-6">
          {STATIC_DEMO && (
            <p className="mb-4 rounded-lg bg-warn-soft px-3 py-2 text-sm text-warn" data-testid="static-banner">
              Статическая демонстрация: сервера нет, показан снимок демонстрационного режима (вымышленные товары, курсы ЦБ РФ на дату снимка). Изменения и платный AI отключены. Исходный код и полная версия — на{' '}
              <a className="font-medium underline" href="https://github.com/Oleg4311/assortment-ai">
                GitHub
              </a>
              .
            </p>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2 border-b border-line px-4 py-3.5">
      <span className="grid size-8 place-items-center rounded-lg bg-accent text-white">
        <BarChart3 className="size-4" aria-hidden />
      </span>
      <div className="leading-tight">
        <p className="text-sm font-semibold">Ассортимент AI</p>
        <p className="text-xs text-muted">Assortment Intelligence</p>
      </div>
    </div>
  );
}
