/**
 * Chat engine: one per signed-in user. Owns this device's chat identity, the
 * long-poll sync loop, encryption on send/receive and an in-memory message
 * store the UI subscribes to (useChat.ts).
 *
 * Design notes
 * - One sync loop for all chats: GET /chat/sync?cursor&waitMs returns as soon
 *   as anything arrives for this device. The cursor is persisted only after the
 *   batch is applied, so nothing is lost when the app is killed mid-way.
 * - Sending is optimistic: the message shows immediately as "sending" and is
 *   reconciled by clientMessageId (retries are idempotent on the server).
 * - Decrypted text stays in memory only; history is re-fetched (ciphertext)
 *   and decrypted on demand.
 */
import { Platform } from 'react-native';
import {
  chatApi,
  ChatMessageKind,
  ConversationView,
  RecipientDeviceView,
  WireEvent,
  WireMessage,
} from '../../api/chat';
import { ApiError } from '../apiClient';
import { generateClientTransactionId } from '../../utils/idempotency';
import {
  ChatPayload,
  fromBase64,
  generateDeviceKeyPair,
  openMediaChunk,
  openMessage,
  sealMedia,
  sealMessage,
  toBase64,
} from './chatCrypto';
import { ChatIdentity, clearChatIdentity, loadChatIdentity, saveChatIdentity } from './chatKeyStore';

export type ChatItemStatus = 'sending' | 'sent' | 'failed';

export interface ChatItem {
  /** Server id, or `local:<clientMessageId>` while sending. */
  id: string;
  clientMessageId: string;
  conversationId: string;
  seq: number | null;
  senderId: string;
  mine: boolean;
  kind: ChatMessageKind;
  payload: ChatPayload | null;
  /** True when this device can't decrypt it (sent before this device joined). */
  unreadable: boolean;
  deleted: boolean;
  replyToId: string | null;
  mediaId: string | null;
  createdAt: string;
  status: ChatItemStatus;
  /** Someone else has read it (direct chats: the friend; groups: anyone). */
  seen: boolean;
}

interface ConversationState {
  items: Map<string, ChatItem>; // by clientMessageId
  byServerId: Map<string, string>; // server id -> clientMessageId
  oldestSeq: number | null;
  hasOlder: boolean;
  loaded: boolean;
  othersReadSeq: number;
  devices: { list: RecipientDeviceView[]; at: number } | null;
}

const DEVICE_CACHE_MS = 5 * 60 * 1000;
const LONG_POLL_MS = 25_000;
const BACKOFF_MS = [1_000, 2_000, 5_000, 15_000];
export const MAX_TEXT_LENGTH = 4_000;

type Listener = () => void;

function storage(): { getString(k: string): string | undefined; set(k: string, v: string): void; remove?(k: string): void } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createMMKV } = require('react-native-mmkv');
    return createMMKV({ id: 'artha_chat' });
  } catch {
    return null;
  }
}

function deviceLabel(): string {
  if (Platform.OS === 'ios') return (Platform as { isPad?: boolean }).isPad ? 'iPad' : 'iPhone';
  if (Platform.OS === 'android') return 'Android phone';
  return 'Web app';
}

function platformName(): 'ios' | 'android' | 'web' {
  return Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
}

export class ChatEngine {
  private identity: ChatIdentity | null = null;
  private initPromise: Promise<ChatIdentity> | null = null;
  private running = false;
  private loopId = 0;
  private cursor = '0';
  private readonly kv = storage();
  private readonly convs = new Map<string, ConversationState>();
  private conversations: ConversationView[] = [];
  private listeners = new Set<Listener>();
  private version = 0;
  private activeConversationId: string | null = null;

  constructor(readonly userId: string) {}

  // ------------------------------------------------------------ store

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getVersion = (): number => this.version;

  private emit(): void {
    this.version += 1;
    this.listeners.forEach((l) => l());
  }

