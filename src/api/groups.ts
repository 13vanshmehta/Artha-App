import { apiClient } from '../services/apiClient';
import {
  AddGroupMemberDto,
  CreateGroupDto,
  GroupDetailView,
  GroupInsightsView,
  GroupInviteView,
  GroupMemberView,
  GroupRole,
  JoinCodeView,
  GroupSummaryView,
  InvitationPreview,
  OverallBalancesSummary,
  UpdateGroupDto,
} from './groupsTypes';

/** Guest identities live in group.guests on the backend; the UI lists them as members. */
export function normalizeGuestMember(g: any, groupId?: string): GroupMemberView {
  return {
    id: g.id,
    groupId: g.groupId ?? groupId ?? '',
    userId: null,
    username: null,
    displayName: g.displayName ?? 'Guest',
    avatarUrl: null,
    isGuest: true,
    guestEmail: g.email ?? null,
    role: GroupRole.MEMBER,
    netBalancesByCurrency: [],
    joinedAt: g.createdAt ?? new Date().toISOString(),
  };
}

export function normalizeInvite(raw: any): GroupInviteView {
  return {
    id: raw.id,
    // In-app invitations are accepted by id; link tokens never appear in lists.
    token: raw.token ?? raw.id,
    groupId: raw.groupId ?? raw.group?.id,
    groupName: raw.groupName ?? raw.group?.name ?? 'Group',
    groupCategory: raw.groupCategory ?? raw.group?.category ?? 'OTHER',
    inviterName: raw.inviterName ?? 'Someone',
    inviterUsername: raw.inviterUsername ?? null,
    inviteeEmail: raw.inviteeEmail ?? null,
    status: raw.status ?? 'PENDING',
    shareUrl: raw.shareUrl ?? '',
    createdAt: raw.createdAt ?? new Date().toISOString(),
    expiresAt: raw.expiresAt ?? null,
  };
}

export function normalizeGroupMember(m: any): GroupMemberView {
  const u = m.user ?? {};
  return {
    id: m.id,
    groupId: m.groupId,
    userId: m.userId ?? u.id ?? null,
    username: m.username ?? u.username ?? null,
    displayName: m.displayName ?? u.displayName ?? m.guestName ?? 'Member',
    avatarUrl: m.avatarUrl ?? u.avatarUrl ?? null,
    isGuest: Boolean(m.isGuest || !m.userId),
    guestEmail: m.guestEmail ?? null,
    role: (m.role as GroupRole) ?? GroupRole.MEMBER,
    netBalancesByCurrency: Array.isArray(m.netBalancesByCurrency) ? m.netBalancesByCurrency : [],
    joinedAt: m.joinedAt ?? m.createdAt ?? new Date().toISOString(),
  };
}

export function normalizeGroupSummary(raw: any): GroupSummaryView {
  const members: GroupMemberView[] = Array.isArray(raw.members)
    ? raw.members.map(normalizeGroupMember)
    : [];
  const membersPreview = Array.isArray(raw.membersPreview)
    ? raw.membersPreview
    : members.map((m) => ({
        id: m.id,
        userId: m.userId,
        displayName: m.displayName,
        avatarUrl: m.avatarUrl,
        isGuest: m.isGuest,
      }));
  const netStr = String(raw.myNetBalanceMinor ?? '0');
  const direction =
    raw.balanceDirection ??
    (netStr === '0' ? 'SETTLED' : netStr.startsWith('-') ? 'YOU_OWE' : 'YOU_ARE_OWED');

  return {
    id: raw.id,
    name: raw.name,
    category: raw.category ?? 'OTHER',
    currency: raw.currency ?? 'INR',
    imageUrl: raw.imageUrl ?? null,
    bannerUrl: raw.bannerUrl ?? null,
    simplifyDebts: Boolean(raw.simplifyDebts),
    isArchived: Boolean(raw.isArchived),
    memberCount: typeof raw.memberCount === 'number' ? raw.memberCount : members.length,
    membersPreview,
    myNetBalanceMinor: netStr,
    balanceDirection: direction,
    totalSpendingMinor: String(raw.totalSpendingMinor ?? '0'),
    balancesByCurrency: Array.isArray(raw.balancesByCurrency) ? raw.balancesByCurrency : undefined,
    hasOtherCurrencyBalances: Boolean(raw.hasOtherCurrencyBalances),
    lastActivityAt: raw.lastActivityAt ?? raw.updatedAt ?? null,
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  };
}

