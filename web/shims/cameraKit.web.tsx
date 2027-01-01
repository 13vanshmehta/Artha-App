import React, { useEffect, useRef } from 'react';

type CameraProps = {
  style?: any;
  onReadCode?: (event: { nativeEvent: { codeStringValue: string } }) => void;
  torchMode?: string;
};

export const CameraType = { Back: 'back', Front: 'front' };

function CameraImpl({ style, onReadCode }: CameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanLock = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) return;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play(); }
        const Detector = (window as any).BarcodeDetector;
        if (!Detector) return;
        const detector = new Detector({ formats: ['qr_code'] });
        const scan = async () => {
          if (cancelled || scanLock.current || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const value = codes?.[0]?.rawValue;
            if (value) { scanLock.current = true; onReadCode?.({ nativeEvent: { codeStringValue: value } }); }
          } catch { /* camera frames can fail while permission is changing */ }
          if (!cancelled) window.setTimeout(scan, 350);
        };
        scan();
      } catch { /* parent displays the paste-code fallback around this view */ }
    };
    start();
    return () => { cancelled = true; streamRef.current?.getTracks().forEach((track) => track.stop()); };
  }, [onReadCode]);

  return <video ref={videoRef} muted playsInline style={{ objectFit: 'cover', background: '#031D44', ...style }} aria-label="QR camera scanner" />;
}

const supportsWebQrCamera = typeof navigator !== 'undefined' &&
  Boolean(navigator.mediaDevices?.getUserMedia) &&
  typeof (window as any).BarcodeDetector !== 'undefined';

export const Camera = supportsWebQrCamera ? CameraImpl : undefined;
export default Camera;
