import { useEffect, useRef, useState } from 'preact/hooks';
import { vinUitBarcode } from '../lib/vin';
import { Sluit } from './iconen';

interface Props { onVin: (vin: string) => void; onSluit: () => void }

declare global {
  interface Window { BarcodeDetector?: any }
}

/**
 * Live barcodescanner voor de VIN (Code 39 / Code 128 / DataMatrix / QR).
 * Gebruikt de native BarcodeDetector als die er is (Android Chrome), anders ZXing (iOS).
 */
export function Scanner({ onVin, onSluit }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState('Camera starten…');
  const [laatste, setLaatste] = useState('');

  useEffect(() => {
    let gestopt = false;
    let stream: MediaStream | null = null;
    let zxingControls: { stop: () => void } | null = null;
    let raf = 0;

    const verwerk = (tekst: string) => {
      const vin = vinUitBarcode(tekst);
      if (vin) {
        gestopt = true;
        navigator.vibrate?.(80);
        onVin(vin);
      } else {
        setLaatste(tekst.slice(0, 40));
      }
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (gestopt) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        setStatus('Richt op de barcode van het chassisnummer (deurstijl of voorruit).');

        const formaten = ['code_39', 'code_128', 'data_matrix', 'qr_code'];
        const ondersteund: string[] = window.BarcodeDetector ? await window.BarcodeDetector.getSupportedFormats?.() ?? [] : [];
        if (window.BarcodeDetector && formaten.some((f) => ondersteund.includes(f))) {
          const det = new window.BarcodeDetector({ formats: formaten.filter((f) => ondersteund.includes(f)) });
          const lus = async () => {
            if (gestopt) return;
            try {
              const codes = await det.detect(v);
              for (const c of codes) { verwerk(c.rawValue); if (gestopt) return; }
            } catch { /* volgende frame */ }
            raf = window.setTimeout(lus, 150) as unknown as number;
          };
          lus();
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const { DecodeHintType, BarcodeFormat } = await import('@zxing/library');
          const hints = new Map();
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.CODE_39, BarcodeFormat.CODE_128, BarcodeFormat.DATA_MATRIX, BarcodeFormat.QR_CODE]);
          hints.set(DecodeHintType.TRY_HARDER, true);
          const lezer = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
          zxingControls = await lezer.decodeFromVideoElement(v, (res) => {
            if (res && !gestopt) verwerk(res.getText());
          });
        }
      } catch (e) {
        const naam = (e as DOMException)?.name;
        setStatus(naam === 'NotAllowedError'
          ? 'Geen toegang tot de camera. Sta cameratoegang toe in de instellingen van je browser.'
          : 'De camera kon niet starten. Gebruik “Foto maken” of typ de VIN in.');
      }
    })();

    return () => {
      gestopt = true;
      clearTimeout(raf);
      zxingControls?.stop();
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div class="scanner" role="dialog" aria-modal="true" aria-label="VIN-barcode scannen">
      <video ref={video} playsInline muted autoPlay />
      <div class="kader" />
      <div class="balk">
        <div aria-live="polite">{status}</div>
        {laatste && <div class="hint" style={{ color: '#ffd400' }}>Barcode gelezen, maar geen VIN: {laatste}</div>}
        <button class="knop breed" onClick={onSluit}><Sluit /> Stoppen</button>
      </div>
    </div>
  );
}