/** Maps GET /groups/:id/reports/summary to the insights view. */
export function normalizeGroupInsights(raw: any, members: GroupMemberView[]): GroupInsightsView {
  const currency = raw?.currency ?? 'INR';
  const total = BigInt(String(raw?.totalGroupSpendingMinor ?? '0'));
  const categories = Array.isArray(raw?.byCategory) ? raw.byCategory : [];
  const nameOf = (key: string) => {
    const id = key.slice(2);
    const m = members.find((x) => (x.userId ?? x.id) === id);
    return m?.displayName ?? (key.startsWith('g:') ? 'Guest' : 'Member');
  };
  return {
    totalSpendingByCurrency: [{ currency, amountMinor: total.toString() }],
    categoryBreakdown: categories
      .map((c: any) => {
        const amount = BigInt(String(c.totalMinor ?? c.amountMinor ?? '0'));
        return {
          category: c.categoryKey === 'uncategorized' ? 'Other' : (c.categoryKey ?? c.category ?? 'Other'),
          amountMinor: amount.toString(),
          percentage: total > 0n ? Number((amount * 10000n) / total) / 100 : 0,
        };
      })
      .sort((a: any, b: any) => b.percentage - a.percentage),
    memberSpending: (Array.isArray(raw?.byMember) ? raw.byMember : []).map((m: any) => ({
      memberId: String(m.participantKey ?? '').slice(2),
      displayName: m.displayName ?? nameOf(String(m.participantKey ?? '')),
      paidMinor: String(m.totalPaidMinor ?? m.paidMinor ?? '0'),
      shareMinor: String(m.totalShareMinor ?? m.shareMinor ?? '0'),
    })),
  };
}

export function normalizeGroupDetail(raw: any): GroupDetailView {
  const summary = normalizeGroupSummary(raw);
  const members: GroupMemberView[] = [
    ...(Array.isArray(raw.members) ? raw.members.map(normalizeGroupMember) : []),
    ...(Array.isArray(raw.guests) ? raw.guests.map((g: any) => normalizeGuestMember(g, raw.id)) : []),
  ];
  const spending = Array.isArray(raw.totalSpendingByCurrency)
    ? raw.totalSpendingByCurrency
    : Array.isArray(raw.spendingByCurrency)
      ? raw.spendingByCurrency.map((r: any) => ({
          currency: r.currency,
          amountMinor: String(r.amountMinor ?? r.totalMinor ?? '0'),
        }))
      : [];
  return {
    ...summary,
    memberCount: typeof raw.memberCount === 'number' ? raw.memberCount : members.length,
    myRole: raw.myRole ?? GroupRole.MEMBER,
    members,
    myBalancesByCurrency: Array.isArray(raw.myBalancesByCurrency)
      ? raw.myBalancesByCurrency
      : (summary.balancesByCurrency ?? []),
    totalSpendingByCurrency: spending,
  };
}

export function normalizeJoinCodeToken(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').toUpperCase();
}

export function normalizeJoinCode(raw: any): JoinCodeView {
  const rawCode = normalizeJoinCodeToken(String(raw?.rawCode ?? raw?.code ?? ''));
  const formatted = String(raw?.code ?? rawCode).toUpperCase();
  return {
    invitationId: String(raw?.invitationId ?? ''),
    code: formatted || rawCode,
    rawCode,
    expiresAt: raw?.expiresAt ?? null,
    usesLeft: Number(raw?.usesLeft ?? 0),
  };
}

