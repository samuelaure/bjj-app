import QRCode from 'qrcode';
import { useEffect, useRef } from 'react';

/** A QR drawn on a canvas; large margin so it scans from a printed card too. */
export function QrCode({ value, size = 220 }: { value: string; size?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) void QRCode.toCanvas(canvas.current, value, { width: size, margin: 3 });
  }, [value, size]);
  return <canvas ref={canvas} className="rounded-lg bg-white" />;
}
