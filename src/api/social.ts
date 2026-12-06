import { apiClient } from '../services/apiClient';
import {
  ConnectionRequestView,
  ConnectionStatus,
  ConnectionView,
  PublicUserProfile,
  PublicUserSummary,
  SocialProfileMe,
  UpdateSocialProfileDto,
} from './groupsTypes';

function mapBackendConnectionStatus(status: string | undefined): ConnectionStatus {
  switch (status) {
    case 'ACCEPTED':
    case 'CONNECTED':
      return ConnectionStatus.CONNECTED;
    case 'PENDING_OUTGOING':
    case 'REQUEST_SENT':
      return ConnectionStatus.REQUEST_SENT;
    case 'PENDING_INCOMING':
    case 'REQUEST_RECEIVED':
      return ConnectionStatus.REQUEST_RECEIVED;
    case 'BLOCKED':
      return ConnectionStatus.BLOCKED;
    default:
      return ConnectionStatus.NONE;
  }
}

export const socialApi = {
  getMyProfile: async (): Promise<SocialProfileMe> => {
    const res = await apiClient.request<any>('/users/me/privacy', {
      method: 'GET',
    });
    const p = res?.profile ?? res ?? {};
    return {
      id: p.id ?? '',
      username: p.username ?? null,
      displayName: p.displayName ?? '',
      avatarUrl: p.avatarUrl ?? null,
      shareUrl: p.shareUrl ?? '',
      qrPayload: p.qrPayload ?? '',
      privacySettings: {
        discoverableByUsername: p.privacySettings?.discoverableByUsername ?? p.discoverableByUsername ?? true,
        discoverableByDisplayName: p.privacySettings?.discoverableByDisplayName ?? p.discoverableByDisplayName ?? true,
        discoverableByEmail: p.privacySettings?.discoverableByEmail ?? p.discoverableByEmail ?? true,
        discoverableByPhone: p.privacySettings?.discoverableByPhone ?? p.discoverableByPhone ?? true,
        allowConnectionRequests: p.privacySettings?.allowConnectionRequests ?? p.allowConnectionRequests ?? 'EVERYONE',
        allowPaymentReminders: p.privacySettings?.allowPaymentReminders ?? p.allowPaymentReminders ?? true,
      },
    };
  },

  updateMyProfile: async (dto: UpdateSocialProfileDto): Promise<SocialProfileMe> => {
    if (dto.username) {
      await apiClient.request('/users/me/username', {
        method: 'PATCH',
        body: { username: dto.username },
      });
    }
    const res = await apiClient.request<any>('/users/me/privacy', {
      method: 'PATCH',
      body: dto.privacySettings ?? dto,
    });
    return res.profile ?? res;
  },

  searchUsers: async (
    query: string,
    cursor?: string | null,
    limit: number = 20,
    signal?: AbortSignal,
  ): Promise<{ items: PublicUserSummary[]; nextCursor: string | null }> => {
    const params = new URLSearchParams();
    params.set('q', query.trim());
    params.set('limit', String(limit));
    if (cursor) params.set('cursor', cursor);
    const res = await apiClient.request<any>(
      `/users/discover?${params.toString()}`,
      { method: 'GET' },
    );
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    return {
      items: res?.items ?? res?.users ?? [],
      nextCursor: res?.nextCursor ?? null,
    };
  },

  matchContacts: async (
    contacts: Array<{ contactId: string; phones?: string[]; emails?: string[] }>,
  ): Promise<Record<string, PublicUserSummary>> => {
    if (contacts.length === 0) return {};
    const res = await apiClient.request<any>('/users/match-contacts', {
      method: 'POST',
      body: { contacts: contacts.slice(0, 500) },
    });
    const out: Record<string, PublicUserSummary> = {};
    for (const m of res?.matches ?? []) {
      if (m?.contactId && m?.user?.id) {
        out[m.contactId] = {
          id: m.user.id,
          username: m.user.username ?? null,
          displayName: m.user.displayName ?? '',
          avatarUrl: m.user.avatarUrl ?? null,
          connectionStatus: mapBackendConnectionStatus(m.user.connectionStatus),
          requestId: m.user.requestId ?? null,
        };
      }
    }
    return out;
  },

  getUserProfile: async (userId: string): Promise<PublicUserProfile> => {
    const res = await apiClient.request<any>(
      `/users/${encodeURIComponent(userId)}/profile`,
      { method: 'GET' },
    );
    return res.user ?? res.profile ?? res;
  },

  getUserByUsername: async (username: string): Promise<PublicUserProfile> => {
    const res = await apiClient.request<any>(
      `/users/${encodeURIComponent(username.replace(/^@/, ''))}/profile`,
      { method: 'GET' },
    );
    return res.user ?? res.profile ?? res;
  },

  resolveQrPayload: async (payload: string): Promise<PublicUserProfile> => {
    const cleaned = payload.replace(/^artha:\/\/u\//i, '').replace(/^@/, '').trim();
    const res = await apiClient.request<any>(
      `/users/${encodeURIComponent(cleaned)}/profile`,
      { method: 'GET' },
    );
    return res.user ?? res.profile ?? res;
  },

  listConnections: async (
    search?: string,
    cursor?: string | null,
    limit: number = 30,
  ): Promise<{ items: ConnectionView[]; nextCursor: string | null }> => {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    if (search?.trim()) params.set('search', search.trim());
    if (cursor) params.set('cursor', cursor);
    const res = await apiClient.request<any>(
      `/connections?${params.toString()}`,
      { method: 'GET' },
    );
    const rawItems: any[] = res?.items ?? res?.connections ?? [];
    const items: ConnectionView[] = rawItems.map((c: any) => {
      const u = c.user ?? c;
      return {
        userId: u.userId ?? u.id ?? c.userId,
        username: u.username ?? null,
        displayName: u.displayName ?? 'User',
        avatarUrl: u.avatarUrl ?? null,
        connectedAt: c.connectedAt ?? new Date().toISOString(),
      };
    });
    return {
      items,
      nextCursor: res?.nextCursor ?? null,
    };
  },

  listConnectionRequests: async (): Promise<{
    incoming: ConnectionRequestView[];
    outgoing: ConnectionRequestView[];
  }> => {
    const [inc, out] = await Promise.all([
      apiClient.request<any>('/connections/requests/incoming', { method: 'GET' }),
      apiClient.request<any>('/connections/requests/outgoing', { method: 'GET' }),
    ]);
    const normalizeUser = (u: any) => ({
      id: u?.id ?? '',
      username: u?.username ?? null,
      displayName: u?.displayName ?? 'User',
      avatarUrl: u?.avatarUrl ?? null,
      connectionStatus: u?.connectionStatus ?? ('NONE' as any),
      requestId: u?.requestId ?? null,
    });
    const incoming: ConnectionRequestView[] = (inc?.items ?? inc?.requests ?? []).map((r: any) => ({
      id: r.id,
      fromUser: normalizeUser(r.fromUser ?? r.requester),
      toUser: normalizeUser(r.toUser ?? r.recipient),
      status: 'PENDING',
      createdAt: r.createdAt ?? new Date().toISOString(),
    }));
    const outgoing: ConnectionRequestView[] = (out?.items ?? out?.requests ?? []).map((r: any) => ({
      id: r.id,
      fromUser: normalizeUser(r.fromUser ?? r.requester),
      toUser: normalizeUser(r.toUser ?? r.recipient),
      status: 'PENDING',
      createdAt: r.createdAt ?? new Date().toISOString(),
    }));
    return { incoming, outgoing };
  },

  sendConnectionRequest: async (targetUserId: string): Promise<ConnectionRequestView> => {
    const res = await apiClient.request<any>(
      '/connections/requests',
      { method: 'POST', body: { recipientId: targetUserId } },
    );
    return res.request ?? res;
  },

  acceptConnectionRequest: async (requestId: string): Promise<ConnectionView> => {
    const res = await apiClient.request<any>(
      `/connections/requests/${encodeURIComponent(requestId)}/accept`,
      { method: 'POST', body: {} },
    );
    return res.connection ?? res;
  },

  declineConnectionRequest: async (requestId: string): Promise<void> => {
    await apiClient.request(
      `/connections/requests/${encodeURIComponent(requestId)}/decline`,
      { method: 'POST', body: {} },
    );
  },

  cancelConnectionRequest: async (requestId: string): Promise<void> => {
    await apiClient.request(`/connections/requests/${encodeURIComponent(requestId)}/cancel`, {
      method: 'POST',
      body: {},
    });
  },

  removeConnection: async (userId: string): Promise<void> => {
    await apiClient.request(`/connections/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  },

  listBlockedUsers: async (): Promise<PublicUserSummary[]> => {
    const res = await apiClient.request<any>('/blocks', {
      method: 'GET',
    });
    return res?.items ?? res?.blocks ?? [];
  },

  blockUser: async (userId: string): Promise<void> => {
    await apiClient.request('/blocks', {
      method: 'POST',
      body: { targetUserId: userId },
    });
  },

  unblockUser: async (userId: string): Promise<void> => {
    await apiClient.request(`/blocks/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
  },
};
