import {APP_CONFIG} from '../config/env';
import { Linking } from 'react-native';

/**
 * artha:// links: opened by system notifications, home-screen shortcuts and
 * in-app notification taps, so all three land on the same place.
 *
 *   artha://transaction/<id>?date=YYYY-MM-DD&notification=<id>
 *   artha://expense/new
 */

export type ArthaLink =
  | {
      kind: 'transaction';
      transactionId: string;
      /** Local day of the activity, YYYY-MM-DD. */
      date: string | null;
      notificationId: string | null;
    }
  | { kind: 'newExpense' }
  | { kind: 'groups' }
  | { kind: 'friendRequests' }
  | { kind: 'invitations' }
  | { kind: 'group'; groupId: string }
  | { kind: 'userProfile'; username: string }
  | {kind:'secureLink';token:string}
  | { kind: 'groupInvite'; token: string }
  | { kind: 'sharedExpense'; expenseId: string };

const SCHEME = 'artha://';

/** Local YYYY-MM-DD of an ISO timestamp, or null if it isn't one. */
function localDateKey(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function buildTransactionLink(params: {
  transactionId: string;
  occurredAt?: string;
  notificationId?: string;
}): string {
  const query: string[] = [];
  const date = localDateKey(params.occurredAt);
  if (date) query.push(`date=${date}`);
  if (params.notificationId) query.push(`notification=${encodeURIComponent(params.notificationId)}`);
  return `${SCHEME}transaction/${encodeURIComponent(params.transactionId)}${
    query.length ? `?${query.join('&')}` : ''
  }`;
}

/** Reads an artha:// link. Anything else (or malformed) gives null. */
export function parseArthaLink(url: string | null | undefined): ArthaLink | null {
  const origin=APP_CONFIG.APP_URL.replace(/\/+$/,'');
  const localDeviceTest = __DEV__ && origin === 'http://localhost:3000';
  if (url?.startsWith(origin + '/') && (origin.startsWith('https://') || localDeviceTest)) {
    const path=url.slice(origin.length+1);
    url=SCHEME+(path.startsWith('group/invite/')?path.slice(6):path.replace(/^invite\//,'friend/'));
  }
  if (!url || !url.startsWith(SCHEME)) return null;
  const rest = url.slice(SCHEME.length);
  const [path, queryString = ''] = rest.split('?');
  const segments = path.split('/').filter(Boolean);
  const query = new Map<string, string>();
  for (const pair of queryString.split('&')) {
    if (!pair) continue;
    const [k, v = ''] = pair.split('=');
    try {
      query.set(decodeURIComponent(k), decodeURIComponent(v));
    } catch {
      // ignore a malformed pair
    }
  }

  if(['friend','pay'].includes(segments[0])&&/^[\w-]{32}$/.test(segments[1]??''))return {kind:'secureLink',token:segments[0]+'/'+segments[1]};
  if (segments[0] === 'transaction' && segments[1]) {
    let transactionId: string;
    try {
      transactionId = decodeURIComponent(segments[1]);
    } catch {
      return null;
    }
    const date = query.get('date');
    return {
      kind: 'transaction',
      transactionId,
      date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
      notificationId: query.get('notification') || null,
    };
  }
  if (segments[0] === 'expense' && segments[1] === 'new') {
    return { kind: 'newExpense' };
  }
  if (segments[0] === 'groups' && !segments[1]) {
    return { kind: 'groups' };
  }
  if (segments[0] === 'groups' && segments[1] === 'confirmations') {
    return { kind: 'groups' };
  }
  if (segments[0] === 'groups' && segments[1] === 'friend-requests') {
    return { kind: 'friendRequests' };
  }
  if (segments[0] === 'groups' && segments[1] === 'invitations') {
    return { kind: 'invitations' };
  }
  if (segments[0] === 'groups' && segments[1]) {
    return { kind: 'group', groupId: decodeURIComponent(segments[1]) };
  }
  if (segments[0] === 'u' && segments[1]) {
    return { kind: 'userProfile', username: decodeURIComponent(segments[1]) };
  }
  if (segments[0] === 'invite' && segments[1]) {
    return { kind: 'groupInvite', token: decodeURIComponent(segments[1]) };
  }
  if (segments[0] === 'shared-expense' && segments[1]) {
    return { kind: 'sharedExpense', expenseId: decodeURIComponent(segments[1]) };
  }
  return null;
}

/** Local midnight of a YYYY-MM-DD key. */
export function dateFromKey(key: string): Date | null {
  const [y, m, d] = key.split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Opens an Artha profile link (`artha://u/...`).
 * If the Artha app is not installed on the target device, reports
 * "Suitable app not found" (Play Store redirect will be added once deployed).
 */
export async function openArthaProfileLink(
  url: string,
  onMissingApp?: (message: string) => void,
): Promise<boolean> {
  try {
    const supported = await Linking.canOpenURL(url);
    if (!supported) {
      onMissingApp?.('Suitable app not found');
      return false;
    }
    await Linking.openURL(url);
    return true;
  } catch {
    onMissingApp?.('Suitable app not found');
    return false;
  }
}
