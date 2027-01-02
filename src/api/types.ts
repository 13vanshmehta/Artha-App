/**
 * ARTHA Personal Expense Tracker (PET) — API Types
 * Single Source of Truth matching docs/API_CONTRACT.md
 */

export enum TransactionType {
  EXPENSE = 'EXPENSE',
  INCOME = 'INCOME',
  TRANSFER = 'TRANSFER',
  REFUND = 'REFUND',
  REIMBURSEMENT = 'REIMBURSEMENT',
  CASHBACK = 'CASHBACK',
  ADJUSTMENT = 'ADJUSTMENT',
}

export enum AccountType {
  CASH = 'CASH',
  BANK = 'BANK',
  WALLET = 'WALLET',
  CREDIT_CARD = 'CREDIT_CARD',
  OTHER = 'OTHER',
}

export enum AdjustmentDirection {
  INCREASE = 'INCREASE',
  DECREASE = 'DECREASE',
}

export enum PaymentMethod {
  UPI = 'UPI',
  CASH = 'CASH',
  DEBIT_CARD = 'DEBIT_CARD',
  CREDIT_CARD = 'CREDIT_CARD',
  BANK_TRANSFER = 'BANK_TRANSFER',
  WALLET = 'WALLET',
  OTHER = 'OTHER',
}

export enum AnalyticsPeriod {
  DAY = 'day',
  WEEK = 'week',
  MONTH = 'month',
  QUARTER = 'quarter',
  HALF_YEAR = 'half_year',
  YEAR = 'year',
  CUSTOM = 'custom',
}

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  currentBalanceMinor?: string;
  balanceMinor?: string;
  currency: string;
  isDefault: boolean;
  institution?: string | null;
  openingBalanceMinor?: string | null;
  openingBalanceLocked?: boolean;
  paymentMethods?: {
    allowed: PaymentMethod[];
    default?: PaymentMethod | null;
    supportsInstruments: boolean;
  };
  paymentInstruments?: PaymentInstrument[];
  createdAt?: string;
  updatedAt?: string;
}

export interface PaymentInstrument {
  id: string;
  accountId: string;
  method: PaymentMethod;
  label: string;
  isArchived?: boolean;
  createdAt?: string;
}

export interface CreateAccountDto {
  name: string;
  type: AccountType;
  initialBalance?: number;
  initialBalanceMinor?: string;
  currency?: string;
  institution?: string;
  isDefault?: boolean;
}

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: 'EXPENSE' | 'INCOME' | 'ALL';
  isCustom: boolean;
}

export interface CreateCategoryDto {
  name: string;
  icon: string;
  color: string;
  type: 'EXPENSE' | 'INCOME';
}

export type TransactionSourceType =
  | 'PERSONAL'
  | 'GROUP_EXPENSE'
  | 'DIRECT_EXPENSE'
  | 'SETTLEMENT'
  | 'REIMBURSEMENT'
  | 'SMART_SETTLE_ADJUSTMENT';

export interface CollaborativeTransactionMeta {
  sourceType: TransactionSourceType;
  groupId?: string | null;
  groupName?: string | null;
  sharedExpenseId?: string | null;
  settlementId?: string | null;
  smartSettlePlanId?: string | null;
  friendUserId?: string | null;
  friendDisplayName?: string | null;
  /** User's personal consumption share in minor units */
  allocatedShareMinor?: string | null;
  /** Actual cash paid by user in minor units */
  totalPaidMinor?: string | null;
  settlementStatus?: string | null;
  /** True when paid/received externally without a linked PET account yet */
  isUnassignedAccount?: boolean;
}

export interface Transaction {
  id: string;
  clientTransactionId?: string;
  type: TransactionType;
  amount: number;
  amountMinor?: string;
  category: string;
  categoryId?: string | null;
  merchant?: string | null;
  accountId: string;
  accountName?: string;
  destinationAccountId?: string | null;
  destinationAccountName?: string | null;
  paymentMethod: string;
  notes?: string | null;
  adjustmentDirection?: AdjustmentDirection | null;
  originalTransactionId?: string | null;
  /** REFUND only: the expense this refund is for. */
  refundOf?: RefundOfRef | null;
  /** EXPENSE only: paise refunded so far and paise still refundable. */
  refundedMinor?: string | null;
  refundableMinor?: string | null;
  reimbursedMinor?: string | null;
  cashbackMinor?: string | null;
  expectedReimbursementMinor?: string | null;
  pendingReimbursementMinor?: string | null;
  netCostMinor?: string | null;
  entryGroupId?: string | null;
  entryRows?: Transaction[];
  source?: 'MANUAL' | 'SYSTEM' | string;
  sharedOrigin?: {
    kind: 'SHARED_EXPENSE' | 'SETTLEMENT' | string;
    sharedExpenseId?: string | null;
    settlementId?: string | null;
    groupId?: string | null;
    groupName?: string | null;
    counterpartyName?: string | null;
    yourShareMinor?: string | null;
  } | null;
  paymentInstrumentId?: string | null;
  /** Unified Release 2 collaborative source projection */
  sourceType?: TransactionSourceType;
  collaborativeMeta?: CollaborativeTransactionMeta | null;
  incurredAt: string;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
}