  getConversations(): ConversationView[] {
    return this.conversations;
  }

  getMessages(conversationId: string): ChatItem[] {
    const st = this.convs.get(conversationId);
    if (!st) return [];
    return [...st.items.values()].sort((a, b) => {
      if (a.seq !== null && b.seq !== null) return a.seq - b.seq;
      if (a.seq === null && b.seq === null) return a.createdAt.localeCompare(b.createdAt);
      return a.seq === null ? 1 : -1;
    });
  }

  hasOlder(conversationId: string): boolean {
    return this.convs.get(conversationId)?.hasOlder ?? false;
  }

  totalUnread(): number {
    return this.conversations.reduce((n, c) => n + (c.isArchived ? 0 : c.unreadCount), 0);
  }

  private state(conversationId: string): ConversationState {
    let st = this.convs.get(conversationId);
    if (!st) {
      st = {
        items: new Map(),
        byServerId: new Map(),
        oldestSeq: null,
        hasOlder: true,
        loaded: false,
        othersReadSeq: 0,
        devices: null,
      };
      this.convs.set(conversationId, st);
    }
    return st;
  }

  // ------------------------------------------------------------ identity

  async ready(): Promise<ChatIdentity> {
    if (this.identity) return this.identity;
    if (!this.initPromise) {
      this.initPromise = this.setupIdentity().finally(() => {
        this.initPromise = null;
      });
    }
    return this.initPromise;
  }

  private async setupIdentity(): Promise<ChatIdentity> {
    const stored = await loadChatIdentity(this.userId);
    if (stored) {
      this.identity = stored;
    } else {
      const keys = generateDeviceKeyPair();
      const device = await chatApi.registerDevice({
        publicKey: keys.publicKey,
        label: deviceLabel(),
        platform: platformName(),
      });
      const identity: ChatIdentity = {
        userId: this.userId,
        deviceId: device.id,
        publicKey: keys.publicKey,
        secretKey: keys.secretKey,
      };
      await saveChatIdentity(identity);
      this.identity = identity;
      this.cursor = '0';
      this.kv?.set(this.cursorKey(), '0');
    }
    this.cursor = this.kv?.getString(this.cursorKey()) ?? '0';
    return this.identity;
  }

  /** Server says this device was removed: make a new identity (old history becomes unreadable here). */
  private async resetIdentity(): Promise<ChatIdentity> {
    if (this.identity) this.kv?.remove?.(this.cursorKey());
    await clearChatIdentity(this.userId);
    this.identity = null;
    this.convs.clear();
    return this.ready();
  }

  private cursorKey(): string {
    return `cursor:${this.userId}:${this.identity?.deviceId ?? 'none'}`;
  }

  private async withDevice<T>(fn: (id: ChatIdentity) => Promise<T>): Promise<T> {
    const id = await this.ready();
    try {
      return await fn(id);
    } catch (err) {
      if (err instanceof ApiError && err.errorCode === 'CHAT_DEVICE_REVOKED') {
        return fn(await this.resetIdentity());
      }
      throw err;
    }
  }

  // ------------------------------------------------------------ conversations

  async refreshConversations(): Promise<ConversationView[]> {
    const { conversations } = await chatApi.conversations();
    this.conversations = conversations;
    this.emit();
    return conversations;
  }

  async openDirect(friendUserId: string): Promise<string> {
    const { conversationId } = await chatApi.openDirect(friendUserId);
    void this.refreshConversations().catch(() => undefined);
    return conversationId;
  }

  async openGroup(groupId: string): Promise<string> {
    const { conversationId } = await chatApi.openGroup(groupId);
    void this.refreshConversations().catch(() => undefined);
    return conversationId;
  }

  /** Call when a chat screen opens/closes; marks it read and loads history. */
  async setActiveConversation(conversationId: string | null): Promise<void> {
    this.activeConversationId = conversationId;
    if (!conversationId) return;
    const st = this.state(conversationId);
    if (!st.loaded) await this.loadOlder(conversationId);
    await this.markRead(conversationId);
  }

