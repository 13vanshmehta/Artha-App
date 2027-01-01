/**
 * Chat API (contract: backend/docs/CONNECTED_MONEY_CHAT_CONTRACT.md §4).
 * Everything here carries ciphertext only; encryption lives in
 * src/services/chat/chatCrypto.ts and the flow in chatEngine.ts.
 */
import { apiClient } from '../services/apiClient';

export type ConversationKind = 'GROUP' | 'DIRECT';
export type ChatMessageKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
export type ChatEventKind = 'MESSAGE_DELETED' | 'READ' | 'MEMBERS_CHANGED';

export interface ChatDeviceView {
  id: string;
  publicKey: string;
  label: string;
  platform: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface ConversationView {
  id: string;
  kind: ConversationKind;
  groupId: string | null;
  friendUserId: string | null;
  title: string;
  subtitle: string | null;
  avatarUrl: string | null;
  isArchived: boolean;
  lastSeq: string;
  lastReadSeq: string;
  clearedBeforeSeq: string;
  unreadCount: number;
  lastMessageAt: string | null;
  mutedUntil: string | null;
}

export interface RecipientDeviceView {
  deviceId: string;
  userId: string;
  publicKey: string;
}

export interface WireMessage {
  id: string;
  conversationId: string;
  seq: string;
  cursor: string;
  senderId: string;
  senderDeviceId: string;
  clientMessageId: string;
  kind: ChatMessageKind;
  ciphertext: string | null;
  nonce: string | null;
  key: { wrappedKey: string; nonce: string; senderPublicKey: string | null } | null;
  replyToId: string | null;
  mediaId: string | null;
  deleted: boolean;
  createdAt: string;
}

export interface WireEvent {
  conversationId: string;
  kind: ChatEventKind;
  actorId: string;
  messageId: string | null;
  seq: string | null;
  cursor: string;
  createdAt: string;
}

export interface SyncResponse {
  cursor: string;
  messages: WireMessage[];
  events: WireEvent[];
  hasMore: boolean;
}

export interface SendMessageBody {
  clientMessageId: string;
  kind: ChatMessageKind;
  ciphertext: string;
  nonce: string;
  replyToId?: string | null;
  mediaId?: string | null;
  keys: Array<{ deviceId: string; wrappedKey: string; nonce: string }>;
}

export interface MediaUploadTicket {
  mediaId: string;
  storage: 'db' | 's3';
  chunkSize: number;
  uploadUrls: string[] | null;
}

export interface MediaDescriptor {
  mediaId: string;
  kind: ChatMessageKind;
  sizeBytes: number;
  chunkCount: number;
  chunkSize: number;
  storage: 'db' | 's3';
  downloadUrls: string[] | null;
}

const dev = (deviceId: string) => ({ 'X-Chat-Device': deviceId });

export const chatApi = {
  registerDevice: (body: { publicKey: string; label: string; platform: 'ios' | 'android' | 'web' }) =>
    apiClient.request<ChatDeviceView>('/chat/devices', { method: 'POST', body }),

  listDevices: () => apiClient.request<{ devices: ChatDeviceView[] }>('/chat/devices'),

  revokeDevice: (deviceId: string) =>
    apiClient.request<{ revoked: boolean }>(`/chat/devices/${deviceId}`, { method: 'DELETE' }),

  conversations: () =>
    apiClient.request<{ conversations: ConversationView[] }>('/chat/conversations'),

  openDirect: (userId: string) =>
    apiClient.request<{ conversationId: string }>('/chat/direct', {
      method: 'POST',
      body: { userId },
    }),

  openGroup: (groupId: string) =>
    apiClient.request<{ conversationId: string }>(`/chat/groups/${groupId}`, { method: 'POST' }),

  devices: (deviceId: string, conversationId: string) =>
    apiClient.request<{ conversationId: string; devices: RecipientDeviceView[] }>(
      `/chat/conversations/${conversationId}/devices`,
      { headers: dev(deviceId) },
    ),

  send: (deviceId: string, conversationId: string, body: SendMessageBody) =>
    apiClient.request<{ message: WireMessage; replayed: boolean }>(
      `/chat/conversations/${conversationId}/messages`,
      { method: 'POST', body, headers: dev(deviceId), timeoutMs: 20_000 },
    ),

  history: (deviceId: string, conversationId: string, beforeSeq?: string, limit = 40) => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (beforeSeq) qs.set('beforeSeq', beforeSeq);
    return apiClient.request<{ messages: WireMessage[]; hasMore: boolean }>(
      `/chat/conversations/${conversationId}/messages?${qs.toString()}`,
      { headers: dev(deviceId) },
    );
  },

