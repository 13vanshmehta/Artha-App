import { Platform, NativeModules, PermissionsAndroid } from 'react-native';
import { buildTransactionLink } from '../navigation/deepLinks';
import type { MMKV } from 'react-native-mmkv';
import { AppIconName } from '../components/icons/AppIcon';
import { apiClient } from './apiClient';

interface BackendNotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown> | null;
  actorId?: string | null;
  groupId?: string | null;
  expenseId?: string | null;
  settlementId?: string | null;
  deepLink?: string | null;
  isRead: boolean;
  createdAt: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function visualForNotificationType(type: string): {
  iconName: AppIconName;
  iconColor: string;
  iconBg: string;
} {
  switch (type) {
    case 'CONNECTION_REQUEST':
      return { iconName: 'UserPlus', iconColor: '#F59E0B', iconBg: 'rgba(245, 158, 11, 0.14)' };
    case 'CONNECTION_ACCEPTED':
      return { iconName: 'UserCheck', iconColor: '#10B981', iconBg: 'rgba(16, 185, 129, 0.14)' };
    case 'GROUP_INVITATION':
      return { iconName: 'Mail', iconColor: '#6366F1', iconBg: 'rgba(99, 102, 241, 0.14)' };
    case 'GROUP_MEMBER_ADDED':
      return { iconName: 'Users', iconColor: '#3B82F6', iconBg: 'rgba(59, 130, 246, 0.14)' };
    case 'EXPENSE_DELETED':
      return { iconName: 'Trash2', iconColor: '#EF4444', iconBg: 'rgba(239, 68, 68, 0.14)' };
    case 'EXPENSE_CREATED':
    case 'EXPENSE_UPDATED':
    case 'RECURRING_EXPENSE_CREATED':
      return { iconName: 'Receipt', iconColor: '#F97316', iconBg: 'rgba(249, 115, 22, 0.14)' };
    case 'SETTLEMENT_CREATED':
    case 'SETTLEMENT_REVERSED':
      return { iconName: 'CheckCircle2', iconColor: '#10B981', iconBg: 'rgba(16, 185, 129, 0.14)' };
    case 'EXPENSE_COMMENT':
      return { iconName: 'MessageSquare', iconColor: '#8B5CF6', iconBg: 'rgba(139, 92, 246, 0.14)' };
    case 'PAYMENT_REMINDER':
    default:
      return { iconName: 'Bell', iconColor: '#F59E0B', iconBg: 'rgba(245, 158, 11, 0.14)' };
  }
}

function formatLegacyPaiseText(text: string): string {
  // Normalize legacy backend messages like "50000 INR" -> "₹500"
  return text.replace(/\b(\d+)\s+INR\b/g, (_m, rawMinor: string) => {
    const val = Number(rawMinor);
    if (!Number.isFinite(val)) return _m;
    const rupees = val / 100;
    return `₹${rupees.toLocaleString('en-IN', {
      minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    })}`;
  });
}

function mapBackendNotification(row: BackendNotificationRow): NotificationItem {
  const createdMs = new Date(row.createdAt).getTime() || Date.now();
  const visual = visualForNotificationType(row.type);
  return {
    id: row.id,
    title: formatLegacyPaiseText(row.title),
    message: formatLegacyPaiseText(row.body),
    timestamp: formatNotificationTime(createdMs),
    createdAt: createdMs,
    dateGroup: computeDateGroup(createdMs),
    read: Boolean(row.isRead),
    iconName: visual.iconName,
    iconColor: visual.iconColor,
    iconBg: visual.iconBg,
    payload: {
      ...(row.data ?? {}),
      notificationType: row.type,
      groupId: row.groupId ?? undefined,
      expenseId: row.expenseId ?? undefined,
      settlementId: row.settlementId ?? undefined,
      actorId: row.actorId ?? undefined,
      deepLink: row.deepLink ?? undefined,
    },
  };
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string; // e.g. "9:25 am"
  createdAt: number; // epoch ms
  dateGroup: string; // e.g. "Today, Nov 15", "Yesterday, Nov 14", "Earlier this week", "Older"
  read: boolean;
  iconName: AppIconName;
  iconColor: string;
  iconBg: string;
  payload?: Record<string, unknown>;
}

