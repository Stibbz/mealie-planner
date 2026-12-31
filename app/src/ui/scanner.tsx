// Barcode scanner: the camera opens in place under the search field and hands back
// the first EAN/UPC it reads. Uses the browser's BarcodeDetector where it can
// (Chrome on Android), else ZXing, which is only downloaded when you scan.
import { useEffect, useRef, useState } from 'react';
import { I } from './icons';

type Detector = { detect: (src: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
declare global {
  interface Window {
    BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };
  }
}
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

/** Whether this browser could show a camera at all (it still has to be allowed). */
export const canScan = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

const message = (e: unknown) => {
  const name = (e as { name?: string })?.name;
  if (!window.isSecureContext) return 'De camera werkt alleen als de app via https geopend is.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Geen toegang tot de camera. Sta het toe in je browser, of typ de cijfers onder de streepjescode.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Geen camera gevonden. Typ de cijfers onder de streepjescode.';
  if (name === 'NotReadableError') return 'De camera is bezet door een andere app.';
  return 'Scannen lukt niet in deze browser. Typ de cijfers onder de streepjescode.';
};

export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState('');
  const [ready, setReady] = useState(false);
  const done = useRef(onCode);
  done.current = onCode;
  useEffect(() => {
    let live = true;
    let stream: MediaStream | null = null;
    let stopZx: (() => void) | null = null;
    let timer = 0;
    const hit = (code: string) => {
      if (!live || !/^\d{8,14}$/.test(code)) return false;
      live = false;
      navigator.vibrate?.(40);
      done.current(code);
      return true;
    };
    const camera = { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
    (async () => {
      try {
        const BD = window.BarcodeDetector;
        const native = BD && (await BD.getSupportedFormats().catch(() => [] as string[])).some((f) => FORMATS.includes(f));
        const el = video.current!;
        if (native) {
          stream = await navigator.mediaDevices.getUserMedia(camera);
          // Closed while the camera was starting: it must not stay on.
          if (!live) return stream.getTracks().forEach((t) => t.stop());
          el.srcObject = stream;
          await el.play();
          setReady(true);
          const det = new BD!({ formats: FORMATS });
          const tick = async () => {
            if (!live) return;
            try {
              if (el.readyState >= 2) for (const c of await det.detect(el)) if (hit(c.rawValue)) return;
            } catch {
              /* a frame that cannot be read */
            }
            timer = window.setTimeout(tick, 120);
          };
          void tick();
        } else {
          const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')]);
          if (!live) return;
          const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E]]]);
          const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });
          const controls = await reader.decodeFromConstraints(camera, el, (r) => {
            if (r && hit(r.getText())) controls.stop();
          });
          if (!live) return controls.stop();
          stopZx = () => controls.stop();
          setReady(true);
        }
      } catch (e) {
        if (live) setErr(message(e));
      }
    })();
    return () => {
      live = false;
      clearTimeout(timer);
      stopZx?.();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="scan" role="region" aria-label="Barcode scannen">
      {err ? (
        <p className="field-msg warn scan-err" role="alert"><I n="info" s={14} w={2.4} /> {err}</p>
      ) : (
        <div className={`scan-v ${ready ? 'on' : ''}`}>
          <video ref={video} muted playsInline autoPlay />
          <span className="scan-line" aria-hidden />
          {!ready && <span className="scan-wait">Camera starten…</span>}
        </div>
      )}
      <div className="scan-f">
        <span className="meta">{err ? '' : 'Houd de streepjescode in het kader'}</span>
        <button type="button" className="link" onClick={onClose}>{err ? 'Sluiten' : 'Stoppen'}</button>
      </div>
    </div>
  );
}
