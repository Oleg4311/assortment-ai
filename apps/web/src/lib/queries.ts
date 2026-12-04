import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import type {
  Assessment,
  AssessmentOverview,
  AiRun,
  AiStatus,
  CompareItem,
  Dashboard,
  FxInfo,
  ImportReport,
  MarketView,
  Observation,
  Paged,
  Product,
  ProductDetail,
  ProductListItem,
  Scenario,
  SourceDescriptor,
  Economics,
} from './types';

export const keys = {
  dashboard: ['dashboard'] as const,
  products: (qs: string) => ['products', qs] as const,
  product: (id: number) => ['product', id] as const,
  market: (id: number) => ['market', id] as const,
  fx: ['fx'] as const,
  sources: ['sources'] as const,
  aiStatus: ['ai-status'] as const,
  aiRuns: (productId?: number) => ['ai-runs', productId ?? 'all'] as const,
  compare: (ids: string) => ['compare', ids] as const,
};

export const useDashboard = () => useQuery({ queryKey: keys.dashboard, queryFn: () => api<Dashboard>('/analytics/dashboard') });
export const useProducts = (qs: string) =>
  useQuery({ queryKey: keys.products(qs), queryFn: () => api<Paged<ProductListItem>>(`/products?${qs}`), placeholderData: (prev) => prev });
export const useProduct = (id: number) => useQuery({ queryKey: keys.product(id), queryFn: () => api<ProductDetail>(`/products/${id}`) });
export const useMarket = (id: number) => useQuery({ queryKey: keys.market(id), queryFn: () => api<MarketView>(`/products/${id}/market`) });
export const useFx = () => useQuery({ queryKey: keys.fx, queryFn: () => api<FxInfo[]>('/market/fx') });
export const useSources = () => useQuery({ queryKey: keys.sources, queryFn: () => api<SourceDescriptor[]>('/market/sources') });
export const useAiStatus = () => useQuery({ queryKey: keys.aiStatus, queryFn: () => api<AiStatus>('/ai/status') });
export const useAiRuns = (productId?: number) =>
  useQuery({ queryKey: keys.aiRuns(productId), queryFn: () => api<AiRun[]>(`/ai/runs${productId ? `?productId=${productId}` : ''}`) });
export const useCompare = (ids: number[]) =>
  useQuery({
    queryKey: keys.compare(ids.join(',')),
    queryFn: () => api<CompareItem[]>(`/analytics/compare?ids=${ids.join(',')}`),
    enabled: ids.length >= 2,
  });
export const useScenario = (id: number, units: number, fixed: string) =>
  useQuery({
    queryKey: ['scenario', id, units, fixed],
    queryFn: () => api<{ economics: Economics; scenario: Scenario | null }>(`/products/${id}/scenario?units=${units}&fixedCosts=${encodeURIComponent(fixed || '0')}`),
    placeholderData: (prev) => prev,
  });

/** Любая запись в данных обновляет зависящие запросы */
export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useSaveProduct() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id?: number; body: Record<string, unknown> }) =>
      v.id ? api<Product>(`/products/${v.id}`, { method: 'PATCH', body: v.body }) : api<Product>('/products', { method: 'POST', body: v.body }),
    onSuccess: inv,
  });
}

export function useDeleteProduct() {
  const inv = useInvalidateAll();
  return useMutation({ mutationFn: (id: number) => api<void>(`/products/${id}`, { method: 'DELETE' }), onSuccess: inv });
}

export function useImport(path: string) {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { file: File; dryRun: boolean }) => {
      const form = new FormData();
      form.append('file', v.file);
      return api<ImportReport>(`${path}?dryRun=${v.dryRun}`, { method: 'POST', form });
    },
    onSuccess: (_d, v) => {
      if (!v.dryRun) inv();
    },
  });
}

export function useSaveObservation(productId: number) {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<Observation>(`/products/${productId}/observations`, { method: 'POST', body }),
    onSuccess: inv,
  });
}

export function useDeleteObservation(productId: number) {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (obsId: number) => api<void>(`/products/${productId}/observations/${obsId}`, { method: 'DELETE' }),
    onSuccess: inv,
  });
}

export function useSyncFx() {
  const inv = useInvalidateAll();
  return useMutation({ mutationFn: () => api<{ source: string; date: string }>('/market/fx/sync', { method: 'POST' }), onSuccess: inv });
}

export function useManualFx() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (body: { currency: string; rate: string }) => api<FxInfo>('/market/fx/manual', { method: 'PUT', body }),
    onSuccess: inv,
  });
}

export function useDemo() {
  const inv = useInvalidateAll();
  return {
    load: useMutation({ mutationFn: () => api<{ created: number }>('/demo/load', { method: 'POST' }), onSuccess: inv }),
    remove: useMutation({ mutationFn: () => api<{ products: number }>('/demo', { method: 'DELETE' }), onSuccess: inv }),
  };
}

export function useAnalyze() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { productIds: number[]; force: boolean }) => api<AiRun>('/ai/analyze', { method: 'POST', body: v }),
    onSettled: inv,
  });
}

export const useAssessment = (id: number) => useQuery({ queryKey: ['assessment', id], queryFn: () => api<Assessment>(`/analytics/assessments/${id}`) });
export const useAssessments = (ids?: number[]) =>
  useQuery({
    queryKey: ['assessments', ids?.join(',') ?? 'all'],
    queryFn: () => api<AssessmentOverview>(`/analytics/assessments${ids ? `?ids=${ids.join(',')}` : ''}`),
    enabled: ids === undefined || ids.length > 0,
  });

export function useSetVerified(productId: number) {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { id: number; verified: boolean }) => api<Observation>(`/products/${productId}/observations/${v.id}`, { method: 'PATCH', body: { verified: v.verified } }),
    onSuccess: inv,
  });
}
