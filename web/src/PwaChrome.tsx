import React, { useEffect, useState } from 'react';

function isIosDevice(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandaloneMode(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || Boolean((navigator as any).standalone);
}

export function PwaChrome({ children }: { children: React.ReactNode }) {
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showIosHelp, setShowIosHelp] = useState(false);
  const [showInstallButton, setShowInstallButton] = useState(() =>
    isIosDevice() && !isStandaloneMode() && !sessionStorage.getItem('artha-ios-install-dismissed'),
  );
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event);
      setShowInstallButton(true);
    };
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener('beforeinstallprompt', onBeforeInstall as EventListener);
    window.addEventListener('artha-sw-update', onUpdate);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall as EventListener);
      window.removeEventListener('artha-sw-update', onUpdate);
    };
  }, []);

  const isIos = isIosDevice();
  const isStandalone = isStandaloneMode();

  const install = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      setInstallPrompt(null);
      setShowInstallButton(false);
      return;
    }
    if (isIos && !isStandalone && !sessionStorage.getItem('artha-ios-install-dismissed')) {
      setShowIosHelp(true);
    }
  };

  const dismissIos = () => {
    sessionStorage.setItem('artha-ios-install-dismissed', '1');
    setShowIosHelp(false);
    setShowInstallButton(false);
  };

  return (
    <>
      {children}
      {showInstallButton && !isStandalone ? (
        <button className="artha-install-button" onClick={install}>Add Artha</button>
      ) : null}
      {showIosHelp ? (
        <div className="artha-install-sheet-backdrop" role="dialog" aria-modal="true">
          <section className="artha-install-sheet">
            <h2>Add Artha to your Home Screen</h2>
            <p>Tap the Share button in Safari, then choose <strong>Add to Home Screen</strong>. Artha will open like an app.</p>
            <button onClick={dismissIos}>Got it</button>
          </section>
        </div>
      ) : null}
      {updateReady ? (
        <div className="artha-update-toast" role="status">
          <span>Update available</span>
          <button onClick={() => window.location.reload()}>Reload</button>
        </div>
      ) : null}
    </>
  );
}