export interface RefundOfRef {
  id: string;
  payee: string | null;
  amountMinor: string;
  occurredAt: string;
  isDeleted: boolean;
}

export interface RecentDayGroup {
  date: string; // YYYY-MM-DD
  dateLabel: 'Today' | 'Yesterday' | '2 Days Ago' | string;
  spentTotal: number;
  incomeTotal: number;
  transactionCount: number;
  transactions: Transaction[];
}

export interface RecentTransactionsResponse {
  days: RecentDayGroup[];
}

export interface TransactionsListResponse {
  items: Transaction[];
  nextCursor?: string | null;
  hasMore: boolean;
  totalCount?: number;
}

export interface TransactionFilters {
  cursor?: string;
  limit?: number;
  type?: TransactionType;
  sourceType?: TransactionSourceType;
  categoryId?: string;
  accountId?: string;
  paymentMethod?: string;
  /** Inclusive, in paise. */
  minAmountMinor?: string;
  maxAmountMinor?: string;
  startDate?: string;
  endDate?: string;
  search?: string;
  sort?: 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
}

export interface CreateTransactionDto {
  clientTransactionId: string;
  type: TransactionType;
  amount: number;
  amountMinor?: string;
  category: string;
  categoryId?: string;
  accountId: string;
  destinationAccountId?: string;
  paymentMethod?: string | PaymentMethod | null;
  merchant?: string;
  notes?: string;
  reason?: string;
  incurredAt?: string;
  adjustmentDirection?: AdjustmentDirection;
  originalTransactionId?: string;
  relatedTransactionId?: string;
  expectedReimbursementMinor?: string | null;
  paymentInstrumentId?: string | null;
  payments?: TransactionPayment[];
}

export interface TransactionPayment {
  accountId: string;
  amountMinor: string;
  paymentMethod?: string | PaymentMethod | null;
  paymentInstrumentId?: string | null;
}

export interface UpdateTransactionDto {
  type?: TransactionType;
  amount?: number;
  amountMinor?: string;
  category?: string;
  categoryId?: string;
  accountId?: string;
  destinationAccountId?: string;
  paymentMethod?: string | PaymentMethod | null;
  merchant?: string;
  notes?: string;
  reason?: string;
  incurredAt?: string;
  adjustmentDirection?: AdjustmentDirection;
  originalTransactionId?: string;
  relatedTransactionId?: string;
  expectedReimbursementMinor?: string | null;
  paymentInstrumentId?: string | null;
  payments?: TransactionPayment[];
}

export type SpendGoalStatus = 'ON_TRACK' | 'WATCH_PACE' | 'OVER_GOAL';

export interface SpendGoalAnalysis {
  currency: string;
  monthlyLimit: number;
  monthlyLimitMinor: string;
  spent: number;
  spentMinor: string;
  remaining: number;
  remainingMinor: string;
  usedPercent: number;
  dailyBudget: number;
  dailyBudgetMinor: string;
  dailyCap: number;
  dailyCapMinor: string;
  dailyPace: number;
  dailyPaceMinor: string;
  projectedMonthSpend: number;
  projectedMonthSpendMinor: string;
  projectedVariance: number;
  projectedVarianceMinor: string;
  status: SpendGoalStatus;
  daysElapsed: number;
  daysInMonth: number;
  daysLeft: number;
  updatedAt: string;
}

export interface HomeDashboardData {
  thisMonth: {
    monthLabel: string;
    income: number;
    expenses: number;
    netFlow: number;
  };
  today: {
    spent: number;
    transactionCount: number;
  };
  topCategories: Array<{
    category: string;
    amount: number;
    percentage: number;
    icon: string;
    color: string;
  }>;
  recentTransactions: Transaction[];
  accountSummary: {
    totalBalance: number;
    accountCount: number;
  };
  /** Server-stored & analyzed monthly spend goal (null if not set). */
  spendGoal?: SpendGoalAnalysis | null;
}

export interface AnalyticsSummaryData {
  period: string;
  periodLabel: string;
  previousPeriodDate?: string;
  nextPeriodDate?: string;
  income: number;
  expenses: number;
  refunds: number;
  netSpending: number;
  netFlow: number;
  averageDailySpend: number;
  daysInPeriod: number;
}

export interface AnalyticsChartsData {
  categoryBreakdown: Array<{
    category: string;
    amount: number;
    percentage: number;
    color: string;
  }>;
  spendingTrend: Array<{
    label: string;
    amount: number;
  }>;
}
