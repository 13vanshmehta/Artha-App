import { apiClient } from '../services/apiClient';
import { socialApi } from './social';
import {
  CollaborativeActivityView,
  ConnectionStatus,
  CreateSettlementDto,
  FriendDetailView,
  GroupBalancesResponse,
  GroupCategory,
  OverallBalancesSummary,
  PeopleBalancesResponse,
  PersonBalanceView,
  SettlementPaymentMethod,
  SettlementView,
  SettleWithPersonDto,
  SettleWithPersonResult,
  MyPaymentInput,
} from './groupsTypes';
import { formatPaise } from '../utils/money';



/** Maps a backend settlement (payer/recipient) to the UI's from/to view. */
export function normalizeSettlement(raw: any): SettlementView {
  return {
    id: raw.id,
    groupId: raw.groupId ?? null,
    groupName: raw.groupName ?? null,
    fromUserId: raw.fromUserId ?? raw.payerUserId ?? null,
    fromDisplayName: raw.fromDisplayName ?? raw.payerDisplayName ?? 'Someone',
    toUserId: raw.toUserId ?? raw.recipientUserId ?? null,
    toDisplayName: raw.toDisplayName ?? raw.recipientDisplayName ?? 'Someone',
    amountMinor: String(raw.amountMinor ?? '0'),
    currency: raw.currency ?? 'INR',
    settledAt: raw.settledAt ?? raw.createdAt,
    paymentMethod: raw.paymentMethod ?? 'OTHER',
    notes: raw.notes ?? null,
    proofUrl: raw.proofUrl ?? null,
    isReversed: raw.isReversed ?? raw.status === 'REVERSED',
    reversedReason: raw.reversedReason ?? raw.reversalReason ?? null,
    personalTransactionId: raw.personalTransactionId ?? null,
    createdByUserId: raw.createdByUserId ?? raw.createdById,
    createdAt: raw.createdAt,
  };
}

const ACTIVITY_TITLES: Record<string, string> = {
  EXPENSE_CREATED: 'Expense added',
  EXPENSE_UPDATED: 'Expense edited',
  EXPENSE_DELETED: 'Expense deleted',
  EXPENSE_RESTORED: 'Expense restored',
  SETTLEMENT_CREATED: 'Payment recorded',
  SETTLEMENT_REVERSED: 'Payment reversed',
  MEMBER_ADDED: 'Member added',
  MEMBER_REMOVED: 'Member removed',
  MEMBER_LEFT: 'Member left',
  GROUP_CREATED: 'Group created',
  GROUP_UPDATED: 'Group updated',
  GROUP_INVITE: 'Invitation',
  EXPENSE_COMMENT: 'New comment',
  PAYMENT_REMINDER: 'Payment reminder',
};

/**
 * Older activity summaries embed raw minor units ("Recorded settlement of
 * 10000 INR"). Rewrite "<digits> <CUR>" as a formatted amount (₹100.00).
 */
export function humanizeActivitySummary(summary: string): string {
  return summary.replace(/\b(\d+) ([A-Z]{3})\b/g, (_m, minor: string, cur: string) => {
    const symbol = cur === 'INR' ? '₹' : `${cur} `;
    return formatPaise(minor, { currencySymbol: symbol });
  });
}

export function normalizeActivity(raw: any): CollaborativeActivityView {
  const type = raw.type ?? raw.eventType;
  const meta = raw.metadata && typeof raw.metadata === 'object' ? raw.metadata : {};
  const summary = String(raw.description ?? raw.summary ?? '');
  return {
    id: raw.id,
    type,
    title: raw.title ?? ACTIVITY_TITLES[type] ?? 'Activity',
    description: humanizeActivitySummary(summary),
    groupId: raw.groupId ?? null,
    groupName: raw.groupName ?? null,
    expenseId: raw.expenseId ?? null,
    settlementId: raw.settlementId ?? null,
    actorUserId: raw.actorUserId ?? raw.actorId ?? null,
    actorDisplayName: raw.actorDisplayName ?? 'Someone',
    amountMinor: raw.amountMinor ?? meta.amountMinor ?? null,
    currency: raw.currency ?? meta.currency ?? null,
    isRead: raw.isRead ?? true,
    createdAt: raw.createdAt,
  };
}