export const groupsApi = {
  listGroups: async (options?: {
    includeArchived?: boolean;
    search?: string;
  }): Promise<{
    groups: GroupSummaryView[];
    overallSummary?: OverallBalancesSummary;
  }> => {
    const params = new URLSearchParams();
    if (options?.includeArchived) params.set('includeArchived', 'true');
    if (options?.search?.trim()) params.set('search', options.search.trim());
    const qs = params.toString();
    const res = await apiClient.request<{
      groups: any[];
      overallSummary?: OverallBalancesSummary;
    }>(`/groups${qs ? `?${qs}` : ''}`, { method: 'GET' });
    return {
      groups: (res?.groups ?? []).map(normalizeGroupSummary),
      overallSummary: res?.overallSummary,
    };
  },

  createGroup: async (dto: CreateGroupDto): Promise<GroupDetailView> => {
    const { memberUserIds, guestMembers, ...groupPayload } = dto;
    const res = await apiClient.request<{ group: any }>('/groups', {
      method: 'POST',
      body: groupPayload,
    });
    const created = normalizeGroupDetail(res.group);

    if (memberUserIds && memberUserIds.length > 0) {
      await Promise.allSettled(
        memberUserIds.map((userId) =>
          groupsApi.addMember(created.id, { userId }),
        ),
      );
    }
    if (guestMembers && guestMembers.length > 0) {
      await Promise.allSettled(
        guestMembers.map((g) =>
          groupsApi.addMember(created.id, {
            guestName: g.displayName,
            guestEmail: g.email,
            guestPhone: g.phoneNumber,
          }),
        ),
      );
    }

    if (
      (memberUserIds && memberUserIds.length > 0) ||
      (guestMembers && guestMembers.length > 0)
    ) {
      return groupsApi.getGroup(created.id).catch(() => created);
    }
    return created;
  },

  getGroup: async (groupId: string): Promise<GroupDetailView> => {
    const res = await apiClient.request<{ group: any }>(
      `/groups/${encodeURIComponent(groupId)}`,
      { method: 'GET' },
    );
    return normalizeGroupDetail(res.group);
  },

  updateGroup: async (groupId: string, dto: UpdateGroupDto): Promise<GroupDetailView> => {
    await apiClient.request(`/groups/${encodeURIComponent(groupId)}`, {
      method: 'PATCH',
      body: dto,
    });
    // The mutation response has no viewer fields (role, balances); reload them.
    return groupsApi.getGroup(groupId);
  },

  archiveGroup: async (groupId: string): Promise<GroupDetailView> => {
    await apiClient.request(`/groups/${encodeURIComponent(groupId)}/archive`, {
      method: 'POST',
      body: {},
    });
    return groupsApi.getGroup(groupId);
  },

  restoreGroup: async (groupId: string): Promise<GroupDetailView> => {
    await apiClient.request(`/groups/${encodeURIComponent(groupId)}/restore`, {
      method: 'POST',
      body: {},
    });
    return groupsApi.getGroup(groupId);
  },

  deleteGroup: async (groupId: string): Promise<void> => {
    await apiClient.request(`/groups/${encodeURIComponent(groupId)}`, { method: 'DELETE' });
  },

  /** Adds a registered user (userId) or a guest (guestName). */
  addMember: async (groupId: string, dto: AddGroupMemberDto): Promise<GroupMemberView> => {
    if (!dto.userId && dto.guestName?.trim()) {
      const res = await apiClient.request<{ guest?: any; member?: any; autoLinked?: boolean }>(
        `/groups/${encodeURIComponent(groupId)}/guests`,
        {
          method: 'POST',
          body: {
            displayName: dto.guestName.trim(),
            ...(dto.guestEmail?.trim() ? { email: dto.guestEmail.trim() } : {}),
            ...(dto.guestPhone?.trim() ? { phoneNumber: dto.guestPhone.trim() } : {}),
          },
        },
      );
      if (res.autoLinked && res.member) {
        return normalizeGroupMember(res.member);
      }
      return normalizeGuestMember(res.guest, groupId);
    }
    const res = await apiClient.request<{ member: any }>(
      `/groups/${encodeURIComponent(groupId)}/members`,
      {
        method: 'POST',
        body: { userId: dto.userId, ...(dto.role ? { role: dto.role } : {}) },
      },
    );
    return normalizeGroupMember(res.member);
  },

  addGuest: async (
    groupId: string,
    payload: { displayName: string; email: string; phoneNumber: string },
  ): Promise<{ autoLinked: boolean; member: GroupMemberView }> => {
    const res = await apiClient.request<{ guest?: any; member?: any; autoLinked?: boolean }>(
      `/groups/${encodeURIComponent(groupId)}/guests`,
      {
        method: 'POST',
        body: {
          displayName: payload.displayName.trim(),
          email: payload.email.trim(),
          phoneNumber: payload.phoneNumber.trim(),
        },
      },
    );
    return {
      autoLinked: Boolean(res.autoLinked),
      member: res.member
        ? normalizeGroupMember(res.member)
        : normalizeGuestMember(res.guest, groupId),
    };
  },

  getJoinCode: async (groupId: string): Promise<JoinCodeView> => {
    const res = await apiClient.request<any>(
      `/groups/${encodeURIComponent(groupId)}/join-code`,
      { method: 'GET' },
    );
    return normalizeJoinCode(res);
  },

  rotateJoinCode: async (groupId: string): Promise<JoinCodeView> => {
    const res = await apiClient.request<any>(
      `/groups/${encodeURIComponent(groupId)}/join-code/rotate`,
      { method: 'POST', body: {} },
    );
    return normalizeJoinCode(res);
  },

  previewJoinCode: async (code: string): Promise<InvitationPreview> => {
    const token = normalizeJoinCodeToken(code);
    const res = await apiClient.request<{ preview: InvitationPreview }>('/invitations/preview', {
      method: 'POST',
      body: { token },
    });
    return res.preview;
  },

  redeemJoinCode: async (code: string): Promise<{ groupId: string }> => {
    const token = normalizeJoinCodeToken(code);
    const res = await apiClient.request<{ groupId: string }>('/invitations/redeem', {
      method: 'POST',
      body: { token },
    });
    return { groupId: res.groupId };
  },

  /** Member routes are keyed by the member's userId. Guests have no role. */
  updateMemberRole: async (
    groupId: string,
    userId: string,
    role: GroupRole,
  ): Promise<GroupMemberView> => {
    const res = await apiClient.request<{ member: any }>(
      `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/role`,
      { method: 'PATCH', body: { role } },
    );
    return normalizeGroupMember(res.member);
  },

  transferOwnership: async (groupId: string, newOwnerUserId: string): Promise<GroupDetailView> => {
    await apiClient.request(`/groups/${encodeURIComponent(groupId)}/transfer-ownership`, {
      method: 'POST',
      body: { newOwnerUserId },
    });
    return groupsApi.getGroup(groupId);
  },

  removeMember: async (groupId: string, userId: string): Promise<void> => {
    await apiClient.request(
      `/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`,
      { method: 'DELETE' },
    );
  },

  leaveGroup: async (groupId: string): Promise<void> => {
    await apiClient.request(`/groups/${encodeURIComponent(groupId)}/leave`, {
      method: 'POST',
      body: {},
    });
  },

  /** Pending invitations addressed to me. The backend has no "sent" list across groups. */
  listInvitations: async (): Promise<{
    incoming: GroupInviteView[];
    sent: GroupInviteView[];
  }> => {
    const res = await apiClient.request<{ items?: any[] }>('/invitations', { method: 'GET' });
    return { incoming: (res?.items ?? []).map(normalizeInvite), sent: [] };
  },

  createInvitation: async (
    groupId: string,
    payload: { userId?: string; email?: string; phone?: string },
  ): Promise<{ invitation: GroupInviteView; shareUrl: string }> => {
    const res = await apiClient.request<{ invitation: any; inviteUrl?: string }>(
      `/groups/${encodeURIComponent(groupId)}/invitations`,
      {
        method: 'POST',
        body: {
          ...(payload.userId ? { inviteeUserId: payload.userId, channel: 'IN_APP' } : {}),
          ...(payload.email ? { inviteeEmail: payload.email, channel: 'EMAIL' } : {}),
          ...(payload.phone ? { inviteePhone: payload.phone, channel: 'PHONE' } : {}),
        },
      },
    );
    return {
      invitation: normalizeInvite({ ...res.invitation, shareUrl: res.inviteUrl }),
      shareUrl: res.inviteUrl ?? '',
    };
  },

  createInviteLink: async (
    groupId: string,
  ): Promise<{ token: string; shareUrl: string; expiresAt: string | null }> => {
    const res = await apiClient.request<{
      invitation: { expiresAt?: string | null };
      inviteToken: string;
      inviteUrl: string;
    }>(`/groups/${encodeURIComponent(groupId)}/invitations`, {
      method: 'POST',
      body: { channel: 'LINK', maxUses: 1 },
    });
    return {
      token: res.inviteToken,
      shareUrl: res.inviteUrl,
      expiresAt: res.invitation?.expiresAt ?? null,
    };
  },

  /** Read-only look at an invite link: never joins and never uses up the link. */
  previewInviteToken: async (token: string): Promise<InvitationPreview> => {
    const res = await apiClient.request<{ preview: InvitationPreview }>('/invitations/preview', {
      method: 'POST',
      body: { token },
    });
    return res.preview;
  },

  /** Join through an invite link after the user confirmed the preview. */
  redeemInviteToken: async (token: string): Promise<{ groupId: string }> => {
    const res = await apiClient.request<{ groupId: string }>('/invitations/redeem', {
      method: 'POST',
      body: { token },
    });
    return { groupId: res.groupId };
  },

  /** Accept an in-app invitation from the invitations list (by invitation id). */
  acceptInvitation: async (invitationId: string): Promise<{ id: string; name: string }> => {
    const res = await apiClient.request<{ member?: any; groupId?: string; group?: any }>(
      `/invitations/${encodeURIComponent(invitationId)}/accept`,
      { method: 'POST', body: {} },
    );
    const groupId = res.groupId ?? res.group?.id ?? res.member?.groupId;
    const group = await groupsApi.getGroup(groupId).catch(() => null);
    return { id: groupId, name: group?.name ?? res.group?.name ?? 'the group' };
  },

  declineInvitation: async (invitationId: string): Promise<void> => {
    await apiClient.request(`/invitations/${encodeURIComponent(invitationId)}/decline`, {
      method: 'POST',
      body: {},
    });
  },

  getGroupInsights: async (
    groupId: string,
    period: 'THIS_MONTH' | 'THIS_YEAR' | 'ALL_TIME' = 'ALL_TIME',
  ): Promise<GroupInsightsView> => {
    const qs = new URLSearchParams();
    const now = new Date();
    if (period === 'THIS_MONTH') {
      qs.set('from', new Date(now.getFullYear(), now.getMonth(), 1).toISOString());
    } else if (period === 'THIS_YEAR') {
      qs.set('from', new Date(now.getFullYear(), 0, 1).toISOString());
    }
    const [report, group] = await Promise.all([
      apiClient.request<any>(
        `/groups/${encodeURIComponent(groupId)}/reports/summary${qs.toString() ? `?${qs}` : ''}`,
        { method: 'GET' },
      ),
      groupsApi.getGroup(groupId).catch(() => null),
    ]);
    return normalizeGroupInsights(report, group?.members ?? []);
  },
};
