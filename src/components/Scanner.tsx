import { useEffect, useRef, useState } from 'preact/hooks';
import { barcodeLezer, leesVinUitBestand, uitsnedeMetRand, vinUitTeksten } from '../lib/barcode';
import { Camera, Sluit } from './iconen';

interface Props {
  /** `beeld`: foto bij de scan (camerabeeld van dat moment, of de gemaakte foto van de barcode). */
  onVin: (vin: string, beeld?: Blob) => void;
  onSluit: () => void;
}

/**
 * Live barcodescanner voor de VIN. Eigen scanlus (geen ZXing-videolus, die stopt stil bij een
 * onverwachte fout): pakt steeds de band van het gele kader uit het videobeeld en om de paar
 * frames het hele beeld. Plus autofocus, wat zoom en een zaklamp als het toestel dat kan, en
 * een terugval: een foto van de barcode maken met de gewone camera.
 */
export function Scanner({ onVin, onSluit }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const fotoInput = useRef<HTMLInputElement>(null);
  const track = useRef<MediaStreamTrack | null>(null);
  const [status, setStatus] = useState('Camera starten…');
  const [laatste, setLaatste] = useState('');
  const [motor, setMotor] = useState('');
  const [kanLamp, setKanLamp] = useState(false);
  const [lamp, setLamp] = useState(false);
  const [fotoBezig, setFotoBezig] = useState(false);

  useEffect(() => {
    let gestopt = false;
    let stream: MediaStream | null = null;
    let timer = 0;

    /** Het hele camerabeeld van dit moment als JPEG, zodat de auto ook een foto heeft. */
    const momentopname = (): Promise<Blob | undefined> => {
      const v = video.current;
      if (!v?.videoWidth) return Promise.resolve(undefined);
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      c.getContext('2d')!.drawImage(v, 0, 0);
      return new Promise((r) => c.toBlob((b) => r(b ?? undefined), 'image/jpeg', 0.9));
    };

    const klaar = async (vin: string) => {
      if (gestopt) return;
      gestopt = true;
      navigator.vibrate?.(80);
      // Beeld pakken vóór de camera stopt (gebeurt bij het sluiten van de scanner).
      const beeld = await momentopname().catch(() => undefined);
      onVin(vin, beeld);
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          // Zo scherp mogelijk (4K als het kan): de QR-code naast de VIN is klein, en de lezer op
          // iPhone (ZXing) heeft genoeg pixels per blokje nodig.
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } },
          audio: false,
        });
        if (gestopt) { stream.getTracks().forEach((t) => t.stop()); return; }
        const t = stream.getVideoTracks()[0];
        track.current = t;
        // Autofocus en wat zoom (kleine barcodes); alleen als het toestel het ondersteunt.
        try {
          const cap: any = t.getCapabilities?.() ?? {};
          const advanced: any[] = [];
          if (cap.focusMode?.includes?.('continuous')) advanced.push({ focusMode: 'continuous' });
          if (cap.zoom?.max >= 1.5) advanced.push({ zoom: Math.min(2, cap.zoom.max) });
          if (advanced.length) await t.applyConstraints({ advanced });
          if (cap.torch) setKanLamp(true);
        } catch { /* niet erg */ }

        const v = video.current!;
        v.srcObject = stream;
        v.setAttribute('playsinline', 'true');
        await v.play().catch(() => {});
        const lezer = await barcodeLezer();
        if (gestopt) return;
        setMotor(lezer.naam);
        setStatus('Houd de QR-code of barcode van het chassisnummer dichtbij in het gele kader (ongeveer 15 cm). Bij een geslaagde scan wordt het beeld als foto bewaard.');

        const werk = document.createElement('canvas');
        const ctx = werk.getContext('2d', { willReadFrequently: true })!;
        let n = 0;
        const lus = async () => {
          if (gestopt) return;
          try {
            const W = v.videoWidth, H = v.videoHeight;
            if (W && H) {
              n++;
              // Afwisselend: het midden (waar het kader staat) op ware grootte met een witte rand
              // (QR-code), de middelste band (lange barcode), en af en toe het hele beeld.
              const soort = n % 4;
              let beeld: HTMLCanvasElement;
              if (soort === 1 || soort === 3) {
                werk.width = W;
                werk.height = H;
                ctx.drawImage(v, 0, 0);
                beeld = uitsnedeMetRand(werk, W * 0.2, H * 0.2, W * 0.6, H * 0.6);
              } else {
                const heel = soort === 0;
                const sy = heel ? 0 : Math.round(H * 0.25);
                const sh = heel ? H : Math.round(H * 0.5);
                werk.width = W;
                werk.height = sh;
                ctx.drawImage(v, 0, sy, W, sh, 0, 0, W, sh);
                beeld = werk;
              }
              const teksten = await lezer.lees(beeld);
              const vin = vinUitTeksten(teksten);
              if (vin) return void klaar(vin);
              if (teksten.length) setLaatste(teksten[0].slice(0, 40));
            }
          } catch { /* volgend frame */ }
          if (!gestopt) timer = window.setTimeout(lus, 120);
        };
        lus();
      } catch (e) {
        const naam = (e as DOMException)?.name;
        setStatus(naam === 'NotAllowedError'
          ? 'Geen toegang tot de camera. Sta cameratoegang toe (iPhone: Instellingen → Safari → Camera) of gebruik “Foto van barcode”.'
          : 'De live camera start niet. Gebruik “Foto van barcode” hieronder.');
      }
    })();

    return () => {
      gestopt = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const wisselLamp = async () => {
    const t = track.current;
    if (!t) return;
    try {
      await t.applyConstraints({ advanced: [{ torch: !lamp } as any] });
      setLamp(!lamp);
    } catch { setKanLamp(false); }
  };

  const opFoto = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const bestand = input.files?.[0];
    input.value = '';
    if (!bestand) return;
    setFotoBezig(true);
    setStatus('Barcode zoeken in de foto…');
    const vin = await leesVinUitBestand(bestand, 3000).catch(() => null);
    setFotoBezig(false);
    if (vin) onVin(vin, bestand);
    else setStatus('Geen VIN-barcode gevonden in de foto. Kom dichterbij, houd de barcode recht en zorg dat hij scherp is.');
  };

  return (
    <div class="scanner" role="dialog" aria-modal="true" aria-label="VIN-barcode scannen">
      <video ref={video} playsInline muted autoPlay />
      <div class="kader" />
      <div class="balk">
        <div aria-live="polite">{status}</div>
        {laatste && <div class="hint" style={{ color: '#ffd400' }}>Barcode gelezen, maar dat is geen VIN: {laatste}</div>}
        <div class="rij">
          <button class="knop" disabled={fotoBezig} onClick={() => fotoInput.current?.click()}><Camera /> Foto van barcode</button>
          {kanLamp && <button class="knop" aria-pressed={lamp} onClick={wisselLamp}>{lamp ? 'Lamp uit' : 'Lamp aan'}</button>}
        </div>
        <button class="knop breed" onClick={onSluit}><Sluit /> Stoppen</button>
        {motor && <div class="hint" style={{ color: '#aaa', textAlign: 'center' }}>Scanner: {motor}</div>}
      </div>
      <input ref={fotoInput} type="file" accept="image/*" capture="environment" class="sr-only" tabIndex={-1} aria-hidden="true" onChange={opFoto} />
    </div>
  );
}
