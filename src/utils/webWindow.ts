import { Platform } from 'react-native';

export type WebWindow = {
  closed: boolean;
  close: () => void;
  opener: unknown;
  location: { href: string };
};

/**
 * PWA only. Browsers (iOS Safari above all) allow a new tab only during the
 * tap itself, not after an `await`. Call this first thing in the press
 * handler, then point the tab at the real URL once it is known with
 * `openInWebWindow`. Returns null in the native apps.
 */
export function openBlankWebWindow(): WebWindow | null {
  if (Platform.OS !== 'web') return null;
  const g = globalThis as { open?: (url: string, target: string) => WebWindow | null };
  const win = typeof g.open === 'function' ? g.open('', '_blank') : null;
  // The opened page must not be able to navigate this app's tab.
  if (win) win.opener = null;
  return win;
}

/** Send a tab from `openBlankWebWindow` to `url`; false if there is no usable tab. */
export function openInWebWindow(win: WebWindow | null, url: string): boolean {
  if (!win || win.closed) return false;
  win.location.href = url;
  return true;
}