export interface CreateNotificationParams {
  title: string;
  message: string;
  iconName?: AppIconName;
  iconColor?: string;
  iconBg?: string;
  payload?: Record<string, unknown>;
}

const STORAGE_KEY = 'artha.notifications.store';
const MAX_NOTIFICATIONS = 50;

let mmkvStore: MMKV | null | undefined;
let inMemoryStore: NotificationItem[] = [];
let hasLoadedFromStorage = false;
const listeners = new Set<(notifications: NotificationItem[]) => void>();

function getMMKV(): MMKV | null {
  if (mmkvStore !== undefined) {
    return mmkvStore;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createMMKV } = require('react-native-mmkv') as typeof import('react-native-mmkv');
    mmkvStore = createMMKV({ id: 'artha.notifications' });
    return mmkvStore;
  } catch {
    mmkvStore = null;
    return null;
  }
}

export function computeDateGroup(timestampMs: number): string {
  const now = new Date();
  const date = new Date(timestampMs);

  const isToday =
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate();

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday =
    yesterday.getFullYear() === date.getFullYear() &&
    yesterday.getMonth() === date.getMonth() &&
    yesterday.getDate() === date.getDate();

  const monthNames = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const month = monthNames[date.getMonth()];
  const day = date.getDate();

  if (isToday) {
    return `Today, ${month} ${day}`;
  }
  if (isYesterday) {
    return `Yesterday, ${month} ${day}`;
  }

  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays <= 7) {
    return 'Earlier this week';
  }
  return 'Older';
}

export function formatNotificationTime(timestampMs: number): string {
  const d = new Date(timestampMs);
  let hours = d.getHours();
  const minutes = d.getMinutes();
  const ampm = hours >= 12 ? 'pm' : 'am';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const minutesStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
  return `${hours}:${minutesStr} ${ampm}`;
}

function loadFromStorage(): NotificationItem[] {
  if (hasLoadedFromStorage) {
    return inMemoryStore;
  }
  try {
    const mmkv = getMMKV();
    if (mmkv) {
      const raw = mmkv.getString(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          inMemoryStore = parsed;
          hasLoadedFromStorage = true;
          return inMemoryStore;
        }
      }
    }
  } catch {
    // Non-fatal: fallback to memory store
  }
  hasLoadedFromStorage = true;
  return inMemoryStore;
}

