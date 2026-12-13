import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Instellingen, Telling } from '../lib/types';
import { Kentekenplaat } from '../components/Kentekenplaat';
import { VinVeld } from '../components/VinVeld';
import { Scanner } from '../components/Scanner';
import { Barcode, Camera, Check } from '../components/iconen';
import { toon } from '../components/Toast';
import { verwerkFoto, type VerwerkteFoto } from '../lib/foto';
import { leesTekst, startOcr } from '../lib/ocr';
import { leesVinUitBeeld, leesVinUitBestand } from '../lib/barcode';
import { formatKenteken, isGeldigKenteken, kentekenCompact } from '../lib/kenteken';
import { vinSchoon } from '../lib/vin';
import { zoekDubbel } from '../lib/merge';
import { fotoBasis, uniekeFotonaam } from '../lib/fotonaam';
import { bewaarTelling } from '../lib/db';
import { deel, download, isIOS, kanBestandDelen } from '../lib/share';

interface Props { inst: Instellingen; tellingen: Telling[]; onOpgeslagen: (t: Telling) => void }

type OcrStatus = 'leeg' | 'verwerken' | 'lezen' | 'barcode' | 'gelezen' | 'niets' | 'fout';

const tijdTekst = (ms: number) => new Date(ms).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function Tellen({ inst, tellingen, onOpgeslagen }: Props) {
  const [foto, setFoto] = useState<VerwerkteFoto | null>(null);
  const [voorbeeld, setVoorbeeld] = useState('');
  const [ocr, setOcr] = useState<OcrStatus>('leeg');
  const [kenteken, setKenteken] = useState('');
  const [vin, setVin] = useState('');
  const [opmerking, setOpmerking] = useState('');
  const [scannen, setScannen] = useState(false);
  const [vinBron, setVinBron] = useState<'' | 'barcode'>('');
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const fotoKnop = useRef<HTMLButtonElement>(null);
  const aangeraakt = useRef({ kenteken: false, vin: false });
  const fotoVersie = useRef(0);

  // OCR-engine alvast op de achtergrond laden, zodat de eerste foto sneller gaat.
  useEffect(() => {
    const t = setTimeout(() => startOcr().catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => () => { if (voorbeeld) URL.revokeObjectURL(voorbeeld); }, [voorbeeld]);

  const k = kentekenCompact(kenteken);
  const v = vinSchoon(vin);
  const dubbel = useMemo(() => (k || v ? zoekDubbel(tellingen, k, v) : undefined), [tellingen, k, v]);
  const hierGeteld = tellingen.filter((t) => t.vestiging === inst.vestiging && t.bron !== 'import').length;

  const opFoto = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const bestand = input.files?.[0];
    input.value = '';
    if (!bestand) return;
    const versie = ++fotoVersie.current;
    setFout('');
    setOcr('verwerken');
    try {
      const f = await verwerkFoto(bestand);
      if (versie !== fotoVersie.current) return;
      setFoto(f);
      setVoorbeeld(URL.createObjectURL(f.thumb));
      setOcr('lezen');
      const r = await leesTekst(f.canvas);
      console.debug('[OCR]', JSON.stringify(r.ruw));
      if (versie !== fotoVersie.current) return;
      // Geen kenteken in beeld? Dan is het waarschijnlijk een VIN-sticker: zoek ook een barcode.
      // Een barcode is betrouwbaarder dan tekstherkenning, dus die gaat voor.
      if (!r.kenteken) {
        setOcr('barcode');
        const barcodeVin = (await leesVinUitBeeld(f.canvas).catch(() => null)) ?? (await leesVinUitBestand(bestand).catch(() => null));
        if (barcodeVin) { r.vin = barcodeVin; setVinBron('barcode'); }
      }
      if (versie !== fotoVersie.current) return;
      let gevonden = false;
      if (r.kenteken && !aangeraakt.current.kenteken) { setKenteken(formatKenteken(r.kenteken)); gevonden = true; }
      if (r.vin && !aangeraakt.current.vin) { setVin(r.vin); gevonden = true; }
      if (r.vin && !gevonden) setVinBron('');
      setOcr(gevonden || r.kenteken || r.vin ? 'gelezen' : 'niets');
    } catch (err) {
      console.error(err);
      if (versie !== fotoVersie.current) return;
      setOcr((o) => (o === 'verwerken' ? 'fout' : 'niets'));
    }
  };

  const reset = () => {
    fotoVersie.current++;
    setFoto(null);
    setVoorbeeld('');
    setOcr('leeg');
    setVinBron('');
    setKenteken('');
    setVin('');
    setOpmerking('');
    setFout('');
    aangeraakt.current = { kenteken: false, vin: false };
  };

  const opslaan = async (e: Event) => {
    e.preventDefault();
    if (!k && !v) return setFout('Vul een kenteken of een chassisnummer in.');
    setBezig(true);
    try {
      const fotoNaam = foto ? uniekeFotonaam(fotoBasis(k, v), tellingen.map((t) => t.fotoNaam).filter(Boolean) as string[]) : null;
      const t: Telling = {
        id: crypto.randomUUID(),
        vestiging: inst.vestiging,
        kenteken: k,
        vin: v,
        opmerking: opmerking.trim(),
        teller: inst.teller,
        toestelId: inst.toestelId,
        tijd: Date.now(),
        fotoNaam,
        geexporteerd: false,
        bron: 'eigen',
      };
      await bewaarTelling(t, foto?.blob, foto?.thumb);
      onOpgeslagen(t);
      const label = k ? formatKenteken(k) : v;
      const blob = foto?.blob;
      if (inst.fotoBibliotheek && blob && fotoNaam) {
        if (isIOS() && kanBestandDelen(fotoNaam)) {
          toon({ tekst: `Opgeslagen: ${label}`, actie: { label: 'Bewaar in Foto’s', doe: () => deel(blob, fotoNaam) } });
        } else {
          download(blob, fotoNaam);
          toon({ tekst: `Opgeslagen: ${label} (foto gedownload)` });
        }
      } else {
        toon({ tekst: `Opgeslagen: ${label}` });
      }
      reset();
      fotoKnop.current?.focus();
      window.scrollTo({ top: 0 });
    } catch (err) {
      console.error(err);
      setFout('Opslaan is mislukt. Er is mogelijk te weinig opslagruimte. Exporteer je telling en probeer het opnieuw.');
    } finally {
      setBezig(false);
    }
  };

  return (
    <main>
      <div class="rij" style={{ marginBottom: '12px' }}>
        <button ref={fotoKnop} type="button" class="knop primair groot" onClick={() => fileInput.current?.click()}>
          <Camera /> Foto maken
        </button>
      </div>
      <input ref={fileInput} type="file" accept="image/*" capture="environment" class="sr-only" tabIndex={-1} aria-hidden="true" onChange={opFoto} />
      <button type="button" class="knop breed" style={{ marginBottom: '12px' }} onClick={() => setScannen(true)}>
        <Barcode /> Scan VIN-barcode
      </button>

      {ocr !== 'leeg' && (
        <div class="kaart fotovoorbeeld" aria-live="polite">
          {voorbeeld ? <img src={voorbeeld} alt="Gemaakte foto" /> : <span class="spinner" aria-hidden="true" />}
          <div>
            {ocr === 'verwerken' && <>Foto verwerken…</>}
            {ocr === 'lezen' && <><span class="spinner" aria-hidden="true" /> Tekst lezen…</>}
            {ocr === 'barcode' && <><span class="spinner" aria-hidden="true" /> Barcode zoeken…</>}
            {ocr === 'gelezen' && <><strong>Gelezen: controleer even</strong><div class="hint">{vinBron === 'barcode' ? 'VIN uit de barcode gelezen. ' : ''}Klopt het niet? Pas het hieronder aan.</div></>}
            {ocr === 'niets' && <><strong>Geen kenteken of VIN herkend</strong><div class="hint">Typ het zelf in, of scan de VIN-barcode.</div></>}
            {ocr === 'fout' && <span class="hint fout">De foto kon niet worden verwerkt. Probeer het opnieuw.</span>}
          </div>
        </div>
      )}

      <form class="kaart" onSubmit={opslaan} noValidate>
        <div class="veld">
          <label for="kenteken">Kenteken</label>
          <Kentekenplaat id="kenteken" waarde={kenteken} beschrijving="kenteken-hint" onInput={(x) => { aangeraakt.current.kenteken = true; setKenteken(x); }} />
          <div id="kenteken-hint" class="hint waarschuwing" aria-live="polite">
            {k && k.length >= 6 && !isGeldigKenteken(k) ? 'Geen standaard Nederlands kenteken. Klopt het? Buitenlandse kentekens mogen.' : ''}
          </div>
        </div>
        <VinVeld id="vin" waarde={vin} onInput={(x) => { aangeraakt.current.vin = true; setVin(x); }} />
        <div class="veld">
          <label for="opmerking">Opmerking <span class="hint">(optioneel)</span></label>
          <textarea id="opmerking" rows={2} placeholder="Plek op het terrein, demo, schade…" value={opmerking} onInput={(e) => setOpmerking((e.target as HTMLTextAreaElement).value)} />
        </div>

        {dubbel && (
          <div class="melding geel" role="alert">
            <strong>Al eerder geteld</strong>
            {dubbel.kenteken && dubbel.kenteken === k ? `Kenteken ${formatKenteken(k)}` : `VIN ${v}`} staat al in de lijst:{' '}
            {tijdTekst(dubbel.tijd)}, {dubbel.vestiging}{dubbel.teller ? `, door ${dubbel.teller}` : ''}. Opslaan kan wel.
          </div>
        )}
        {fout && <div class="melding rood" role="alert">{fout}</div>}

        <button type="submit" class="knop primair groot" disabled={bezig || (!k && !v)}>
          <Check /> {bezig ? 'Opslaan…' : 'Opslaan'}
        </button>
        {(foto || k || v || opmerking) && (
          <button type="button" class="knop breed" style={{ marginTop: '10px' }} onClick={reset}>Formulier leegmaken</button>
        )}
      </form>
      <p class="hint" style={{ textAlign: 'center' }}>
        {hierGeteld} auto{hierGeteld === 1 ? '' : '’s'} geteld op {inst.vestiging} · {inst.teller} · toestel {inst.toestelId}
      </p>

      {scannen && (
        <Scanner
          onSluit={() => setScannen(false)}
          onVin={(gevonden) => {
            setScannen(false);
            aangeraakt.current.vin = true;
            setVin(gevonden);
            toon({ tekst: `VIN gescand: ${gevonden}` });
          }}
        />
      )}
    </main>
  );
}
