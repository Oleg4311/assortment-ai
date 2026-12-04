export type Category = 'PRINTER' | 'FILAMENT' | 'PARTS' | 'CONSUMABLES';
export type Currency = 'RUB' | 'USD' | 'EUR' | 'CNY';
export type Verdict = 'STUDY' | 'TEST_SMALL_BATCH' | 'REPRICE' | 'REJECT';

export interface Economics {
  calcVersion: string;
  missing: Array<'fxRate' | 'sellPrice'>;
  unknownCosts: string[];
  approximate: boolean;
  fxRateDate: string | null;
  purchaseCostRub: string | null;
  duty: string | null;
  logistics: string | null;
  landedCost: string | null;
  commission: string | null;
  advertising: string | null;
  tax: string | null;
  otherCost: string | null;
  totalUnitCost: string | null;
  sellPrice: string | null;
  contributionPerUnit: string | null;
  marginPct: string | null;
  breakEvenPrice: string | null;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  category: Category;
  brand: string;
  model: string;
  purchasePrice: string;
  sellPrice: string | null;
  currency: Currency;
  supplier: { id: number; name: string } | null;
  logisticsCost: string | null;
  dutyPct: string | null;
  commissionPct: string | null;
  adCost: string | null;
  taxPct: string | null;
  otherCost: string | null;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductListItem extends Product {
  economics: Economics;
}

export interface FxInfo {
  currency: string;
  rate: string;
  rateDate: string;
  source: string;
  sourceUrl: string | null;
}

export interface ProductDetail extends Product {
  economics: Economics;
  fx: FxInfo | null;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface Flag {
  code: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export interface Observation {
  id: number;
  kind: 'SUPPLIER_PRICE' | 'COMPETITOR_PRICE';
  sourceName: string;
  sourceUrl: string;
  price: string;
  currency: string;
  observedAt: string;
  verified: boolean;
  isDemo: boolean;
  rawValue: string;
  note: string | null;
  origin: 'MANUAL' | 'PRICE_LIST' | 'AUTO' | 'DEMO';
  verifiedAt: string | null;
}

export interface CompetitorOffer {
  sourceName: string;
  sourceUrl: string;
  observedAt: string;
  originalPrice: string;
  originalCurrency: string;
  priceRub: string;
  isDemo: boolean;
}

export interface CompetitorComparison {
  offers: CompetitorOffer[];
  excluded: Array<{ sourceName: string; reason: string }>;
  unverifiedCount: number;
  min: string | null;
  median: string | null;
  max: string | null;
  ownVsMedianPct: string | null;
  ownVsMinPct: string | null;
  newestObservationDate: string | null;
}

export interface PriceChange {
  kind: Observation['kind'];
  sourceName: string;
  currency: string;
  from: { price: string; observedAt: string };
  to: { price: string; observedAt: string };
  deltaAbs: string;
  deltaPct: string | null;
}

export interface MarketView {
  productId: number;
  flags: Flag[];
  competitors: CompetitorComparison;
  latestSupplierPrice: Observation | null;
  priceChanges: PriceChange[];
  series: Array<{ kind: string; sourceName: string; currency: string; points: Array<{ date: string; price: string }> }>;
  observationCount: number;
}

export interface Scenario {
  units: number;
  fixedCosts: string;
  revenue: string;
  variableCosts: string;
  contribution: string;
  contributionAfterFixed: string;
  unitsToCoverFixed: number | null;
  approximate: boolean;
  disclaimer: string;
}

export interface CompareItem {
  product: Product;
  economics: Economics;
  fx: FxInfo | null;
  competitors: CompetitorComparison;
  latestSupplierPrice: Observation | null;
  priceChanges: PriceChange[];
  flags: Flag[];
  assessment: Assessment;
}

export interface Dashboard {
  totals: {
    products: number;
    demoProducts: number;
    withKnownMargin: number;
    avgMarginPct: string | null;
    withoutMarketData: number;
    negativeMargin: number;
    observations: number;
  };
  byCategory: Array<{ category: Category; label: string; count: number; avgMarginPct: string | null; withKnownMargin: number }>;
  attention: Array<{ id: number; sku: string; name: string; isDemo: boolean; marginPct: string | null; flags: Flag[] }>;
  fx: FxInfo[];
  ai: { runs: number; lastRunAt: string | null };
}

export interface SourceDescriptor {
  id: string;
  name: string;
  kind: string;
  status: 'active' | 'planned';
  description: string;
  provenance: string;
}

export interface AiStatus {
  demo?: boolean;
  configured: boolean;
  model: string;
  promptVersion: string;
  calcVersion: string;
  costTrackingEnabled: boolean;
  rateLimitPerMinute: number;
  dailyRunLimit: number;
  message: string | null;
}

export interface AiClaim {
  text: string;
  evidence: string[];
}

export interface AiItem {
  productId: number;
  verdict: Verdict;
  confidence: 'low' | 'medium' | 'high';
  rationale: string;
  advantages: AiClaim[];
  risks: AiClaim[];
  dataGaps: string[];
  nextActions: string[];
}

export interface AiSource {
  type: 'calculation' | 'fx' | 'competitor_price' | 'supplier_price';
  label: string;
  url?: string;
  date?: string;
  isDemo?: boolean;
}

export interface AiRun {
  id: number;
  productIds: number[];
  status: 'SUCCESS' | 'FAILED';
  result: { summary: string; items: AiItem[]; comparison: string | null; guards: string[]; unverifiedNumbers?: string[] } | null;
  error: string | null;
  model: string;
  promptVersion: string;
  calcVersion: string;
  sources: AiSource[];
  durationMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  costUsd: string | null;
  attempts: number;
  inputHash: string;
  createdAt: string;
  cached?: boolean;
  input?: {
    products: Array<{ productId: number; sku: string; name: string; unknown: string[] }>;
    facts: Record<string, string>;
  };
  brief?: Array<{
    productId: number;
    sku: string | null;
    name: string | null;
    verdict: Verdict;
    confidence: string;
    marginPct: string | null;
    sellPrice: string | null;
  }>;
}

export interface ImportReport {
  dryRun: boolean;
  totalRows: number;
  validRows?: number;
  unchanged?: number;
  duplicates?: number;
  accepted?: number;
  imported?: number;
  willCreate?: number;
  willUpdate?: number;
  created?: number;
  updated?: number;
  errors: Array<{ row: number; sku?: string; field?: string; message: string }>;
  warnings: Array<{ row: number; sku?: string; field?: string; message: string }>;
}

export type AssessmentVerdict = 'CANDIDATE' | 'MARGINAL' | 'REVIEW_PRICE' | 'NEEDS_DATA' | 'LOW_PROMISE' | 'NOT_COMPETITIVE' | 'NOT_PROFITABLE' | 'INSUFFICIENT_DATA';
export type FactorKind = 'fact' | 'calc' | 'estimate' | 'unknown';

export interface AtMarketPrice {
  priceRub: string;
  contribution: string;
  marginPct: string | null;
  basis: 'verified' | 'unverified';
  approximate: boolean;
}

export interface Assessment {
  rulesVersion: string;
  verdict: AssessmentVerdict;
  title: string;
  reason: string;
  confidence: 'high' | 'medium' | 'low';
  factors: Array<{ key: string; label: string; value: string; kind: FactorKind; note?: string }>;
  atMarketPrice: AtMarketPrice | null;
  nextSteps: string[];
  sources: Array<{ label: string; url: string; date: string; verified: boolean }>;
}

export interface AssessmentOverview {
  total: number;
  evaluated: number;
  truncated: boolean;
  counts: Partial<Record<AssessmentVerdict, number>>;
  items: Array<{
    id: number;
    sku: string;
    name: string;
    isDemo: boolean;
    verdict: AssessmentVerdict;
    title: string;
    reason: string;
    confidence: 'high' | 'medium' | 'low';
    atMarketPrice: AtMarketPrice | null;
  }>;
}
