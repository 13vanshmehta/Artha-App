import { apiClient } from '../services/apiClient';
import { daySpendTotals } from '../utils/daySpend';
import { decimalInputToPaiseMinor, paiseMinorToDecimal } from '../utils/money';
import {
  CreateTransactionDto,
  RecentDayGroup,
  RecentTransactionsResponse,
  Transaction,
  TransactionFilters,
  TransactionsListResponse,
  TransactionType,
  UpdateTransactionDto,
} from './types';

function buildQueryString(params: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

/**
 * Collapses the rows created by a multi-account payment into one display card.
 * Rows without an entryGroupId remain individual entries. The first row is the
 * representative so existing screens can keep using their current fields.
 */
const MONEY_BACK_FIELDS = [
  'refundedMinor',
  'refundableMinor',
  'reimbursedMinor',
  'cashbackMinor',
  'expectedReimbursementMinor',
  'pendingReimbursementMinor',
  'netCostMinor',
] as const;

/** Adds up what came back across every part of a purchase. */
function sumMoneyBack(rows: Transaction[]): Partial<Transaction> {
  const out: Partial<Transaction> = {};
  for (const field of MONEY_BACK_FIELDS) {
    const values = rows.map((row) => row[field]).filter((v): v is string => v != null);
    if (values.length > 0) {
      out[field] = values.reduce((sum, v) => sum + BigInt(v), 0n).toString();
    }
  }
  return out;
}

export function groupTransactionsByEntry(items: Transaction[]): Transaction[] {
  const grouped = new Map<string, Transaction>();
  const order: string[] = [];
  for (const item of items) {
    const key = item.entryGroupId ? `entry:${item.entryGroupId}` : `row:${item.id}`;
    const existing = grouped.get(key);
    if (!existing) {
      grouped.set(key, { ...item, entryRows: [item] });
      order.push(key);
      continue;
    }
    const rows = existing.entryRows ?? [existing];
    const nextRows = [...rows, item];
    const total = nextRows.reduce((sum, row) => sum + BigInt(row.amountMinor ?? '0'), 0n);
    grouped.set(key, {
      ...existing,
      ...sumMoneyBack(nextRows),
      amountMinor: total.toString(),
      amount: paiseMinorToDecimal(total.toString()),
      entryRows: nextRows,
    });
  }
  return order.map((key) => grouped.get(key)!);
}

export const groupTransactionEntries = groupTransactionsByEntry;

/**
 * Normalizes backend TransactionView into frontend Transaction model
 */
export function normalizeTransaction(raw: any): Transaction {
  if (!raw) return raw;

  // Amount normalization (minor units vs float)
  let amount = typeof raw.amount === 'number' ? raw.amount : 0;
  let amountMinor = '0';
  if (raw.amountMinor !== undefined && raw.amountMinor !== null) {
    amountMinor = String(raw.amountMinor);
    amount = paiseMinorToDecimal(raw.amountMinor);
  } else if (raw.amount !== undefined && raw.amount !== null) {
    amountMinor = decimalInputToPaiseMinor(raw.amount);
  }

  // Account mappings
  const accountId =
    raw.sourceAccountId ||
    raw.destinationAccountId ||
    raw.accountId ||
    raw.account?.id ||
    'acc-cash';

  const accountName =
    raw.sourceAccount?.name ||
    raw.destinationAccount?.name ||
    raw.accountName ||
    raw.account?.name ||
    'Account';

  const destinationAccountId = raw.destinationAccountId || null;
  const destinationAccountName = raw.destinationAccount?.name || raw.destinationAccountName || null;

  const entryRows = Array.isArray(raw.entryRows)
    ? raw.entryRows.map((row: any) => normalizeTransaction(row))
    : undefined;
  const shared = raw.sharedOrigin ?? raw.collaborativeMeta?.sharedOrigin ?? null;

  // Category mappings
  // Transfers and adjustments have no category; name them by what they are.
  // Cashback belongs to the payment that earned it, so it has none either.
  const categoryName =
    (raw.type === TransactionType.CASHBACK && 'Cashback') ||
    (typeof raw.category === 'object' && raw.category ? raw.category.name : raw.category) ||
    (raw.type === TransactionType.TRANSFER
      ? 'Transfer'
      : raw.type === TransactionType.ADJUSTMENT
      ? 'Adjustment'
      : 'Uncategorized');
  const categoryId =
    (typeof raw.category === 'object' && raw.category ? raw.category.id : raw.categoryId) || null;

  return {
    id: raw.id,
    clientTransactionId: raw.clientTransactionId,
    type: (raw.type as TransactionType) || TransactionType.EXPENSE,
    amount,
    amountMinor,
    category: categoryName,
    categoryId,
    merchant: raw.payee || raw.merchant || categoryName,
    accountId,
    accountName,
    destinationAccountId,
    destinationAccountName,
    // Transfers, refunds and adjustments have no method: do not invent one.
    paymentMethod: raw.paymentMethod || '',
    notes: raw.note || raw.notes || null,
    adjustmentDirection: raw.direction || raw.adjustmentDirection || null,
    originalTransactionId: raw.relatedTransactionId || raw.originalTransactionId || null,
    refundOf: raw.refundOf
      ? {
          id: String(raw.refundOf.id),
          payee: raw.refundOf.payee ?? null,
          amountMinor: String(raw.refundOf.amountMinor ?? '0'),
          occurredAt: String(raw.refundOf.occurredAt),
          isDeleted: Boolean(raw.refundOf.isDeleted),
        }
      : null,
    refundedMinor: raw.refundedMinor != null ? String(raw.refundedMinor) : null,
    refundableMinor: raw.refundableMinor != null ? String(raw.refundableMinor) : null,
    reimbursedMinor: raw.reimbursedMinor != null ? String(raw.reimbursedMinor) : null,
    cashbackMinor: raw.cashbackMinor != null ? String(raw.cashbackMinor) : null,
    expectedReimbursementMinor:
      raw.expectedReimbursementMinor != null ? String(raw.expectedReimbursementMinor) : null,
    pendingReimbursementMinor:
      raw.pendingReimbursementMinor != null ? String(raw.pendingReimbursementMinor) : null,
    netCostMinor: raw.netCostMinor != null ? String(raw.netCostMinor) : null,
    entryGroupId: raw.entryGroupId ?? null,
    entryRows,
    source: raw.source ?? raw.sourceType ?? 'MANUAL',
    sharedOrigin: shared
      ? {
          kind: shared.kind ?? shared.sourceType ?? 'SHARED_EXPENSE',
          sharedExpenseId: shared.sharedExpenseId ?? null,
          settlementId: shared.settlementId ?? null,
          groupId: shared.groupId ?? null,
          groupName: shared.groupName ?? null,
          counterpartyName: shared.counterpartyName ?? shared.friendDisplayName ?? null,
          yourShareMinor:
            shared.yourShareMinor != null
              ? String(shared.yourShareMinor)
              : shared.allocatedShareMinor != null
                ? String(shared.allocatedShareMinor)
                : null,
        }
      : null,
    paymentInstrumentId: raw.paymentInstrumentId ?? null,
    sourceType: raw.sourceType || raw.collaborativeMeta?.sourceType || 'PERSONAL',
    collaborativeMeta: raw.collaborativeMeta
      ? {
          sourceType: raw.collaborativeMeta.sourceType || raw.sourceType || 'GROUP_EXPENSE',
          groupId: raw.collaborativeMeta.groupId ?? null,
          groupName: raw.collaborativeMeta.groupName ?? null,
          sharedExpenseId: raw.collaborativeMeta.sharedExpenseId ?? null,
          settlementId: raw.collaborativeMeta.settlementId ?? null,
          smartSettlePlanId: raw.collaborativeMeta.smartSettlePlanId ?? null,
          friendUserId: raw.collaborativeMeta.friendUserId ?? null,
          friendDisplayName: raw.collaborativeMeta.friendDisplayName ?? null,
          allocatedShareMinor:
            raw.collaborativeMeta.allocatedShareMinor != null
              ? String(raw.collaborativeMeta.allocatedShareMinor)
              : null,
          totalPaidMinor:
            raw.collaborativeMeta.totalPaidMinor != null
              ? String(raw.collaborativeMeta.totalPaidMinor)
              : null,
          settlementStatus: raw.collaborativeMeta.settlementStatus ?? null,
          isUnassignedAccount: Boolean(raw.collaborativeMeta.isUnassignedAccount),
        }
      : null,
    incurredAt: raw.occurredAt || raw.incurredAt || raw.createdAt || new Date().toISOString(),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt,
    deletedAt: raw.deletedAt,
  };
}

export const transactionsApi = {
  async getRecentTransactions(): Promise<RecentTransactionsResponse> {
    const raw = await apiClient.request<any>('/transactions/recent', {
      method: 'GET',
    });

    if (!raw || !Array.isArray(raw.days)) {
      return { days: [] };
    }

    const days: RecentDayGroup[] = raw.days.map((day: any) => {
      const rawTxList = day.items || day.transactions || [];
      const normalizedTx = groupTransactionsByEntry(rawTxList.map(normalizeTransaction));

      let spentTotal = typeof day.spentTotal === 'number' ? day.spentTotal : 0;
      let incomeTotal = typeof day.incomeTotal === 'number' ? day.incomeTotal : 0;

      if (day.spentTotalMinor !== undefined) {
        spentTotal = Number(day.spentTotalMinor) / 100;
      }
      if (day.incomeTotalMinor !== undefined) {
        incomeTotal = Number(day.incomeTotalMinor) / 100;
      }

      // If backend didn't compute totals, compute from normalized items
      if (spentTotal === 0 && incomeTotal === 0 && normalizedTx.length > 0) {
        ({ spentTotal, incomeTotal } = daySpendTotals(normalizedTx));
      }

      let dateLabel = day.dateLabel || day.label || 'Recent';
      if (dateLabel === 'TODAY') dateLabel = 'Today';
      else if (dateLabel === 'YESTERDAY') dateLabel = 'Yesterday';
      else if (dateLabel === 'TWO_DAYS_AGO') dateLabel = '2 Days Ago';

      return {
        date: day.date,
        dateLabel,
        spentTotal,
        incomeTotal,
        transactionCount:
          typeof day.transactionCount === 'number'
            ? day.transactionCount
            : typeof day.count === 'number'
            ? day.count
            : normalizedTx.length,
        transactions: normalizedTx,
      };
    });

    return { days };
  },

  async getTransactions(
    filters: TransactionFilters = {},
  ): Promise<TransactionsListResponse> {
    // Map sort to backend enum
    let sortParam: string | undefined;
    if (filters.sort === 'date_desc') sortParam = 'NEWEST';
    else if (filters.sort === 'date_asc') sortParam = 'OLDEST';
    else if (filters.sort === 'amount_desc') sortParam = 'HIGHEST_AMOUNT';
    else if (filters.sort === 'amount_asc') sortParam = 'LOWEST_AMOUNT';

    const params: Record<string, unknown> = {
      cursor: filters.cursor,
      limit: filters.limit,
      search: filters.search,
      type: filters.type,
      sourceType: filters.sourceType,
      sourceAccountId: filters.accountId,
      paymentMethod: filters.paymentMethod,
      from: filters.startDate,
      to: filters.endDate,
      minAmount: filters.minAmountMinor,
      maxAmount: filters.maxAmountMinor,
      sort: sortParam || filters.sort,
    };

    const qs = buildQueryString(params);
    const raw = await apiClient.request<any>(`/transactions${qs}`, {
      method: 'GET',
    });

    const items = groupTransactionsByEntry((raw.items || []).map(normalizeTransaction));
    return {
      items,
      nextCursor: raw.nextCursor || null,
      hasMore: Boolean(raw.hasMore),
      totalCount: raw.totalCount ?? items.length,
    };
  },

  async getTransaction(id: string): Promise<Transaction> {
    const res = await apiClient.request<{ transaction: any }>(
      `/transactions/${id}`,
      { method: 'GET' },
    );
    return normalizeTransaction(res.transaction);
  },

  /**
   * Every part of a purchase paid from several accounts, as one transaction.
   * Lists can hold only some parts (a filter, a page edge, the home feed), and
   * an edit replaces all of them, so load the full entry before editing.
   */
  async getFullEntry(tx: Transaction): Promise<Transaction> {
    if (!tx.id || !tx.entryGroupId) return tx;
    const full = await transactionsApi.getTransaction(tx.id);
    const rows = (full.entryRows ?? []).filter((row) => !row.deletedAt);
    return rows.length > 1 ? groupTransactionsByEntry(rows)[0] : full;
  },

  async createTransaction(dto: CreateTransactionDto): Promise<Transaction> {
    const isExpense = dto.type === TransactionType.EXPENSE;
    const isIncome = dto.type === TransactionType.INCOME;
    const isTransfer = dto.type === TransactionType.TRANSFER;
    const isRefund = dto.type === TransactionType.REFUND;
    const isMoneyIn = isRefund || dto.type === TransactionType.REIMBURSEMENT || dto.type === TransactionType.CASHBACK;
    const isAdjustment = dto.type === TransactionType.ADJUSTMENT;

    // Transform to backend format with minor units support
    const amountMinor = dto.amountMinor || decimalInputToPaiseMinor(dto.amount);
    const validCategoryId =
      !isTransfer && !isAdjustment && dto.categoryId && !dto.categoryId.startsWith('default-')
        ? dto.categoryId
        : undefined;

    const body: Record<string, unknown> = {
      clientTransactionId: dto.clientTransactionId,
      type: dto.type,
      amount: dto.amount,
      amountMinor,
      occurredAt: dto.incurredAt || new Date().toISOString(),
      incurredAt: dto.incurredAt || new Date().toISOString(),
      ...(validCategoryId ? { categoryId: validCategoryId } : {}),
      ...(!isTransfer && !isAdjustment && dto.category ? { category: dto.category } : {}),
      ...((isExpense || isMoneyIn) && dto.paymentMethod ? { paymentMethod: dto.paymentMethod } : {}),
      ...(dto.merchant ? { payee: dto.merchant, merchant: dto.merchant } : {}),
      ...(dto.notes || dto.reason
        ? { note: dto.notes || dto.reason, notes: dto.notes || dto.reason, reason: dto.reason || dto.notes }
        : {}),
      ...(isExpense || isTransfer ? { sourceAccountId: dto.accountId } : {}),
      ...(isIncome || isMoneyIn
        ? { destinationAccountId: dto.destinationAccountId || dto.accountId }
        : isTransfer
        ? { destinationAccountId: dto.destinationAccountId }
        : {}),
      accountId: dto.accountId,
      ...(isAdjustment && dto.adjustmentDirection
        ? { direction: dto.adjustmentDirection, adjustmentDirection: dto.adjustmentDirection }
        : {}),
      ...(isMoneyIn && (dto.relatedTransactionId || dto.originalTransactionId)
        ? {
            relatedTransactionId: dto.relatedTransactionId || dto.originalTransactionId,
            originalTransactionId: dto.relatedTransactionId || dto.originalTransactionId,
          }
        : {}),
      ...(dto.expectedReimbursementMinor != null
        ? { expectedReimbursementMinor: dto.expectedReimbursementMinor }
        : {}),
      ...(dto.paymentInstrumentId ? { paymentInstrumentId: dto.paymentInstrumentId } : {}),
      ...(dto.payments?.length ? { payments: dto.payments } : {}),
    };

    if (dto.payments?.length) {
      delete body.accountId;
      delete body.sourceAccountId;
      delete body.destinationAccountId;
      delete body.paymentMethod;
      delete body.paymentInstrumentId;
    }

    const res = await apiClient.request<{ transaction: any }>('/transactions', {
      method: 'POST',
      body,
    });
    return normalizeTransaction(res.transaction);
  },

  async updateTransaction(
    id: string,
    dto: UpdateTransactionDto,
  ): Promise<Transaction> {
    const isExpense = dto.type === TransactionType.EXPENSE;
    const isIncome = dto.type === TransactionType.INCOME;
    const isTransfer = dto.type === TransactionType.TRANSFER;
    const isRefund = dto.type === TransactionType.REFUND;
    const isMoneyIn = isRefund || dto.type === TransactionType.REIMBURSEMENT || dto.type === TransactionType.CASHBACK;
    const isAdjustment = dto.type === TransactionType.ADJUSTMENT;

    const amountMinor =
      dto.amountMinor || (dto.amount !== undefined ? decimalInputToPaiseMinor(dto.amount) : undefined);
    const validCategoryId =
      !isTransfer && !isAdjustment && dto.categoryId && !dto.categoryId.startsWith('default-')
        ? dto.categoryId
        : undefined;

    const body: Record<string, unknown> = {
      ...(dto.amount !== undefined ? { amount: dto.amount } : {}),
      ...(amountMinor !== undefined ? { amountMinor } : {}),
      ...(dto.incurredAt ? { occurredAt: dto.incurredAt, incurredAt: dto.incurredAt } : {}),
      ...(validCategoryId !== undefined ? { categoryId: validCategoryId } : {}),
      ...(!isTransfer && !isAdjustment && dto.category !== undefined ? { category: dto.category } : {}),
      ...(dto.merchant !== undefined ? { payee: dto.merchant, merchant: dto.merchant } : {}),
      ...(dto.notes !== undefined || dto.reason !== undefined
        ? { note: dto.notes || dto.reason || '' } // '' clears the note
        : {}),
      ...((isExpense || isMoneyIn) && dto.paymentMethod !== undefined ? { paymentMethod: dto.paymentMethod } : {}),
      ...((dto.relatedTransactionId !== undefined || dto.originalTransactionId !== undefined)
        ? {
            relatedTransactionId: dto.relatedTransactionId || dto.originalTransactionId,
            originalTransactionId: dto.relatedTransactionId || dto.originalTransactionId,
          }
        : {}),
      ...(dto.expectedReimbursementMinor !== undefined
        ? { expectedReimbursementMinor: dto.expectedReimbursementMinor }
        : {}),
      ...(dto.paymentInstrumentId !== undefined ? { paymentInstrumentId: dto.paymentInstrumentId } : {}),
      ...(dto.payments?.length ? { payments: dto.payments } : {}),
    };

    if (isExpense) {
      if (dto.accountId) body.sourceAccountId = dto.accountId;
    } else if (isIncome || isMoneyIn) {
      if (dto.accountId || dto.destinationAccountId) {
        body.destinationAccountId = dto.destinationAccountId || dto.accountId;
      }
    } else if (isTransfer) {
      if (dto.accountId) body.sourceAccountId = dto.accountId;
      if (dto.destinationAccountId) body.destinationAccountId = dto.destinationAccountId;
    } else if (isAdjustment) {
      if (dto.accountId) body.accountId = dto.accountId;
      if (dto.adjustmentDirection) {
        body.direction = dto.adjustmentDirection;
        body.adjustmentDirection = dto.adjustmentDirection;
      }
    } else {
      if (dto.accountId !== undefined) {
        body.sourceAccountId = dto.accountId;
      }
      if (dto.destinationAccountId !== undefined) {
        body.destinationAccountId = dto.destinationAccountId;
      }
    }

    if (dto.payments?.length) {
      delete body.accountId;
      delete body.sourceAccountId;
      delete body.destinationAccountId;
      delete body.paymentMethod;
      delete body.paymentInstrumentId;
    }

    const res = await apiClient.request<{ transaction: any }>(
      `/transactions/${id}`,
      {
        method: 'PATCH',
        body,
      },
    );
    return normalizeTransaction(res.transaction);
  },

  async deleteTransaction(
    id: string,
  ): Promise<{ message: string; deletedId: string }> {
    return await apiClient.request<{ message: string; deletedId: string }>(
      `/transactions/${id}`,
      {
        method: 'DELETE',
      },
    );
  },

  async restoreTransaction(id: string): Promise<Transaction> {
    const res = await apiClient.request<{
      transaction: any;
      message: string;
    }>(`/transactions/${id}/restore`, {
      method: 'POST',
    });
    return normalizeTransaction(res.transaction);
  },
};
