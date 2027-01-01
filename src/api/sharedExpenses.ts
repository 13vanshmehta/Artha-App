import { apiClient } from '../services/apiClient';
import {
  CreateSharedExpenseDto,
  DuplicateExpenseCandidate,
  ExpenseCommentView,
  PersonalTrackerLinkInput,
  SharedExpenseView,
  UpdateSharedExpenseDto,
} from './groupsTypes';

function currentUserId(): string | null {
  return apiClient.getInMemorySession()?.user?.id ?? null;
}

/**
 * Maps a backend shared expense to the view the UI renders. A participant's
 * memberId is their userId, or the guest id for guests, matching what
 * toBackendExpenseBody sends back.
 */
export function normalizeSharedExpense(raw: any, viewerId = currentUserId()): SharedExpenseView {
  const viewerKey = viewerId ? `u:${viewerId}` : null;
  const keyOf = (r: any) =>
    r.participantKey ?? (r.userId ? `u:${r.userId}` : r.guestIdentityId ? `g:${r.guestIdentityId}` : '');
  const payers = (Array.isArray(raw.payers) ? raw.payers : []).map((p: any) => ({
    memberId: p.memberId ?? p.userId ?? p.guestIdentityId,
    userId: p.userId ?? null,
    displayName: p.displayName ?? 'Member',
    paidAmountMinor: String(p.paidAmountMinor ?? '0'),
  }));
  const splits = (Array.isArray(raw.splits) ? raw.splits : []).map((sp: any) => ({
    memberId: sp.memberId ?? sp.userId ?? sp.guestIdentityId,
    userId: sp.userId ?? null,
    displayName: sp.displayName ?? 'Member',
    owedAmountMinor: String(sp.owedAmountMinor ?? '0'),
    ...(sp.percentageBps !== undefined
      ? { percentageBps: sp.percentageBps }
      : sp.percentageScaled != null
        ? { percentageBps: Math.round(Number(sp.percentageScaled) / 100) }
        : {}),
    ...(sp.shares != null ? { shares: Number(sp.shares) } : {}),
    ...(sp.adjustmentMinor != null ? { adjustmentMinor: String(sp.adjustmentMinor) } : {}),
  }));
  let paid = 0n;
  let share = 0n;
  if (viewerKey) {
    for (const p of raw.payers ?? []) if (keyOf(p) === viewerKey) paid += BigInt(String(p.paidAmountMinor ?? '0'));
    for (const sp of raw.splits ?? []) if (keyOf(sp) === viewerKey) share += BigInt(String(sp.owedAmountMinor ?? '0'));
  }
  let directWithUserId: string | null = raw.directWithUserId ?? null;
  if (!directWithUserId && raw.directPairKey && viewerId) {
    const [a, b] = String(raw.directPairKey).split(':');
    directWithUserId = a === viewerId ? b : a;
  }
  const hasCharges = ['taxMinor', 'tipMinor', 'serviceChargeMinor', 'discountMinor'].some(
    (k) => raw[k] && String(raw[k]) !== '0',
  );
  return {
    id: raw.id,
    kind: raw.kind === 'PAID_FOR' || raw.kind === 'MONEY_GIVEN' ? raw.kind : 'SPLIT',
    groupId: raw.groupId ?? null,
    groupName: raw.groupName ?? null,
    directWithUserId,
    title: raw.title ?? 'Expense',
    totalAmountMinor: String(raw.totalAmountMinor ?? '0'),
    currency: raw.currency ?? 'INR',
    category: raw.category ?? raw.categoryKey ?? 'Other',
    occurredAt: raw.occurredAt ?? raw.expenseDate ?? raw.createdAt,
    notes: raw.notes ?? raw.description ?? null,
    receiptUrl: raw.receiptUrl ?? null,
    splitMethod: raw.splitMethod,
    payers,
    splits,
    extraCharges: hasCharges
      ? {
          taxMinor: String(raw.taxMinor ?? '0'),
          tipMinor: String(raw.tipMinor ?? '0'),
          serviceChargeMinor: String(raw.serviceChargeMinor ?? '0'),
          discountMinor: String(raw.discountMinor ?? '0'),
          allocationMode: raw.additionalChargeAllocation ?? 'PROPORTIONAL',
        }
      : null,
    myPaidMinor: raw.myPaidMinor ?? paid.toString(),
    myShareMinor: raw.myShareMinor ?? share.toString(),
    myNetMinor: raw.myNetMinor ?? (paid - share).toString(),
    isDeleted: Boolean(raw.isDeleted),
    personalTransactionId: raw.personalTransactionId ?? null,
    commentCount: typeof raw.commentCount === 'number' ? raw.commentCount : 0,
    createdByUserId: raw.createdByUserId ?? raw.createdById,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt ?? raw.createdAt,
  };
}