/** Fills fields added after the first contract so older servers still render. */
export function normalizeGroupBalances(raw: any): GroupBalancesResponse {
  const simplifyDebts = Boolean(raw?.simplifyDebts ?? raw?.simplifyDebtsEnabled);
  const rawBalances = Array.isArray(raw?.rawBalances) ? raw.rawBalances : [];
  const simplifiedBalances = Array.isArray(raw?.simplifiedBalances) ? raw.simplifiedBalances : [];
  return {
    simplifyDebts,
    memberNetBalances: Array.isArray(raw?.memberNetBalances) ? raw.memberNetBalances : [],
    rawBalances,
    simplifiedBalances,
    suggestedRepayments: Array.isArray(raw?.suggestedRepayments)
      ? raw.suggestedRepayments
      : simplifyDebts
        ? simplifiedBalances
        : rawBalances,
    stats: Array.isArray(raw?.stats) ? raw.stats : [],
  };
}

export const balancesAndSettlementsApi = {
  getOverallBalances: async (): Promise<OverallBalancesSummary> => {
    const res = await apiClient.request<any>('/balances', { method: 'GET' });
    const rawCurrencies = Array.isArray(res?.byCurrency) ? res.byCurrency : [];
    const byCurrency = rawCurrencies.map((c: any) => ({
      currency: c.currency ?? 'INR',
      netMinor: String(c.netMinor ?? c.netBalanceMinor ?? '0'),
      youAreOwedMinor: String(c.youAreOwedMinor ?? c.totalReceivableMinor ?? '0'),
      youOweMinor: String(c.youOweMinor ?? c.totalOwedMinor ?? '0'),
    }));
    return {
      byCurrency,
      friendBalances: res?.friendBalances ?? [],
    };
  },

  getGroupBalances: async (groupId: string): Promise<GroupBalancesResponse> => {
    const raw = await apiClient.request<any>(`/groups/${encodeURIComponent(groupId)}/balances`, {
      method: 'GET',
    });
    return normalizeGroupBalances(raw);
  },

  /** Net balance with every person across all groups and direct expenses. */
  getPeopleBalances: async (): Promise<PeopleBalancesResponse> => {
    const res = await apiClient.request<PeopleBalancesResponse>('/balances/people', {
      method: 'GET',
    });
    return {
      people: res?.people ?? [],
      totalsByCurrency: res?.totalsByCurrency ?? [],
    };
  },

  getPersonBalance: async (counterpartyKey: string): Promise<PersonBalanceView> => {
    const res = await apiClient.request<{ person: PersonBalanceView }>(
      `/balances/people/${encodeURIComponent(counterpartyKey)}`,
      { method: 'GET' },
    );
    return res.person;
  },

  /**
   * Settle up with one person across every shared group and direct balance.
   * Full settle (no amountMinor) also books zero-cash offsets for contexts that
   * cancel out. Returns 409 BALANCE_CHANGED if expectedNetMinor is stale.
   */
  settleWithPerson: async (dto: SettleWithPersonDto): Promise<SettleWithPersonResult> => {
    const res = await apiClient.request<SettleWithPersonResult>('/balances/people/settle', {
      method: 'POST',
      body: { ...dto, ...(dto.myPayment ? { myPayment: dto.myPayment } : {}) },
    });
    return {
      ...res,
      settlements: (res?.settlements ?? []).map((s: any) => ({
        ...s,
        settlement: normalizeSettlement(s.settlement),
      })),
    };
  },

  /**
   * What I and a friend owe each other. Group amounts come from the people hub
   * (the pair's share of each group's repayments), not my net in that group,
   * which also includes debts with other members.
   */
  getFriendDetail: async (userId: string): Promise<FriendDetailView> => {
    const [person, groupsRes, userProfile] = await Promise.all([
      balancesAndSettlementsApi.getPersonBalance(`u:${userId}`),
      apiClient
        .request<any>(`/friends/${encodeURIComponent(userId)}/balances`, { method: 'GET' })
        .catch(() => null),
      socialApi.getUserProfile(userId).catch(() => null),
    ]);
    const raw = groupsRes?.friend ?? groupsRes ?? {};
    const sharedGroups: any[] = Array.isArray(raw.sharedGroups) ? raw.sharedGroups : [];

    const directBalancesByCurrency = person.breakdown
      .filter((b) => b.contextType === 'DIRECT')
      .map((b) => ({ currency: b.currency, netMinor: b.netMinor, direction: b.direction }));

    const byGroup = new Map<string, FriendDetailView['groupBalances'][number]>();
    for (const g of sharedGroups) {
      byGroup.set(g.groupId, {
        groupId: g.groupId,
        groupName: g.groupName ?? 'Shared Group',
        groupCategory: g.groupCategory ?? GroupCategory.OTHER,
        balancesByCurrency: [],
      });
    }
    for (const b of person.breakdown) {
      if (b.contextType !== 'GROUP' || !b.groupId) continue;
      const entry = byGroup.get(b.groupId) ?? {
        groupId: b.groupId,
        groupName: b.groupName ?? 'Shared Group',
        groupCategory: GroupCategory.OTHER,
        balancesByCurrency: [],
      };
      entry.balancesByCurrency.push({
        currency: b.currency,
        netMinor: b.netMinor,
        direction: b.direction,
      });
      byGroup.set(b.groupId, entry);
    }

    return {
      user: userProfile ?? {
        id: userId,
        username: person.username,
        displayName: person.displayName,
        avatarUrl: person.avatarUrl,
        connectionStatus: ConnectionStatus.CONNECTED,
        shareUrl: `artha://u/${userId}`,
        qrPayload: `artha://u/${userId}`,
        mutualGroupsCount: byGroup.size,
      },
      directBalancesByCurrency,
      groupBalances: [...byGroup.values()],
      netAcrossAllByCurrency: person.balancesByCurrency,
      person,
    };
  },

  listSettlements: async (options?: {
    groupId?: string;
    friendUserId?: string;
    cursor?: string | null;
    limit?: number;
  }): Promise<{ items: SettlementView[]; nextCursor: string | null }> => {
    const qs = new URLSearchParams();
    if (options?.friendUserId) qs.set('friendUserId', options.friendUserId);
    if (options?.cursor) qs.set('cursor', options.cursor);
    qs.set('limit', String(options?.limit ?? 25));
    // A group's history includes payments between other members too.
    const path = options?.groupId
      ? `/groups/${encodeURIComponent(options.groupId)}/settlements?${qs.toString()}`
      : `/settlements?${qs.toString()}`;
    const res = await apiClient.request<{ items: any[]; nextCursor: string | null }>(path, {
      method: 'GET',
    });
    return {
      items: (res?.items ?? []).map(normalizeSettlement),
      nextCursor: res?.nextCursor ?? null,
    };
  },

  /**
   * Records one payment in one group (or direct) context. Amounts come from the
   * server's repayment suggestions, which can be pairwise debts that differ from
   * a member's group net, so the net-only overpayment guard is relaxed.
   */
  createSettlement: async (dto: CreateSettlementDto): Promise<SettlementView> => {
    const res = await apiClient.request<{ settlement: any }>('/settlements', {
      method: 'POST',
      body: {
        context: dto.groupId ? 'GROUP' : 'DIRECT',
        ...(dto.groupId ? { groupId: dto.groupId } : {}),
        ...(dto.fromUserId ? { payerUserId: dto.fromUserId } : {}),
        ...(dto.fromGuestId ? { payerGuestId: dto.fromGuestId } : {}),
        ...(dto.toUserId ? { recipientUserId: dto.toUserId } : {}),
        ...(dto.toGuestId ? { recipientGuestId: dto.toGuestId } : {}),
        amountMinor: dto.amountMinor,
        currency: dto.currency,
        ...(dto.settledAt ? { settledAt: dto.settledAt } : {}),
        ...(dto.paymentMethod ? { paymentMethod: dto.paymentMethod } : {}),
        ...(dto.notes?.trim() ? { notes: dto.notes.trim() } : {}),
        ...(dto.myPayment ? { myPayment: dto.myPayment } : {}),
        idempotencyKey: dto.clientRequestId,
        // Group suggestions can be pairwise debts that differ from a member's
        // net; direct settlements keep the server's overpayment guard.
        ...(dto.groupId ? { allowOverpayment: true } : {}),
      },
    });
    const settlement = normalizeSettlement(res.settlement);
    if (dto.linkToPersonalTracker?.accountId) {
      await apiClient
        .request(`/settlements/${encodeURIComponent(settlement.id)}/link-personal`, {
          method: 'POST',
          body: {
            accountId: dto.linkToPersonalTracker.accountId,
            ...(dto.linkToPersonalTracker.categoryId
              ? { categoryId: dto.linkToPersonalTracker.categoryId }
              : {}),
            ...(dto.paymentMethod ? { paymentMethod: dto.paymentMethod } : {}),
          },
        })
        .catch(() => {});
    }
    return settlement;
  },

  linkSettlementToPersonal: async (
    settlementId: string,
    payload: { accountId: string; categoryId?: string; paymentMethod?: SettlementPaymentMethod },
  ): Promise<void> => {
    await apiClient.request(`/settlements/${encodeURIComponent(settlementId)}/link-personal`, {
      method: 'POST',
      body: payload,
    });
  },

  getSettlement: async (settlementId: string): Promise<SettlementView> => {
    const res = await apiClient.request<{ settlement: any }>(
      `/settlements/${encodeURIComponent(settlementId)}`,
      { method: 'GET' },
    );
    return normalizeSettlement(res.settlement);
  },

  updateSettlement: async (
    settlementId: string,
    dto: {
      amountMinor?: string;
      settledAt?: string;
      paymentMethod?: SettlementPaymentMethod;
      notes?: string;
      proofUrl?: string;
    },
  ): Promise<SettlementView> => {
    const res = await apiClient.request<{ settlement: SettlementView }>(
      `/settlements/${encodeURIComponent(settlementId)}`,
      { method: 'PATCH', body: dto },
    );
    return res.settlement;
  },

  reverseSettlement: async (
    settlementId: string,
    reason?: string,
  ): Promise<SettlementView> => {
    const res = await apiClient.request<{ settlement: any }>(
      `/settlements/${encodeURIComponent(settlementId)}/reverse`,
      { method: 'POST', body: { reason } },
    );
    return normalizeSettlement(res.settlement ?? res);
  },

  verifySettlement: async (
    settlementId: string,
    action: 'CONFIRM' | 'REJECT',
    reason?: string,
  ): Promise<{ settlement: SettlementView; verification: 'CONFIRMED' | 'REJECTED' }> => {
    const res = await apiClient.request<{ settlement: any; verification: 'CONFIRMED' | 'REJECTED' }>(
      `/settlements/${encodeURIComponent(settlementId)}/verify`,
      { method: 'POST', body: { action, ...(reason ? { reason } : {}) } },
    );
    return {
      settlement: normalizeSettlement(res.settlement ?? res),
      verification: res.verification,
    };
  },

  listActivity: async (options?: {
    groupId?: string;
    unreadOnly?: boolean;
    cursor?: string | null;
    limit?: number;
  }): Promise<{
    items: CollaborativeActivityView[];
    unreadCount: number;
    nextCursor: string | null;
  }> => {
    const qs = new URLSearchParams();
    if (options?.unreadOnly) qs.set('unreadOnly', 'true');
    if (options?.cursor) qs.set('cursor', options.cursor);
    qs.set('limit', String(options?.limit ?? 30));
    const path = options?.groupId
      ? `/groups/${encodeURIComponent(options.groupId)}/activity?${qs.toString()}`
      : `/activity?${qs.toString()}`;
    const res = await apiClient.request<any>(path, { method: 'GET' });
    return {
      items: (res?.items ?? res?.activity ?? []).map(normalizeActivity),
      unreadCount: typeof res?.unreadCount === 'number' ? res.unreadCount : 0,
      nextCursor: res?.nextCursor ?? null,
    };
  },

  markActivityRead: async (activityId: string): Promise<void> => {
    await apiClient.request(`/notifications/${encodeURIComponent(activityId)}/read`, {
      method: 'POST',
      body: {},
    });
  },

  markAllActivityRead: async (): Promise<void> => {
    await apiClient.request('/notifications/read-all', { method: 'POST', body: {} });
  },
};