  async loadOlder(conversationId: string): Promise<void> {
    const st = this.state(conversationId);
    if (st.loaded && !st.hasOlder) return;
    const page = await this.withDevice((id) =>
      chatApi.history(
        id.deviceId,
        conversationId,
        st.oldestSeq !== null ? String(st.oldestSeq) : undefined,
      ),
    );
    for (const m of page.messages) this.ingest(m);
    st.hasOlder = page.hasMore;
    st.loaded = true;
    this.emit();
  }

  async markRead(conversationId: string): Promise<void> {
    const conv = this.conversations.find((c) => c.id === conversationId);
    const items = this.getMessages(conversationId);
    const last = [...items].reverse().find((i) => i.seq !== null);
    const lastSeq = Math.max(Number(conv?.lastSeq ?? 0), last?.seq ?? 0);
    if (!lastSeq || Number(conv?.lastReadSeq ?? 0) >= lastSeq) return;
    if (conv) {
      conv.lastReadSeq = String(lastSeq);
      conv.unreadCount = 0;
      this.emit();
    }
    await this.withDevice((id) => chatApi.markRead(id.deviceId, conversationId, String(lastSeq))).catch(
      () => undefined,
    );
  }

  // ------------------------------------------------------------ receive

  private itemKey(senderId: string, clientMessageId: string): string {
    return senderId === this.userId ? clientMessageId : `${senderId}:${clientMessageId}`;
  }

  private ingest(m: WireMessage): ChatItem {
    const st = this.state(m.conversationId);
    const id = this.identity;
    const key = this.itemKey(m.senderId, m.clientMessageId);
    const prior = st.items.get(key);
    const opened = m.deleted || !id ? null : openMessage(m, id.secretKey);
    // Our own optimistic copy already holds the plaintext.
    const payload = m.deleted ? null : opened ?? prior?.payload ?? null;
    const seq = Number(m.seq);
    const mine = m.senderId === this.userId;
    const item: ChatItem = {
      id: m.id,
      clientMessageId: m.clientMessageId,
      conversationId: m.conversationId,
      seq,
      senderId: m.senderId,
      mine,
      kind: m.kind,
      payload,
      unreadable: !m.deleted && !payload,
      deleted: m.deleted,
      replyToId: m.replyToId,
      mediaId: m.mediaId,
      createdAt: m.createdAt,
      status: 'sent',
      seen: mine && (prior?.seen || seq <= st.othersReadSeq),
    };
    st.items.set(key, item);
    st.byServerId.set(m.id, key);
    if (st.oldestSeq === null || seq < st.oldestSeq) st.oldestSeq = seq;
    return item;
  }

  private applyEvent(e: WireEvent): void {
    const st = this.state(e.conversationId);
    if (e.kind === 'MESSAGE_DELETED' && e.messageId) {
      const key = st.byServerId.get(e.messageId);
      const item = key ? st.items.get(key) : undefined;
      if (item) st.items.set(key!, { ...item, deleted: true, payload: null });
    } else if (e.kind === 'READ' && e.actorId !== this.userId && e.seq) {
      const seq = Number(e.seq);
      if (seq > st.othersReadSeq) {
        st.othersReadSeq = seq;
        st.items.forEach((item, key) => {
          if (item.mine && item.seq !== null && item.seq <= seq && !item.seen) {
            st.items.set(key, { ...item, seen: true });
          }
        });
      }
    } else if (e.kind === 'MEMBERS_CHANGED') {
      st.devices = null;
    }
  }