export interface ListGroupExpensesParams {
  search?: string;
  category?: string;
  paidByMemberId?: string;
  from?: string;
  to?: string;
  cursor?: string | null;
  limit?: number;
}

function toBackendExpenseBody(
  dto: Partial<CreateSharedExpenseDto>,
  isCreate: boolean,
): Record<string, any> {
  const isGroup = Boolean(dto.groupId);
  const payers = (dto.payers ?? []).map((p) => ({
    ...(p.userId ? { userId: p.userId } : { guestIdentityId: p.memberId }),
    paidAmountMinor: p.paidAmountMinor,
  }));

  const participants = (dto.splits ?? []).map((s) => ({
    ...(s.userId ? { userId: s.userId } : { guestIdentityId: s.memberId }),
    ...(dto.splitMethod === 'EXACT' ? { exactAmountMinor: s.owedAmountMinor } : null),
    ...(dto.splitMethod === 'PERCENTAGE' && s.percentageBps !== undefined
      ? { percentage: s.percentageBps / 100 }
      : null),
    ...(dto.splitMethod === 'SHARES' && s.shares !== undefined ? { shares: s.shares } : null),
    ...(dto.splitMethod === 'ADJUSTMENT' && s.adjustmentMinor !== undefined
      ? { adjustmentMinor: s.adjustmentMinor }
      : null),
  }));

  const body: Record<string, any> = {
    ...(isCreate ? { context: isGroup ? 'GROUP' : 'DIRECT' } : null),
    ...(isCreate && dto.kind && dto.kind !== 'SPLIT' ? { kind: dto.kind } : null),
    ...(isCreate && isGroup && dto.groupId ? { groupId: dto.groupId } : null),
    ...(isCreate && !isGroup && dto.directWithUserId
      ? { counterpartyUserId: dto.directWithUserId }
      : null),
    ...(dto.title !== undefined ? { title: dto.title } : null),
    ...(dto.totalAmountMinor !== undefined ? { totalAmountMinor: dto.totalAmountMinor } : null),
    ...(isCreate && dto.currency !== undefined ? { currency: dto.currency } : null),
    ...(dto.occurredAt !== undefined ? { expenseDate: dto.occurredAt } : null),
    ...(dto.category !== undefined ? { categoryKey: dto.category } : null),
    ...(dto.notes ? { notes: dto.notes } : null),
    ...(isCreate && dto.clientRequestId ? { idempotencyKey: dto.clientRequestId } : null),
    ...(dto.splitMethod !== undefined ? { splitMethod: dto.splitMethod } : null),
    ...(dto.payers ? { payers } : null),
    ...(dto.splits ? { participants } : null),
    ...(dto.myPayment ? { myPayment: dto.myPayment } : null),
  };
  return body;
}

