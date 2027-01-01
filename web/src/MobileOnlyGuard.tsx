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
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const qr = useMemo(() => qrDataUrl(url), [url]);

  const handleCopy = () => {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(url).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  return (
    <main
      role="alert"
      style={{
        position: 'fixed',
        inset: 0,
        background: '#0A0A0E',
        color: '#FFFFFF',
        fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '28px 36px',
        overflow: 'auto',
      }}
    >
      {/* Top editorial bar */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <span>ARTHA</span>
          <span style={{ color: 'rgba(255,255,255,0.55)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 999,
                background: '#F58A07',
                display: 'inline-block',
              }}
            />
            MOBILE APP ONLY
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <button
            type="button"
            onClick={() => setShowQr((v) => !v)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'rgba(255,255,255,0.72)',
              cursor: 'pointer',
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              padding: '6px 4px',
            }}
          >
            {showQr ? 'HIDE QR' : 'SCAN QR'}
          </button>
          <button
            type="button"
            onClick={handleCopy}
            style={{
              background: '#F58A07',
              color: '#0A0A0E',
              border: 'none',
              borderRadius: 4,
              padding: '8px 16px',
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              cursor: 'pointer',
            }}
          >
            {copied ? 'COPIED' : 'COPY LINK'}
          </button>
        </div>
      </header>

      {/* Center bold typographic hero */}
      <section
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: '24px 0',
          gap: 20,
        }}
      >
        {/* Oversized 4[eye]4 motif in Artha palette */}
        <div
          aria-hidden="true"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            fontSize: 'clamp(96px, 16vw, 188px)',
            fontWeight: 800,
            lineHeight: 0.9,
            letterSpacing: '-0.04em',
            userSelect: 'none',
          }}
        >
          <span>4</span>
          <svg
            viewBox="0 0 120 156"
            style={{ width: '0.72em', height: '0.94em', display: 'block' }}
          >
            <ellipse
              cx="60"
              cy="78"
              rx="48"
              ry="66"
              fill="none"
              stroke="#F58A07"
              strokeWidth="16"
            />
            <path
              d="M28 78 Q60 44 92 78 Q60 112 28 78 Z"
              fill="#F58A07"
            />
            <circle cx="60" cy="78" r="11" fill="#0A0A0E" />
          </svg>
          <span>4</span>
        </div>

        <h1
          style={{
            margin: 0,
            fontSize: 'clamp(28px, 4vw, 48px)',
            fontWeight: 800,
            lineHeight: 1.05,
            letterSpacing: '-0.02em',
            textTransform: 'uppercase',
          }}
        >
          <span style={{ display: 'block', color: '#FFFFFF' }}>SORRY, OPEN ON</span>
          <span style={{ display: 'block', color: '#F58A07' }}>A MOBILE DEVICE</span>
        </h1>

        <p
          style={{
            margin: 0,
            maxWidth: 440,
            fontSize: 15,
            lineHeight: 1.5,
            color: 'rgba(255,255,255,0.58)',
          }}
        >
          Artha is built exclusively for iPhone, iPad, and Android browsers.
        </p>

        {showQr ? (
          <div
            style={{
              marginTop: 8,
              padding: 14,
              borderRadius: 16,
              background: '#FFFFFF',
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <img
              src={qr}
              alt="QR code to open Artha on your phone"
              style={{ width: 164, height: 164, display: 'block' }}
            />
            <span style={{ fontSize: 11, fontWeight: 700, color: '#0A0A0E', letterSpacing: '0.04em' }}>
              SCAN WITH YOUR PHONE CAMERA
            </span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowQr(true)}
            style={{
              marginTop: 6,
              background: '#F58A07',
              color: '#0A0A0E',
              border: 'none',
              borderRadius: 4,
              padding: '12px 24px',
              fontSize: 12.5,
              fontWeight: 800,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              cursor: 'pointer',
            }}
          >
            OPEN ON PHONE
          </button>
        )}
      </section>

      {/* Bottom minimal footer */}
      <footer
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11.5,
          fontWeight: 600,
          letterSpacing: '0.08em',
          textTransform: 'uppercase',
          color: 'rgba(255,255,255,0.42)',
        }}
      >
        <span>KNOW. SPEND. GROW.</span>
        <span>
          <span style={{ color: 'rgba(255,255,255,0.72)' }}>ARTHA</span> © {new Date().getFullYear()}
        </span>
        <span>
          BEST ON <span style={{ color: '#F58A07' }}>iOS &amp; ANDROID</span>
        </span>
      </footer>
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
