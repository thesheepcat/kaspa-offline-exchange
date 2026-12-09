import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

export function QrCode({ text, label }: { text: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(text, { margin: 4, width: 512, errorCorrectionLevel: 'M' }).then(
      (url) => active && setSrc(url),
      () => active && setSrc(null),
    );
    return () => {
      active = false;
    };
  }, [text]);
  return src ? <img src={src} alt={label} className="w-full max-w-64 rounded-lg bg-white" /> : null;
}
