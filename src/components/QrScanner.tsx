import jsQR from 'jsqr';
import { useEffect, useRef, useState } from 'react';
import { strings } from '@/strings';

const MAX_SIDE = 800; // larger frames make jsQR slow without reading more codes
const SCAN_INTERVAL_MS = 120;

function describe(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return strings.scanner.denied;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return strings.scanner.notFound;
  return `${strings.scanner.failed}${name ? ` (${name})` : ''}`;
}

interface Props {
  onResult: (text: string) => void;
  onError?: (message: string) => void;
}

/** Shows the camera and reports the first QR code it reads. Unmounting it stops the camera. */
export function QrScanner({ onResult, onError }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const handlers = useRef({ onResult, onError });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    handlers.current = { onResult, onError };
  });

  useEffect(() => {
    const element = video.current!;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
    };

    const scan = () => {
      if (stopped) return;
      if (context && element.readyState >= element.HAVE_CURRENT_DATA && element.videoWidth > 0) {
        const scale = Math.min(1, MAX_SIDE / Math.max(element.videoWidth, element.videoHeight));
        canvas.width = Math.round(element.videoWidth * scale);
        canvas.height = Math.round(element.videoHeight * scale);
        context.drawImage(element, 0, 0, canvas.width, canvas.height);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(image.data, image.width, image.height);
        if (code?.data) {
          stop();
          handlers.current.onResult(code.data);
          return;
        }
      }
      timer = setTimeout(scan, SCAN_INTERVAL_MS);
    };

    const fail = (text: string) => {
      stop();
      setError(text);
      handlers.current.onError?.(text);
    };

    const start = async () => {
      // Missing outside a secure context, whatever the type says.
      const devices = navigator.mediaDevices as MediaDevices | undefined;
      if (!devices) return fail(strings.scanner.unavailable);
      try {
        const opened = await devices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        if (stopped) return opened.getTracks().forEach((track) => track.stop());
        stream = opened;
        element.srcObject = opened;
        await element.play();
        scan();
      } catch (cause) {
        if (!stopped) fail(describe(cause));
      }
    };

    void start();
    return stop;
  }, []);

  return (
    <div>
      <video ref={video} muted playsInline className={`w-full rounded-lg bg-black ${error ? 'hidden' : ''}`} />
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
