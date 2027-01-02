import { apiClient } from '../services/apiClient';

export type Minor = string;
export type InsightsPeriod = 'WEEK' | 'MONTH' | 'YEAR';
export type BucketState = 'OBSERVED' | 'PARTIAL' | 'FUTURE' | 'UNKNOWN';
export type CoverageState = 'COVERED' | 'PARTIAL' | 'UNKNOWN';
export type SectionStatus = 'OK' | 'EMPTY' | 'UNAVAILABLE';

export type StoryAction =
  | 'COMPARE'
  | 'DAY'
  | 'CATEGORY'
  | 'REFUNDS'
  | 'REPEAT'
  | 'BUDGET'
  | 'REVIEW';

export interface InsightsRange {
  fromInclusive: string;
  toExclusive: string;
  label: string;
}

export interface InsightsTotals {
  purchasesMinor: Minor;
  refundsMinor: Minor;
  netSpendMinor: Minor;
  purchaseCount: number;
  refundCount: number;
}

export interface InsightsBreakdown extends InsightsTotals {
  key: string;
  label: string;
  kind: string;
  color: string | null;
  icon: string | null;
  isArchived?: boolean;
  shareBps: number | null;
  purchaseShareBps: number | null;
  netShareBps?: number | null;
  distinctTransactionCount: number;
  evidenceRef: string;
}

export interface InsightsStory {
  id: string;
  kind: string;
  templateKey: string;
  title: string;
  detail: string;
  actionLabel: string;
  facts: Record<string, string | number | boolean | null>;
  evidenceCount: number;
  methodKey: string;
  support: 'OBSERVED' | 'ESTIMATED';
  action: StoryAction;
  evidenceRef: string;
}

export interface InsightsForecast {
  estimateMinor: Minor;
  lowMinor: Minor | null;
  highMinor: Minor | null;
  hasInterval: boolean;
  methodKey: string;
  baselineMinor: Minor;
  modelMaeMinor: Minor;
  baselineMaeMinor: Minor;
  validationPeriods: number;
  residualSampleCount: number;
  remainingRecurringMinor: Minor;
  remainingVariableMinor: Minor;
  assumptions: string[];
  evidenceRef: string;
}

export interface InsightsTrendPoint {
  date: string;
  label: string;
  state: BucketState;
  totals: InsightsTotals | null;
  priorTotals?: InsightsTotals | null;
  evidenceRef: string | null;
}

export interface InsightsComparison {
  currentRange: InsightsRange;
  priorRange: InsightsRange;
  current: InsightsTotals;
  prior: InsightsTotals;
  deltaMinor: Minor;
  deltaBps: number | null;
  purchasesDeltaMinor: Minor;
  purchasesDeltaBps: number | null;
  refundsDeltaMinor: Minor;
  refundsDeltaBps: number | null;
  alignedToLastCommonDay: boolean;
  evidenceRef: string;
}

export interface InsightsSummary extends InsightsTotals {
  incomeMinor: Minor | null;
  recordedSurplusMinor: Minor | null;
  savingsRateBps: number | null;
  dailyAverageMinor: Minor | null;
  averagePurchaseDayMinor: Minor | null;
  typicalPurchaseMinor: Minor | null;
  transferVolumeMinor: Minor;
  transferCount: number;
  spendGoalMinor: Minor | null;
  spendGoalRemainingMinor: Minor | null;
  evidenceRef: string;
  purchasesEvidenceRef?: string;
  refundsEvidenceRef?: string;
}

export interface InsightsMeta {
  period: InsightsPeriod;
  anchor: string;
  zone: string;
  zoneFallback: boolean;
  currency: string;
  asOf: string;
  revision: string;
  calcVersion: string;
  isOpen: boolean;
  selected: InsightsRange;
  observed: InsightsRange;
  daysInPeriod: number;
  elapsedDays: number;
  completedDays: number;
  spendDays: number;
  coveredDays: number | null;
  coverageStart: string | null;
  coverage: CoverageState;
  weekStartsOn: 'MONDAY';
}

export interface InsightsCategoryComparisonRow {
  categoryKey: string;
  label: string;
  currentPurchasesMinor: Minor;
  priorPurchasesMinor: Minor;
  currentCount: number;
  priorCount: number;
  priorAverageMinor: Minor;
  currentRefundsMinor: Minor;
  priorRefundsMinor: Minor;
  frequencyEffectMinor: Minor;
  basketEffectMinor: Minor;
  refundChangeMinor: Minor;
  netChangeMinor: Minor;
}

export interface InsightsResponse {
  meta: InsightsMeta;
  summary: InsightsSummary;
  comparison: InsightsComparison | null;
  stories: InsightsStory[];
  moreStories: InsightsStory[];
  forecast: InsightsForecast | null;
  accounts: InsightsBreakdown[];
  categories: InsightsBreakdown[];
  categoryComparison: InsightsCategoryComparisonRow[];
  trend: InsightsTrendPoint[];
  canShowNetDonut: boolean;
  reasons: Record<string, string>;
  sectionStatus: Record<string, SectionStatus>;
}