  private applySync(messages: WireMessage[], events: WireEvent[]): void {
    const touched = new Set<string>();
    for (const m of messages) {
      const item = this.ingest(m);
      touched.add(m.conversationId);
      const conv = this.conversations.find((c) => c.id === m.conversationId);
      if (conv) {
        if (Number(m.seq) > Number(conv.lastSeq)) conv.lastSeq = m.seq;
        conv.lastMessageAt = m.createdAt;
        if (!item.mine && m.conversationId !== this.activeConversationId) {
          conv.unreadCount = Math.min(999, conv.unreadCount + 1);
        }
      }
    }
    for (const e of events) this.applyEvent(e);
    if (messages.some((m) => !this.conversations.some((c) => c.id === m.conversationId))) {
      void this.refreshConversations().catch(() => undefined);
    }
    this.conversations.sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));
    if (this.activeConversationId && touched.has(this.activeConversationId)) {
      void this.markRead(this.activeConversationId);
    }
    if (messages.length || events.length) this.emit();
  }

  /** Starts the sync loop (foreground only). Safe to call repeatedly. */
  start(): void {
    if (this.running) return;
    this.running = true;
    const myLoop = ++this.loopId;
    void (async () => {
      let failures = 0;
      let waitMs = 0; // first call returns immediately (catch up)
      while (this.running && myLoop === this.loopId) {
        try {
          const id = await this.ready();
          const res = await chatApi.sync(id.deviceId, this.cursor, waitMs);
          if (myLoop !== this.loopId) return;
          this.applySync(res.messages, res.events);
          this.cursor = res.cursor;
          this.kv?.set(this.cursorKey(), res.cursor);
          failures = 0;
          waitMs = res.hasMore ? 0 : LONG_POLL_MS;
        } catch (err) {
          if (err instanceof ApiError && err.errorCode === 'CHAT_DEVICE_REVOKED') {
            await this.resetIdentity().catch(() => undefined);
          }
          const delay = BACKOFF_MS[Math.min(failures, BACKOFF_MS.length - 1)];
          failures += 1;
          waitMs = 0;
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    })();
  }

  stop(): void {
    this.running = false;
    this.loopId += 1;
  }

  // ------------------------------------------------------------ send

  private async recipients(conversationId: string, force = false): Promise<RecipientDeviceView[]> {
    const st = this.state(conversationId);
    if (!force && st.devices && Date.now() - st.devices.at < DEVICE_CACHE_MS) return st.devices.list;
    const { devices } = await this.withDevice((id) => chatApi.devices(id.deviceId, conversationId));
    st.devices = { list: devices, at: Date.now() };
    return devices;
  }

  private async deliver(
    conversationId: string,
    clientMessageId: string,
    kind: ChatMessageKind,
    payload: ChatPayload,
    extra: { replyToId?: string | null; mediaId?: string | null },
  ): Promise<WireMessage> {
    let devices = await this.recipients(conversationId);
    for (let attempt = 0; ; attempt += 1) {
      const id = await this.ready();
      const sealed = sealMessage(payload, devices, id.secretKey);
      try {
        const res = await chatApi.send(id.deviceId, conversationId, {
          clientMessageId,
          kind,
          ...sealed,
          replyToId: extra.replyToId ?? null,
          mediaId: extra.mediaId ?? null,
        });
        return res.message;
      } catch (err) {
        if (err instanceof ApiError && err.errorCode === 'DEVICE_LIST_CHANGED' && attempt < 2) {
          const list = (err.details?.devices as RecipientDeviceView[] | undefined) ?? null;
          devices = list ?? (await this.recipients(conversationId, true));
          this.state(conversationId).devices = { list: devices, at: Date.now() };
          continue;
        }
        if (err instanceof ApiError && err.errorCode === 'CHAT_DEVICE_REVOKED' && attempt < 2) {
          await this.resetIdentity();
          devices = await this.recipients(conversationId, true);
          continue;
        }
        throw err;
      }
    }
  }

  private addOptimistic(
    conversationId: string,
    kind: ChatMessageKind,
    payload: ChatPayload,
    replyToId: string | null,
  ): ChatItem {
    const clientMessageId = generateClientTransactionId().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
    const item: ChatItem = {
      id: `local:${clientMessageId}`,
      clientMessageId,
      conversationId,
      seq: null,
      senderId: this.userId,
      mine: true,
      kind,
      payload,
      unreadable: false,
      deleted: false,
      replyToId,
      mediaId: null,
      createdAt: new Date().toISOString(),
      status: 'sending',
      seen: false,
    };
    this.state(conversationId).items.set(clientMessageId, item);
    this.emit();
    return item;
  }

  private settle(item: ChatItem, result: WireMessage | null): void {
    const st = this.state(item.conversationId);
    if (result) {
      this.ingest({ ...result });
      const conv = this.conversations.find((c) => c.id === item.conversationId);
      if (conv) {
        conv.lastMessageAt = result.createdAt;
        conv.lastSeq = result.seq;
        conv.lastReadSeq = result.seq;
      }
    } else {
      const cur = st.items.get(item.clientMessageId);
      if (cur) st.items.set(item.clientMessageId, { ...cur, status: 'failed' });
    }
    this.emit();
  }

  async sendText(conversationId: string, text: string, replyToId: string | null = null): Promise<void> {
    const body = text.trim().slice(0, MAX_TEXT_LENGTH);
    if (!body) return;
    const payload: ChatPayload = { v: 1, t: 'text', body };
    const item = this.addOptimistic(conversationId, 'TEXT', payload, replyToId);
    await this.trySend(item);
  }

  /** Retries a failed message (same clientMessageId, so it can't duplicate). */
  async retry(item: ChatItem): Promise<void> {
    if (item.status !== 'failed' || !item.payload) return;
    this.state(item.conversationId).items.set(item.clientMessageId, { ...item, status: 'sending' });
    this.emit();
    await this.trySend(item);
  }

  private async trySend(item: ChatItem): Promise<void> {
    try {
      const msg = await this.deliver(item.conversationId, item.clientMessageId, item.kind, item.payload!, {
        replyToId: item.replyToId,
        mediaId: item.mediaId,
      });
      this.settle(item, msg);
    } catch {
      this.settle(item, null);
    }
  }

  /** Encrypts, uploads and sends a picture/video/voice note/file. */
  async sendMedia(
    conversationId: string,
    input: {
      kind: Exclude<ChatMessageKind, 'TEXT'>;
      bytes: Uint8Array;
      mime: string;
      name?: string;
      w?: number;
      h?: number;
      durationMs?: number;
      thumb?: string;
      caption?: string;
    },
    onProgress?: (fraction: number) => void,
  ): Promise<void> {
    const sealed = sealMedia(input.bytes);
    const t = input.kind.toLowerCase() as 'image' | 'video' | 'audio' | 'file';
    const payload: ChatPayload = {
      v: 1,
      t,
      mediaKey: sealed.mediaKey,
      noncePrefix: sealed.noncePrefix,
      mime: input.mime,
      size: input.bytes.length,
      ...(input.name ? { name: input.name } : {}),
      ...(input.w ? { w: input.w } : {}),
      ...(input.h ? { h: input.h } : {}),
      ...(input.durationMs ? { durationMs: input.durationMs } : {}),
      ...(input.thumb ? { thumb: input.thumb } : {}),
      ...(input.caption ? { caption: input.caption.slice(0, MAX_TEXT_LENGTH) } : {}),
    };
    const item = this.addOptimistic(conversationId, input.kind, payload, null);
    try {
      const ticket = await chatApi.createMedia({
        conversationId,
        kind: input.kind,
        sizeBytes: sealed.sizeBytes,
        chunkCount: sealed.chunks.length,
      });
      for (let i = 0; i < sealed.chunks.length; i += 1) {
        if (ticket.storage === 's3' && ticket.uploadUrls) {
          const res = await fetch(ticket.uploadUrls[i], {
            method: 'PUT',
            body: sealed.chunks[i] as unknown as BodyInit,
          });
          if (!res.ok) throw new Error(`Upload failed (${res.status})`);
        } else {
          await chatApi.putChunk(ticket.mediaId, i, toBase64(sealed.chunks[i]));
        }
        onProgress?.((i + 1) / sealed.chunks.length);
      }
      await chatApi.completeMedia(ticket.mediaId);
      const withMedia = { ...item, mediaId: ticket.mediaId };
      this.state(conversationId).items.set(item.clientMessageId, withMedia);
      await this.trySend(withMedia);
    } catch {
      this.settle(item, null);
    }
  }

  /** Downloads and decrypts an attachment. */
  async downloadMedia(item: ChatItem): Promise<Uint8Array> {
    const p = item.payload;
    if (!item.mediaId || !p || p.t === 'text') throw new Error('No attachment');
    const d = await chatApi.describeMedia(item.mediaId);
    const parts: Uint8Array[] = [];
    let total = 0;
    for (let i = 0; i < d.chunkCount; i += 1) {
      let sealed: Uint8Array;
      if (d.storage === 's3' && d.downloadUrls) {
        const res = await fetch(d.downloadUrls[i]);
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        sealed = new Uint8Array(await res.arrayBuffer());
      } else {
        sealed = fromBase64((await chatApi.getChunk(item.mediaId, i)).data);
      }
      const plain = openMediaChunk(sealed, i, p.mediaKey, p.noncePrefix);
      if (!plain) throw new Error('This attachment could not be decrypted.');
      parts.push(plain);
      total += plain.length;
    }
    const out = new Uint8Array(total);
    let o = 0;
    for (const part of parts) {
      out.set(part, o);
      o += part.length;
    }
    return out;
  }

  // ------------------------------------------------------------ actions

  async deleteForEveryone(item: ChatItem): Promise<void> {
    if (!item.mine || item.id.startsWith('local:')) return;
    await chatApi.deleteMessage(item.id);
    const st = this.state(item.conversationId);
    st.items.set(item.clientMessageId, { ...item, deleted: true, payload: null });
    this.emit();
  }

  /** Removes a failed, never-sent message from this device. */
  discard(item: ChatItem): void {
    if (item.status !== 'failed') return;
    this.state(item.conversationId).items.delete(item.clientMessageId);
    this.emit();
  }

  async report(item: ChatItem, reason: 'SPAM' | 'ABUSE' | 'FRAUD' | 'OTHER', includeText: boolean): Promise<void> {
    const evidence =
      includeText && item.payload
        ? item.payload.t === 'text'
          ? item.payload.body
          : item.payload.caption
        : undefined;
    await chatApi.report(item.id, reason, evidence?.slice(0, 2000));
  }

  async mute(conversationId: string, until: Date | null): Promise<void> {
    await chatApi.mute(conversationId, until ? until.toISOString() : null);
    const conv = this.conversations.find((c) => c.id === conversationId);
    if (conv) conv.mutedUntil = until ? until.toISOString() : null;
    this.emit();
  }

  async clearChat(conversationId: string): Promise<void> {
    await chatApi.clear(conversationId);
    const st = this.state(conversationId);
    st.items.clear();
    st.byServerId.clear();
    st.oldestSeq = null;
    st.hasOlder = false;
    this.emit();
  }

  /** This device's public key, for the safety-number screen. */
  async myPublicKey(): Promise<string> {
    return (await this.ready()).publicKey;
  }

  async recipientDevices(conversationId: string): Promise<RecipientDeviceView[]> {
    return this.recipients(conversationId, true);
  }
}

let current: ChatEngine | null = null;

/** The engine for the signed-in user (a new one after switching accounts). */
export function getChatEngine(userId: string): ChatEngine {
  if (!current || current.userId !== userId) {
    current?.stop();
    current = new ChatEngine(userId);
  }
  return current;
}

export function stopChatEngine(): void {
  current?.stop();
  current = null;
}

export { toBase64, fromBase64 };