  sync: (deviceId: string, cursor: string, waitMs: number) =>
    apiClient.request<SyncResponse>(`/chat/sync?cursor=${cursor}&waitMs=${waitMs}`, {
      headers: dev(deviceId),
      timeoutMs: waitMs + 15_000,
    }),

  markRead: (deviceId: string, conversationId: string, seq: string) =>
    apiClient.request<{ lastReadSeq: string }>(`/chat/conversations/${conversationId}/read`, {
      method: 'POST',
      body: { seq },
      headers: dev(deviceId),
    }),

  sendTyping: (conversationId: string, isTyping = true) =>
    apiClient.request<{ ok: true }>(`/chat/conversations/${conversationId}/typing`, {
      method: 'POST',
      body: { isTyping },
    }),

  getTyping: (conversationId: string, opts?: { since?: number; waitMs?: number }) => {
    const params = new URLSearchParams();
    if (opts?.since !== undefined) params.set('since', String(opts.since));
    if (opts?.waitMs !== undefined) params.set('waitMs', String(opts.waitMs));
    const qs = params.toString();
    return apiClient.request<{ typingUserIds: string[]; version: number }>(
      `/chat/conversations/${conversationId}/typing${qs ? `?${qs}` : ''}`,
      { timeoutMs: (opts?.waitMs ?? 0) + 10_000 },
    );
  },

  mute: (conversationId: string, mutedUntil: string | null) =>
    apiClient.request<{ ok: boolean }>(`/chat/conversations/${conversationId}`, {
      method: 'PATCH',
      body: { mutedUntil },
    }),

  clear: (conversationId: string) =>
    apiClient.request<{ clearedBeforeSeq: string }>(`/chat/conversations/${conversationId}/clear`, {
      method: 'POST',
    }),

  deleteMessage: (messageId: string) =>
    apiClient.request<{ deleted: boolean }>(`/chat/messages/${messageId}`, { method: 'DELETE' }),

  report: (messageId: string, reason: 'SPAM' | 'ABUSE' | 'FRAUD' | 'OTHER', evidence?: string) =>
    apiClient.request<{ reported: boolean }>(`/chat/messages/${messageId}/report`, {
      method: 'POST',
      body: { reason, ...(evidence ? { evidence } : {}) },
    }),

  createMedia: (body: {
    conversationId: string;
    kind: ChatMessageKind;
    sizeBytes: number;
    chunkCount: number;
  }) => apiClient.request<MediaUploadTicket>('/chat/media', { method: 'POST', body }),

  putChunk: (mediaId: string, index: number, data: string) =>
    apiClient.request<{ received: number }>(`/chat/media/${mediaId}/chunks/${index}`, {
      method: 'PUT',
      body: { data },
      timeoutMs: 60_000,
    }),

  completeMedia: (mediaId: string) =>
    apiClient.request<{ mediaId: string; ready: boolean }>(`/chat/media/${mediaId}/complete`, {
      method: 'POST',
    }),

  describeMedia: (mediaId: string) =>
    apiClient.request<MediaDescriptor>(`/chat/media/${mediaId}`),

  getChunk: (mediaId: string, index: number) =>
    apiClient.request<{ index: number; data: string }>(`/chat/media/${mediaId}/chunks/${index}`, {
      timeoutMs: 60_000,
    }),
};
