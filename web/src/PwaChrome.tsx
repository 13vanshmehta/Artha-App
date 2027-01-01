import React, { useCallback, useEffect, useRef, useState } from 'react';

/**
 * PWA extras around the app: the "Install Artha" popup and the update toast.
 *
 * The popup opens by itself a moment after load, unless Artha is already
 * running as an installed app or the user chose "Not now" recently:
 *  - Android (Chrome, Edge, Samsung Internet): one tap on "Install app" opens
 *    the browser's own install dialog and puts Artha on the home screen.
 *  - Android browsers that give no install dialog: short steps via the menu.
 *  - iPhone / iPad: Apple gives websites no install button, so it shows the
 *    Share -> Add to Home Screen steps.
 * Add `?install=1` to the address to show it again while testing.
 */

type SheetKind = 'prompt' | 'ios' | 'android-manual';
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice?: Promise<{ outcome: string }> };

const SNOOZE_KEY = 'artha-install-snoozed-until';
const SNOOZE_MS = 2 * 24 * 60 * 60 * 1000;
const SHOW_AFTER_MS = 2500;

function isIosDevice(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isAndroidDevice(): boolean {
  return /Android/i.test(navigator.userAgent);
}

function isIosSafari(): boolean {
  return isIosDevice() && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//i.test(navigator.userAgent);
}

function isStandaloneMode(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || Boolean((navigator as any).standalone);
}

function forcedByUrl(): boolean {
  return new URLSearchParams(window.location.search).get('install') === '1';
}

function isSnoozed(): boolean {
  const until = Number(localStorage.getItem(SNOOZE_KEY) || 0);
  return until > Date.now();
}

const svg = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };

const ShareIcon = () => (
  <svg {...svg}><path d="M12 3v12" /><path d="m7.5 7.5 4.5-4.5 4.5 4.5" /><path d="M7 11H5.5A1.5 1.5 0 0 0 4 12.5v7A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H17" /></svg>
);
const AddSquareIcon = () => (
  <svg {...svg}><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M12 8v8M8 12h8" /></svg>
);
/** Safari's page menu button beside the address bar (iOS 26 and later). */
const PageMenuIcon = () => (
  <svg {...svg}><path d="M4 7h16M4 12h16M4 17h10" /></svg>
);
const MenuIcon = () => (
  <svg {...svg} fill="currentColor" stroke="none"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
);
const CheckIcon = () => (
  <svg {...svg} width={14} height={14} strokeWidth={3}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);

function Steps({ kind }: { kind: 'ios' | 'android-manual' }) {
  if (kind === 'ios') {
    const safari = isIosSafari();
    return (
      <ol className="artha-install-steps">
        <li>
          <span className="artha-install-num">1</span>
          <span>
            Tap <span className="artha-install-chip"><ShareIcon /> Share</span>
            {safari ? (
              <small>On newer iPhones, tap <span className="artha-install-chip"><PageMenuIcon /></span> beside the address bar first.</small>
            ) : (
              <small>It is in your browser&rsquo;s address bar or menu.</small>
            )}
          </span>
        </li>
        <li>
          <span className="artha-install-num">2</span>
          <span>
            Tap <span className="artha-install-chip"><AddSquareIcon /> Add to Home Screen</span>
            <small>Not there? Tap <strong>View More</strong> or scroll down the list.</small>
          </span>
        </li>
        <li>
          <span className="artha-install-num">3</span>
          <span>Keep <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.</span>
        </li>
      </ol>
    );
  }
  return (
    <ol className="artha-install-steps">
      <li>
        <span className="artha-install-num">1</span>
        <span>
          Open the browser menu <span className="artha-install-chip"><MenuIcon /></span>
          <small>Top-right corner, or the bottom bar in Samsung Internet.</small>
        </span>
      </li>
      <li>
        <span className="artha-install-num">2</span>
        <span>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span>
      </li>
      <li>
        <span className="artha-install-num">3</span>
        <span>Tap <strong>Install</strong>. Artha appears on your home screen.</span>
      </li>
    </ol>
  );
}

function InstallSheet({ kind, onInstall, onClose }: { kind: SheetKind; onInstall: () => void; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const close = () => {
    setLeaving(true);
    window.setTimeout(onClose, 180);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className={`artha-install-backdrop${leaving ? ' is-leaving' : ''}`} onClick={close}>
      <section
        className="artha-install-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="artha-install-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="artha-install-grabber" />
        <button className="artha-install-close" aria-label="Close" onClick={close}>×</button>
        <div className="artha-install-head">
          <img className="artha-install-icon" src="/icons/icon-192.png" alt="" />
          <div>
            <h2 id="artha-install-title">Install Artha</h2>
            <p>Know. Spend. Grow.</p>
          </div>
        </div>
        <p className="artha-install-lead">
          Put Artha on your home screen. It opens full screen like any other app and is always one tap away.
        </p>
        {kind === 'prompt' ? (
          <>
            <ul className="artha-install-perks">
              <li><CheckIcon /> Full screen, no browser bars</li>
              <li><CheckIcon /> Opens faster, even on a weak connection</li>
              <li><CheckIcon /> Free, and takes almost no space</li>
            </ul>
            <button className="artha-install-primary" onClick={onInstall}>Install app</button>
            <button className="artha-install-secondary" onClick={close}>Not now</button>
          </>
        ) : (
          <>
            <Steps kind={kind} />
            <button className="artha-install-primary" onClick={close}>Got it</button>
          </>
        )}
      </section>
    </div>
  );
}

export function PwaChrome({ children }: { children: React.ReactNode }) {
  const installEvent = useRef<InstallPromptEvent | null>(null);
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener('artha-sw-update', onUpdate);
    return () => window.removeEventListener('artha-sw-update', onUpdate);
  }, []);

  useEffect(() => {
    if (isStandaloneMode()) return undefined;
    const forced = forcedByUrl();
    if (!forced && isSnoozed()) return undefined;

    let timerDone = false;
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      installEvent.current = event as InstallPromptEvent;
      // Arrived after the manual steps were already showing: offer the real button.
      if (timerDone) setSheet((current) => (current === 'android-manual' ? 'prompt' : current ?? 'prompt'));
    };
    const onInstalled = () => {
      installEvent.current = null;
      setSheet(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    const timer = window.setTimeout(() => {
      timerDone = true;
      if (installEvent.current) setSheet('prompt');
      else if (isIosDevice()) setSheet('ios');
      else if (isAndroidDevice()) setSheet('android-manual');
    }, SHOW_AFTER_MS);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const closeSheet = useCallback(() => {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
    setSheet(null);
  }, []);

  const install = useCallback(async () => {
    const event = installEvent.current;
    if (!event) {
      setSheet(isIosDevice() ? 'ios' : 'android-manual');
      return;
    }
    installEvent.current = null;
    setSheet(null);
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if (choice?.outcome !== 'accepted') localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS));
    } catch {
      // The browser refused to show its dialog; nothing else to do.
    }
  }, []);

  return (
    <>
      {children}
      {sheet ? <InstallSheet kind={sheet} onInstall={install} onClose={closeSheet} /> : null}
      {updateReady ? (
        <div className="artha-update-toast" role="status">
          <span>Update available</span>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      ) : null}
    </>
  );
}
