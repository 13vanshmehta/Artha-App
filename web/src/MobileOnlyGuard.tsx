import React, { useEffect, useMemo, useState } from 'react';
import { generateQrMatrix } from '../../src/utils/qrCode';

function isMobileLike(): boolean {
  if (typeof navigator === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const forceMobile = import.meta.env.DEV && params.get('forceMobile') === '1';
  if (forceMobile) return true;
  const ua = navigator.userAgent || '';
  const iPadDesktopMode = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  const android = /Android/i.test(ua);
  const phone = /iPhone|iPod|Mobile/i.test(ua);
  const desktopOs = /Windows NT|CrOS|X11|Linux x86_64/i.test(ua) && !android;
  const touchTablet = !desktopOs && navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) <= 1366;
  return iPadDesktopMode || android || phone || touchTablet;
}

function qrDataUrl(text: string): string {
  const qr = generateQrMatrix(text);
  const scale = 5;
  const quiet = 4;
  const size = (qr.size + quiet * 2) * scale;
  const rects = qr.modules.flatMap((row, y) => row.map((filled, x) => {
    if (!filled) return '';
    return `<rect x="${(x + quiet) * scale}" y="${(y + quiet) * scale}" width="${scale}" height="${scale}"/>`;
  })).join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="100%" height="100%" fill="white"/>${rects}</svg>`)}`;
}

function DesktopBlocker() {
  const [url] = useState(() => window.location.href);
  const qr = useMemo(() => qrDataUrl(url), [url]);
  return (
    <main className="artha-desktop-block" role="alert">
      <section className="artha-desktop-card">
        <div className="artha-desktop-mark" />
        <h1>Artha is made for your phone</h1>
        <p>Open this link on an iPhone, iPad, or Android phone to use the Artha app.</p>
        <img className="artha-desktop-qr" src={qr} alt="QR code for this Artha page" />
        <small>Scan the QR code with your phone, then add Artha to your Home Screen.</small>
      </section>
    </main>
  );
}

export function MobileOnlyGuard({ children }: { children: React.ReactNode }) {
  const [allowed, setAllowed] = useState(isMobileLike);

  useEffect(() => {
    const check = () => setAllowed(isMobileLike());
    window.addEventListener('resize', check);
    window.addEventListener('orientationchange', check);
    return () => {
      window.removeEventListener('resize', check);
      window.removeEventListener('orientationchange', check);
    };
  }, []);

  return allowed ? <div className="artha-app-shell">{children}</div> : <DesktopBlocker />;
}