export interface InsightsEvidenceEntry {
  id: string;
  sourceKind: 'PERSONAL' | 'SHARED_EXPENSE';
  sharedExpenseId: string | null;
  type: string;
  /** The day it counts on: for money back, the day of the expense it undoes. */
  localDate: string;
  /** Money back counted on its expense's day: the day it actually arrived. */
  receivedLocalDate?: string | null;
  occurredAt: string;
  payee: string;
  note: string | null;
  categoryKey: string;
  categoryLabel: string;
  accountKey: string;
  accountLabel: string;
  paymentMethod: string | null;
  contributionMinor: Minor;
  purchaseMinor: Minor;
  refundMinor: Minor;
  incomeMinor: Minor;
  originalTotalMinor: Minor | null;
  refundOf: {
    id: string;
    payee: string;
    localDate: string;
    amountMinor: Minor;
    isDeleted: boolean;
  } | null;
  linkedRefunds: Array<{
    id: string;
    localDate: string;
    amountMinor: Minor;
  }>;
  resultingCostMinor: Minor | null;
}

export interface InsightsEvidenceResponse {
  revision: string;
  stale: boolean;
  currency: string;
  scope: string;
  metric: string;
  filterLabel: string;
  range: InsightsRange;
  totals: InsightsTotals & { incomeMinor: Minor };
  items: InsightsEvidenceEntry[];
  nextCursor: string | null;
  hasMore: boolean;
}

const KNOWN_STORY_KINDS = new Set([
  'REFUND_REVERSAL',
  'PERIOD_CHANGE',
  'FREQUENCY_BASKET',
  'UNUSUAL_DAY',
  'POSSIBLE_REPEAT',
  'SPEND_GOAL',
  'CATEGORY_CONCENTRATION',
  'LARGEST_DAY',
  'OBSERVED_FACT',
]);

export function parseMinorBigInt(minor: Minor | null | undefined): bigint {
  if (!minor) return 0n;
  try {
    return BigInt(minor);
  } catch {
    return 0n;
  }
}

export function currencySymbol(currency = 'INR'): string {
  if (currency === 'INR') return '₹';
  if (currency === 'USD') return '$';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  return `${currency} `;
}

function groupWhole(whole: bigint, currency: string): string {
  const s = whole.toString();
  if (currency !== 'INR' || s.length <= 3) {
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  const lastThree = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${lastThree}`;
}

/** Exact Indian-grouped formatting from integer minor-unit string. Preserves nonzero paise. */
export function formatMinorINR(
  minor: Minor | bigint | null | undefined,
  options?: { currency?: string; showSign?: boolean; absolute?: boolean; alwaysDecimals?: boolean },
): string {
  const currency = options?.currency ?? 'INR';
  const raw = typeof minor === 'bigint' ? minor : parseMinorBigInt(minor);
  const isNeg = raw < 0n;
  const abs = isNeg ? -raw : raw;
  const whole = abs / 100n;
  const frac = abs % 100n;
  const sym = currencySymbol(currency);
  const fracStr =
    options?.alwaysDecimals || frac !== 0n
      ? `.${frac.toString().padStart(2, '0')}`
      : '';
  const sign = options?.absolute
    ? ''
    : isNeg
      ? '−'
      : options?.showSign && raw > 0n
        ? '+'
        : '';
  return `${sign}${sym}${groupWhole(whole, currency)}${fracStr}`;
}

/** Rounded display percentage from integer basis points (e.g. -3682 -> "36.8%"). */
export function formatBpsPercent(bps: number | null | undefined, decimals = 1): string | null {
  if (typeof bps !== 'number' || !Number.isFinite(bps)) return null;
  const val = Math.abs(bps) / 100;
  return `${val.toFixed(decimals)}%`;
}

export function formatShortLocalDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function normalizeInsightsResponse(raw: InsightsResponse): InsightsResponse {
  return {
    ...raw,
    stories: Array.isArray(raw?.stories)
      ? raw.stories.filter((s) => s && KNOWN_STORY_KINDS.has(s.kind))
      : [],
    moreStories: Array.isArray(raw?.moreStories)
      ? raw.moreStories.filter((s) => s && KNOWN_STORY_KINDS.has(s.kind))
      : [],
    accounts: Array.isArray(raw?.accounts) ? raw.accounts : [],
    categories: Array.isArray(raw?.categories) ? raw.categories : [],
    categoryComparison: Array.isArray(raw?.categoryComparison) ? raw.categoryComparison : [],
    trend: Array.isArray(raw?.trend) ? raw.trend : [],
    reasons: raw?.reasons ?? {},
    sectionStatus: raw?.sectionStatus ?? {},
  };
}

export const insightsApi = {
  async getInsights(params: {
    period: InsightsPeriod;
    anchor: string;
    currency?: string;
  }): Promise<InsightsResponse> {
    const qs = new URLSearchParams({
      period: params.period,
      anchor: params.anchor,
      ...(params.currency ? { currency: params.currency } : {}),
    }).toString();
    const raw = await apiClient.request<InsightsResponse>(`/ledger/insights?${qs}`, {
      method: 'GET',
    });
    return normalizeInsightsResponse(raw);
  },

  async getEvidence(params: {
    ref: string;
    cursor?: string;
    limit?: number;
  }): Promise<InsightsEvidenceResponse> {
    const qs = new URLSearchParams({
      ref: params.ref,
      ...(params.cursor ? { cursor: params.cursor } : {}),
      ...(params.limit ? { limit: String(params.limit) } : {}),
    }).toString();
    return apiClient.request<InsightsEvidenceResponse>(
      `/ledger/insights/evidence?${qs}`,
      { method: 'GET' },
    );
  },
};