function persistToStorage(items: NotificationItem[]): void {
  inMemoryStore = items;
  try {
    const mmkv = getMMKV();
    if (mmkv) {
      mmkv.set(STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Silent fallback
  }
}

function notifySubscribers(): void {
  const current = [...inMemoryStore];
  listeners.forEach((listener) => {
    try {
      listener(current);
    } catch {
      // Ignore listener error
    }
  });
}

/**
 * Triggers native system tray notification (Android NotificationManager).
 */
async function triggerSystemTrayNotification(
  title: string,
  message: string,
  id: number,
  deepLink?: string,
): Promise<void> {
  if (Platform.OS !== 'android') return;

  try {
    // Request permission if Android 13+ (API 33+)
    if (Platform.Version >= 33) {
      try {
        const granted = await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
        if (!granted) {
          const res = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
          );
          if (res !== PermissionsAndroid.RESULTS.GRANTED) {
            return;
          }
        }
      } catch {
        // Continue attempting native module
      }
    }

    const nativeManager = NativeModules.ArthaNotificationManager;
    if (deepLink && nativeManager && typeof nativeManager.showNotificationWithLink === 'function') {
      // Tapping it opens the app on that activity.
      await nativeManager.showNotificationWithLink(title, message, id, deepLink);
    } else if (nativeManager && typeof nativeManager.showNotification === 'function') {
      await nativeManager.showNotification(title, message, id);
    }
  } catch {
    // Graceful fallback for environments without native modules
  }
}

/** The artha:// link a notification opens so tapping it lands on the right screen. */
export function notificationDeepLink(item: Pick<NotificationItem, 'id' | 'payload'>): string | undefined {
  const payload = item.payload;
  if (!payload) return undefined;
  const transactionId = payload.transactionId;
  if (typeof transactionId === 'string' && transactionId) {
    const occurredAt = payload.occurredAt;
    return buildTransactionLink({
      transactionId,
      occurredAt: typeof occurredAt === 'string' ? occurredAt : undefined,
      notificationId: item.id,
    });
  }
  const notifType = typeof payload.notificationType === 'string' ? payload.notificationType : '';
  const expenseId = typeof payload.expenseId === 'string' ? payload.expenseId : '';
  const groupId = typeof payload.groupId === 'string' ? payload.groupId : '';
  const deepLink = typeof payload.deepLink === 'string' ? payload.deepLink : '';

  if (notifType === 'CONNECTION_REQUEST' || notifType === 'CONNECTION_ACCEPTED') {
    return 'artha://groups/friend-requests';
  }
  if (notifType === 'GROUP_INVITATION') {
    return 'artha://groups/invitations';
  }
  if (
    expenseId &&
    (notifType === 'EXPENSE_CREATED' ||
      notifType === 'EXPENSE_UPDATED' ||
      notifType === 'EXPENSE_COMMENT' ||
      notifType === 'RECURRING_EXPENSE_CREATED')
  ) {
    return `artha://shared-expense/${encodeURIComponent(expenseId)}`;
  }
  if (groupId) {
    return `artha://groups/${encodeURIComponent(groupId)}`;
  }
  if (deepLink.startsWith('/groups/confirmations')) {
    return 'artha://groups/confirmations';
  }
  if (deepLink.startsWith('/groups/')) {
    const rest = deepLink.slice('/groups/'.length).split(/[/?#]/)[0];
    if (rest) return `artha://groups/${encodeURIComponent(rest)}`;
  }
  if (
    notifType === 'PAYMENT_REMINDER' ||
    notifType === 'SETTLEMENT_CREATED' ||
    notifType === 'SETTLEMENT_REVERSED' ||
    notifType === 'GROUP_MEMBER_ADDED' ||
    notifType === 'EXPENSE_DELETED' ||
    deepLink === '/groups' ||
    deepLink === '/balances'
  ) {
    return 'artha://groups';
  }
  return undefined;
}

let hasCompletedInitialSync = false;

export const notificationService = {
  /**
   * Get all current real notifications.
   */
  getNotifications(): NotificationItem[] {
    return loadFromStorage();
  },

  /**
   * Unread notification count.
   */
  getUnreadCount(): number {
    return loadFromStorage().filter((n) => !n.read).length;
  },

  /**
   * Adds a real-time notification to in-app notification center and triggers system tray alert.
   */
  async addNotification(params: CreateNotificationParams): Promise<NotificationItem> {
    const now = Date.now();
    const numericId = Math.floor(Math.random() * 900000) + 100000;
    const newItem: NotificationItem = {
      id: `artha-notif-${now}-${numericId}`,
      title: params.title,
      message: params.message,
      createdAt: now,
      timestamp: formatNotificationTime(now),
      dateGroup: computeDateGroup(now),
      read: false,
      iconName: params.iconName ?? 'Bell',
      iconColor: params.iconColor ?? '#084887',
      iconBg: params.iconBg ?? '#E0F2FE',
      payload: params.payload,
    };

    const current = loadFromStorage();
    const updated = [newItem, ...current].slice(0, MAX_NOTIFICATIONS);
    persistToStorage(updated);
    notifySubscribers();

    // Trigger Android system notification tray; it links to the activity when known.
    await triggerSystemTrayNotification(
      newItem.title,
      newItem.message,
      numericId,
      notificationDeepLink(newItem),
    );

    return newItem;
  },

  /**
   * Fetch in-app notifications from the backend (invitations, friend requests,
   * reminders, shared expenses, settlements) and merge with local notifications.
   */
  async syncFromBackend(): Promise<NotificationItem[]> {
    try {
      const res = await apiClient.request<{ items?: BackendNotificationRow[] }>(
        '/notifications?limit=50',
        { method: 'GET' },
      );
      const existing = loadFromStorage();
      const existingIds = new Set(existing.map((n) => n.id));
      const serverItems = (res?.items ?? []).map(mapBackendNotification);
      const serverIds = new Set(serverItems.map((n) => n.id));
      const localOnly = existing.filter(
        (n) => !serverIds.has(n.id) && !UUID_RE.test(n.id),
      );
      const merged = [...serverItems, ...localOnly]
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, MAX_NOTIFICATIONS);
      persistToStorage(merged);
      notifySubscribers();

      // Surface newly arrived unread server notifications in the OS tray
      if (hasCompletedInitialSync) {
        const newlyArrived = serverItems.filter(
          (n) => !n.read && !existingIds.has(n.id),
        );
        for (const item of newlyArrived.slice(0, 3)) {
          const numericId = Math.abs(
            item.id.split('').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7),
          );
          triggerSystemTrayNotification(
            item.title,
            item.message,
            numericId,
            notificationDeepLink(item),
          ).catch(() => {});
        }
      }
      hasCompletedInitialSync = true;

      return merged;
    } catch {
      return loadFromStorage();
    }
  },

  /**
   * Mark a specific notification as read.
   */
  markAsRead(id: string): void {
    const current = loadFromStorage();
    const updated = current.map((n) => (n.id === id ? { ...n, read: true } : n));
    persistToStorage(updated);
    notifySubscribers();
    if (UUID_RE.test(id)) {
      apiClient
        .request(`/notifications/${encodeURIComponent(id)}/read`, {
          method: 'POST',
          body: {},
        })
        .catch(() => {});
    }
  },

  /**
   * Mark all notifications as read.
   */
  markAllAsRead(): void {
    const current = loadFromStorage();
    const updated = current.map((n) => ({ ...n, read: true }));
    persistToStorage(updated);
    notifySubscribers();
    apiClient
      .request('/notifications/read-all', { method: 'POST', body: {} })
      .catch(() => {});
  },

  /**
   * Delete a single notification.
   */
  deleteNotification(id: string): void {
    const current = loadFromStorage();
    const updated = current.filter((n) => n.id !== id);
    persistToStorage(updated);
    notifySubscribers();
  },

  /**
   * Clear all notifications.
   */
  clearAll(): void {
    persistToStorage([]);
    notifySubscribers();
  },

  /**
   * Subscribe to real-time notification updates.
   */
  subscribe(listener: (notifications: NotificationItem[]) => void): () => void {
    listeners.add(listener);
    listener([...loadFromStorage()]);
    return () => {
      listeners.delete(listener);
    };
  },

  /**
   * Check whether system notifications are currently enabled without prompting.
   */
  async hasPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        return await PermissionsAndroid.check(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
      }
      const nativeManager = NativeModules.ArthaNotificationManager;
      if (nativeManager && typeof nativeManager.areNotificationsEnabled === 'function') {
        return Boolean(await nativeManager.areNotificationsEnabled());
      }
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Request system notification permission (Android 13+ & native bridge if available).
   */
  async requestPermission(): Promise<boolean> {
    try {
      if (Platform.OS === 'android' && Platform.Version >= 33) {
        const result = await PermissionsAndroid.request(
          PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
        );
        return result === PermissionsAndroid.RESULTS.GRANTED;
      }
      const nativeManager = NativeModules.ArthaNotificationManager;
      if (nativeManager && typeof nativeManager.requestNotificationPermission === 'function') {
        return Boolean(await nativeManager.requestNotificationPermission());
      }
      if (nativeManager && typeof nativeManager.areNotificationsEnabled === 'function') {
        return Boolean(await nativeManager.areNotificationsEnabled());
      }
      return true;
    } catch {
      return false;
    }
  },

  /**
   * For testing or reset purposes.
   */
  __resetForTesting(initialItems: NotificationItem[] = []): void {
    inMemoryStore = initialItems;
    hasLoadedFromStorage = true;
    try {
      const mmkv = getMMKV();
      if (mmkv) {
        if (initialItems.length > 0) {
          mmkv.set(STORAGE_KEY, JSON.stringify(initialItems));
        } else {
          mmkv.remove(STORAGE_KEY);
        }
      }
    } catch {
      // Ignored in test
    }
    notifySubscribers();
  },
};
