import {normalizePhoneE164} from '../services/whatsapp/whatsapp.utils';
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
    case 'PENDING_SENT':case 'PENDING_OUTGOING':
    case 'REQUEST_SENT':
      return ConnectionStatus.REQUEST_SENT;
    case 'PENDING_RECEIVED':case 'PENDING_INCOMING':
    case 'REQUEST_RECEIVED':
      return ConnectionStatus.REQUEST_RECEIVED;
    case 'BLOCKED':
      return ConnectionStatus.BLOCKED;
    default:
      return ConnectionStatus.NONE;
  }
}

const usernameAvailabilityCache = new Map<
  string,
  { available: boolean; reason?: string; checkedAt: number }
>();
const USERNAME_CACHE_TTL_MS = 60_000;

export const socialApi = {
  checkUsernameAvailability: async (
    rawUsername: string,
  ): Promise<{
    available: boolean;
    normalizedUsername: string;
    reason?: string;
  }> => {
    const normalized = rawUsername.trim().replace(/^@/, '').toLowerCase();
    const cached = usernameAvailabilityCache.get(normalized);
    if (cached && Date.now() - cached.checkedAt < USERNAME_CACHE_TTL_MS) {
      return {
        available: cached.available,
        normalizedUsername: normalized,
        reason: cached.reason,
      };
    }
    const res = await apiClient.request<{
      available: boolean;
      normalizedUsername?: string;
      reason?: string;
    }>(
      `/users/username/availability?username=${encodeURIComponent(normalized)}`,
      {
        method: 'GET',
      },
    );
    const result = {
      available: Boolean(res?.available),
      normalizedUsername: res?.normalizedUsername ?? normalized,
      reason: res?.reason,
    };
    usernameAvailabilityCache.set(normalized, {
      available: result.available,
      reason: result.reason,
      checkedAt: Date.now(),
    });
    return result;
  },

  updateUsername: async (username: string): Promise<{ username: string }> => {
    const normalized = username.trim().replace(/^@/, '');
    const res = await apiClient.request<{ username: string }>(
      '/users/me/username',
      {
        method: 'PATCH',
        body: { username: normalized },
      },
    );
    usernameAvailabilityCache.delete(normalized.toLowerCase());
    return res;
  },

  getMyProfile: async (): Promise<SocialProfileMe> => {
    const res = await apiClient.request<any>('/users/me/privacy', {
      method: 'GET',
    });
    const p = res?.profile ?? {};
    const prefs = res?.preferences ?? p.privacySettings ?? res ?? {};
    return {
      id: p.id ?? res?.id ?? '',
      username: p.username ?? res?.username ?? null,
      displayName: p.displayName ?? res?.displayName ?? '',
      avatarUrl: p.avatarUrl ?? res?.avatarUrl ?? null,
      shareUrl: p.shareUrl ?? res?.shareUrl ?? '',
      qrPayload: p.qrPayload ?? res?.qrPayload ?? '',
      privacySettings: {
        discoverableByUsername: prefs.discoverableByUsername ?? true,
        discoverableByDisplayName: prefs.discoverableByDisplayName ?? true,
        discoverableByEmail: prefs.discoverableByEmail ?? true,
        discoverableByPhone: prefs.discoverableByPhone ?? false,
        allowConnectionRequests: prefs.allowConnectionRequests ?? 'EVERYONE',
        allowPaymentReminders: prefs.allowPaymentReminders ?? true,
      },
    };
  },

  updateMyProfile: async (
    dto: UpdateSocialProfileDto,
  ): Promise<SocialProfileMe> => {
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
    contacts: Array<{
      contactId: string;
      phones?: string[];
      emails?: string[];
    }>,
  ): Promise<Record<string, PublicUserSummary>> => {
    const ids = new Map<string, string[]>();
    for (const ct of contacts)
      for (const raw of ct.phones ?? []) {
        const phone = normalizePhoneE164(raw);
        if (phone) ids.set(phone, [...(ids.get(phone) ?? []), ct.contactId]);
      }
    const numbers = [...ids.keys()],
      out: Record<string, PublicUserSummary> = {};
    for (let i = 0; i < numbers.length; i += 500) {
      const phoneNumbers = numbers.slice(i, i + 500);
      const res = await apiClient.request<{
        requiresPhoneVerification?: boolean;
        matches: Array<
          Omit<PublicUserSummary, 'connectionStatus' | 'id'> & {
            userId: string;
            contactIndex: number;
            friendshipStatus: string;
          }
        >;
      }>('/contacts/match', { method: 'POST', body: { phoneNumbers } });
      if (res.requiresPhoneVerification)
        throw new Error(
          'Verify your mobile number in Account to match contacts.',
        );
      for (const m of res.matches)
        for (const key of ids.get(phoneNumbers[m.contactIndex]) ?? [])
          out[key] = {
            id: m.userId,
            displayName: m.displayName,
            avatarUrl: m.avatarUrl,
            username: m.username,
            requestId: m.requestId,
            connectionStatus: mapBackendConnectionStatus(m.friendshipStatus),
          };
    }
    return out;
  },

  getUserProfile: async (userId: string): Promise<PublicUserProfile> => {
    const res = await apiClient.request<any>(
      `/users/${encodeURIComponent(userId)}/profile`,
      { method: 'GET' },
    );
    const p = res.user ?? res.profile ?? res;
    return {
      ...p,
      connectionStatus: mapBackendConnectionStatus(p.connectionStatus),
      requestId: p.requestId ?? p.connectionId ?? null,
      mutualGroupsCount: p.mutualGroupsCount ?? p.mutualConnectionCount ?? 0,
    };
  },

  getUserByUsername: async (username: string): Promise<PublicUserProfile> => {
    const res = await apiClient.request<any>(
      `/users/${encodeURIComponent(username.replace(/^@/, ''))}/profile`,
      { method: 'GET' },
    );
    const p = res.user ?? res.profile ?? res;
    return {
      ...p,
      connectionStatus: mapBackendConnectionStatus(p.connectionStatus),
      requestId: p.requestId ?? p.connectionId ?? null,
      mutualGroupsCount: p.mutualGroupsCount ?? p.mutualConnectionCount ?? 0,
    };
  },

  resolveQrPayload: async (payload: string): Promise<PublicUserProfile> => {
    const raw = payload.trim().split('|')[0].trim();
    let cleaned = raw;

    // Strip custom scheme or https URL prefixes + query/hash/pipe/trailing slashes
    const urlMatch = raw.match(
      /(?:artha:\/\/(?:u|profile)\/|https?:\/\/[^/]+\/(?:u|profile)\/)([^/?#|\s]+)/i,
    );
    if (urlMatch?.[1]) {
      cleaned = urlMatch[1];
    } else {
      cleaned = raw
        .replace(/^artha:\/\/(?:u|profile)\//i, '')
        .split('?')[0]
        .split('#')[0]
        .split('|')[0]
        .replace(/\/+$/, '');
    }

    try {
      cleaned = decodeURIComponent(cleaned);
    } catch {
      // keep raw cleaned string
    }
    cleaned = cleaned.replace(/^@+/, '').trim();

    if (!cleaned || cleaned.toLowerCase() === 'me') {
      throw new Error(
        'Invalid or outdated QR code. Ask your friend to reopen their My QR screen.',
      );
    }

    const res = await apiClient.request<any>(
      `/users/${encodeURIComponent(cleaned)}/profile`,
      { method: 'GET' },
    );
    const p = res.user ?? res.profile ?? res;
    return {
      ...p,
      connectionStatus: mapBackendConnectionStatus(p.connectionStatus),
      requestId: p.requestId ?? p.connectionId ?? null,
      mutualGroupsCount: p.mutualGroupsCount ?? p.mutualConnectionCount ?? 0,
    };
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
      apiClient.request<any>('/connections/requests/incoming', {
        method: 'GET',
      }),
      apiClient.request<any>('/connections/requests/outgoing', {
        method: 'GET',
      }),
    ]);
    const normalizeUser = (u: any) => ({
      id: u?.id ?? '',
      username: u?.username ?? null,
      displayName: u?.displayName ?? 'User',
      avatarUrl: u?.avatarUrl ?? null,
      connectionStatus: u?.connectionStatus ?? ('NONE' as any),
      requestId: u?.requestId ?? null,
    });
    const incoming: ConnectionRequestView[] = (
      inc?.items ??
      inc?.requests ??
      []
    ).map((r: any) => ({
      id: r.id,
      fromUser: normalizeUser(r.fromUser ?? r.requester),
      toUser: normalizeUser(r.toUser ?? r.recipient),
      status: 'PENDING',
      createdAt: r.createdAt ?? new Date().toISOString(),
    }));
    const outgoing: ConnectionRequestView[] = (
      out?.items ??
      out?.requests ??
      []
    ).map((r: any) => ({
      id: r.id,
      fromUser: normalizeUser(r.fromUser ?? r.requester),
      toUser: normalizeUser(r.toUser ?? r.recipient),
      status: 'PENDING',
      createdAt: r.createdAt ?? new Date().toISOString(),
    }));
    return { incoming, outgoing };
  },

  sendConnectionRequest: async (
    targetUserId: string,
    options?: { source?: 'MANUAL' | 'QR' },
  ): Promise<ConnectionRequestView & { autoAccepted?: boolean }> => {
    const res = await apiClient.request<any>('/connections/requests', {
      method: 'POST',
      body: {
        recipientId: targetUserId,
        ...(options?.source ? { source: options.source } : {}),
      },
    });
    const req = res.request ?? res.connection ?? res;
    return { ...req, autoAccepted: Boolean(res?.autoAccepted) };
  },

  acceptConnectionRequest: async (
    requestId: string,
  ): Promise<ConnectionView> => {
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
    await apiClient.request(
      `/connections/requests/${encodeURIComponent(requestId)}/cancel`,
      {
        method: 'POST',
        body: {},
      },
    );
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
