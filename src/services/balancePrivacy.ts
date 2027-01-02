import { useCallback, useSyncExternalStore } from 'react';

/**
 * The eye on the wallet card: hides amounts and keeps the cards inside the wallet.
 * Saved on this device until the user changes it; hidden until they first show it.
 */
const KEY = 'balances_hidden';

let store: { getBoolean(key: string): boolean | undefined; set(key: string, value: boolean): void } | null = null;
let hidden: boolean | null = null;
const listeners = new Set<() => void>();

function read(): boolean {
  if (hidden !== null) return hidden;
  try {
    const { createMMKV } = require('react-native-mmkv');
    store = createMMKV({ id: 'artha.balance_privacy' });
    hidden = store?.getBoolean(KEY) ?? true;
  } catch {
    hidden = false;
  }
  return hidden;
}

function write(next: boolean): void {
  hidden = next;
  try {
    store?.set(KEY, next);
  } catch {
    // The switch still works until the app is closed.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const MASKED_AMOUNT = '••••••';

export function useBalancesHidden(): [boolean, () => void] {
  const value = useSyncExternalStore(subscribe, read, read);
  const toggle = useCallback(() => write(!read()), []);
  return [value, toggle];
}
