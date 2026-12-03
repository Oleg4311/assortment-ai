import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AuthProvider } from './lib/auth';
import { LoginPage } from './pages/LoginPage';
import { Spinner } from './components/ui';
import './index.css';
import { AiPage } from './pages/AiPage';
import { CatalogPage } from './pages/CatalogPage';
import { ComparePage } from './pages/ComparePage';
import { DashboardPage } from './pages/DashboardPage';
import { HistoryPage } from './pages/HistoryPage';
import { MarketPage } from './pages/MarketPage';
import { ProductPage } from './pages/ProductPage';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '') || undefined}>
        <AuthProvider fallback={<Spinner />} loginView={(s, done) => <LoginPage state={s} onDone={done} />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<DashboardPage />} />
            <Route path="catalog" element={<CatalogPage />} />
            <Route path="products/:id" element={<ProductPage />} />
            <Route path="compare" element={<ComparePage />} />
            <Route path="ai" element={<AiPage />} />
            <Route path="history" element={<HistoryPage />} />
            <Route path="market" element={<MarketPage />} />
            <Route path="*" element={<p className="py-20 text-center text-muted">Страница не найдена</p>} />
          </Route>
        </Routes>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
