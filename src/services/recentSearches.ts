/** What this user last searched for, kept on this device only. */
const LIMIT = 6;

interface Store {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
}

let store: Store | null = null;
const memory = new Map<string, string[]>();

function getStore(): Store | null {
  if (store) return store;
  try {
    const { createMMKV } = require('react-native-mmkv');
    store = createMMKV({ id: 'artha.recent_searches' });
  } catch {
    store = null;
  }
  return store;
}

export function getRecentSearches(userId: string): string[] {
  const known = memory.get(userId);
  if (known) return known;
  let list: string[] = [];
  try {
    const parsed = JSON.parse(getStore()?.getString(userId) ?? '[]');
    if (Array.isArray(parsed)) list = parsed.filter((item) => typeof item === 'string').slice(0, LIMIT);
  } catch {
    // Unreadable: start again.
  }
  memory.set(userId, list);
  return list;
}

function save(userId: string, list: string[]): string[] {
  memory.set(userId, list);
  try {
    getStore()?.set(userId, JSON.stringify(list));
  } catch {
    // Still remembered until the app is closed.
  }
  return list;
}

export function addRecentSearch(userId: string, query: string): string[] {
  const text = query.trim();
  const list = getRecentSearches(userId);
  if (text.length < 2) return list;
  return save(userId, [text, ...list.filter((item) => item.toLowerCase() !== text.toLowerCase())].slice(0, LIMIT));
}

export const clearRecentSearches = (userId: string): string[] => save(userId, []);