export const sharedExpensesApi = {
  listGroupExpenses: async (
    groupId: string,
    params: ListGroupExpensesParams = {},
    signal?: AbortSignal,
  ): Promise<{ items: SharedExpenseView[]; nextCursor: string | null }> => {
    const qs = new URLSearchParams();
    if (params.search?.trim()) qs.set('search', params.search.trim());
    if (params.category) qs.set('category', params.category);
    if (params.paidByMemberId) {
      // The backend filters by participant key (u:<userId> / g:<guestId>).
      const id = params.paidByMemberId;
      qs.set('paidByMemberId', /^[ug]:/.test(id) ? id : `u:${id}`);
    }
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.cursor) qs.set('cursor', params.cursor);
    qs.set('limit', String(params.limit ?? 25));
    const res = await apiClient.request<{ items: any[]; nextCursor: string | null }>(
      `/groups/${encodeURIComponent(groupId)}/expenses?${qs.toString()}`,
      { method: 'GET' },
    );
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    return {
      items: (res?.items ?? []).map((e) => normalizeSharedExpense(e)),
      nextCursor: res?.nextCursor ?? null,
    };
  },

  listFriendExpenses: async (
    userId: string,
    cursor?: string | null,
    limit: number = 25,
  ): Promise<{ items: SharedExpenseView[]; nextCursor: string | null }> => {
    const qs = new URLSearchParams();
    qs.set('friendUserId', userId);
    qs.set('limit', String(limit));
    if (cursor) qs.set('cursor', cursor);
    const res = await apiClient.request<{ items: any[]; nextCursor: string | null }>(
      `/shared-expenses?${qs.toString()}`,
      { method: 'GET' },
    );
    return {
      items: (res?.items ?? []).map((e) => normalizeSharedExpense(e)),
      nextCursor: res?.nextCursor ?? null,
    };
  },

  getExpense: async (expenseId: string): Promise<SharedExpenseView> => {
    const res = await apiClient.request<{ expense: any }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}`,
      { method: 'GET' },
    );
    return normalizeSharedExpense(res.expense);
  },

  createExpense: async (dto: CreateSharedExpenseDto): Promise<SharedExpenseView> => {
    const res = await apiClient.request<{ expense: any }>('/shared-expenses', {
      method: 'POST',
      body: toBackendExpenseBody(dto, true),
    });
    if (dto.linkToPersonalTracker && res.expense?.id) {
      await sharedExpensesApi
        .linkToPersonalTracker(res.expense.id, dto.linkToPersonalTracker)
        .catch(() => {});
    }
    return normalizeSharedExpense(res.expense);
  },

  updateExpense: async (
    expenseId: string,
    dto: UpdateSharedExpenseDto,
  ): Promise<SharedExpenseView> => {
    const res = await apiClient.request<{ expense: any }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}`,
      { method: 'PATCH', body: toBackendExpenseBody(dto, false) },
    );
    return normalizeSharedExpense(res.expense);
  },

  deleteExpense: async (expenseId: string): Promise<void> => {
    await apiClient.request(`/shared-expenses/${encodeURIComponent(expenseId)}`, {
      method: 'DELETE',
    });
  },

  restoreExpense: async (expenseId: string): Promise<SharedExpenseView> => {
    const res = await apiClient.request<{ expense: any }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}/restore`,
      { method: 'POST', body: {} },
    );
    return normalizeSharedExpense(res.expense);
  },

  /**
   * Likely duplicates of an expense about to be saved: same group (or friend),
   * same total and currency, within a day. Failures return no duplicates so a
   * flaky check never blocks saving.
   */
  findLikelyDuplicates: async (params: {
    groupId?: string | null;
    counterpartyUserId?: string | null;
    totalAmountMinor: string;
    currency?: string;
    expenseDate?: string;
    excludeExpenseId?: string;
  }): Promise<DuplicateExpenseCandidate[]> => {
    try {
      const res = await apiClient.request<{ duplicates: DuplicateExpenseCandidate[] }>(
        '/shared-expenses/duplicate-check',
        {
          method: 'POST',
          body: {
            ...(params.groupId ? { groupId: params.groupId } : {}),
            ...(!params.groupId && params.counterpartyUserId
              ? { counterpartyUserId: params.counterpartyUserId }
              : {}),
            totalAmountMinor: params.totalAmountMinor,
            ...(params.currency ? { currency: params.currency } : {}),
            ...(params.expenseDate ? { expenseDate: params.expenseDate } : {}),
            ...(params.excludeExpenseId ? { excludeExpenseId: params.excludeExpenseId } : {}),
          },
        },
      );
      return res?.duplicates ?? [];
    } catch {
      return [];
    }
  },

  linkToPersonalTracker: async (
    expenseId: string,
    payload: PersonalTrackerLinkInput,
  ): Promise<{ personalTransactionId: string; expense: SharedExpenseView }> => {
    return apiClient.request<{ personalTransactionId: string; expense: SharedExpenseView }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}/link-personal`,
      { method: 'POST', body: payload },
    );
  },

  listComments: async (expenseId: string): Promise<ExpenseCommentView[]> => {
    const res = await apiClient.request<{
      comments?: ExpenseCommentView[];
      items?: ExpenseCommentView[];
    }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}/comments`,
      { method: 'GET' },
    );
    return res.comments ?? res.items ?? [];
  },

  addComment: async (expenseId: string, body: string): Promise<ExpenseCommentView> => {
    const res = await apiClient.request<{ comment: ExpenseCommentView }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}/comments`,
      { method: 'POST', body: { body } },
    );
    return res.comment;
  },

  updateComment: async (
    expenseId: string,
    commentId: string,
    body: string,
  ): Promise<ExpenseCommentView> => {
    const res = await apiClient.request<{ comment: ExpenseCommentView }>(
      `/shared-expenses/${encodeURIComponent(expenseId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'PATCH', body: { body } },
    );
    return res.comment;
  },

  deleteComment: async (expenseId: string, commentId: string): Promise<void> => {
    await apiClient.request(
      `/shared-expenses/${encodeURIComponent(expenseId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    );
  },

  sendPaymentReminder: async (payload: {
    targetUserId: string;
    groupId?: string;
    currency: string;
    amountMinor: string;
    message?: string;
  }): Promise<{ sent: boolean; nextAllowedAt?: string }> => {
    return apiClient.request<{ sent: boolean; nextAllowedAt?: string }>('/reminders', {
      method: 'POST',
      body: payload,
    });
  },
};
