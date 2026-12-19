import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Instellingen, Telling } from '../lib/types';
import { Kentekenplaat } from '../components/Kentekenplaat';
import { VinVeld } from '../components/VinVeld';
import { Scanner } from '../components/Scanner';
import { Barcode, Camera, Check } from '../components/iconen';
import { toon } from '../components/Toast';
import { verwerkFoto, type VerwerkteFoto } from '../lib/foto';
import { Dialoog } from '../components/Dialoog';
import { leesTekst, leesGebied, startOcr, type LeesResultaat } from '../lib/ocr';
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
  const [ruw, setRuw] = useState('');
  const [ocrFout, setOcrFout] = useState('');
  const [formulier, setFormulier] = useState(false);
  const [aanwijzen, setAanwijzen] = useState(false);
  const [gebiedBezig, setGebiedBezig] = useState(false);
  const [gebiedMelding, setGebiedMelding] = useState('');
  const [grootUrl, setGrootUrl] = useState('');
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

  /** Vult gevonden waarden in. `forceer`: ook als de gebruiker het veld al had aangepast (bij aanwijzen). */
  const vulIn = (r: { kenteken: string | null; vin: string | null }, forceer = false) => {
    let gevonden = false;
    if (r.kenteken && (forceer || !aangeraakt.current.kenteken)) { setKenteken(formatKenteken(r.kenteken)); gevonden = true; }
    if (r.vin && (forceer || !aangeraakt.current.vin)) { setVin(r.vin); gevonden = true; }
    return gevonden || !!r.kenteken || !!r.vin;
  };

  const opFoto = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const bestand = input.files?.[0];
    input.value = '';
    if (!bestand) return;
    const versie = ++fotoVersie.current;
    setFout('');
    setRuw('');
    setOcrFout('');
    setFormulier(false);
    setOcr('verwerken');
    let f: VerwerkteFoto;
    try {
      f = await verwerkFoto(bestand);
    } catch (err) {
      console.error(err);
      if (versie === fotoVersie.current) setOcr('fout');
      return;
    }
    if (versie !== fotoVersie.current) return;
    setFoto(f);
    setVoorbeeld(URL.createObjectURL(f.thumb));
    setOcr('lezen');
    let r: LeesResultaat = { kenteken: null, vin: null, vinControlecijferOk: null, ruw: '' };
    try {
      r = await leesTekst(f.groot);
      console.debug('[OCR]', JSON.stringify(r.ruw));
      setRuw(r.ruw);
      setFormulier(!!r.formulier);
    } catch (err) {
      // Tekstherkenning zelf werkt niet (bijv. niet geladen op dit toestel): laat dat zien
      // in plaats van "niets herkend", en ga door met de barcode.
      console.error(err);
      setOcrFout(err instanceof Error ? err.message : String(err));
    }
    if (versie !== fotoVersie.current) return;
    // Geen kenteken in beeld? Dan is het waarschijnlijk een VIN-sticker: zoek ook een barcode.
    // Een barcode is betrouwbaarder dan tekstherkenning, dus die gaat voor.
    if (!r.kenteken && !r.formulier) {
      setOcr('barcode');
      let barcodeVin = await leesVinUitBeeld(f.groot).catch(() => null);
      // De QR-code naast de VIN achter de voorruit is klein: altijd ook de originele foto op volle
      // resolutie proberen. Ook als de tekst een kloppend controlecijfer heeft: sommige leesfouten
      // (TACA ↔ 74C4) houden het controlecijfer kloppend, de QR-code niet.
      if (!barcodeVin) barcodeVin = await leesVinUitBestand(bestand, 4032).catch(() => null);
      if (barcodeVin) { r.vin = barcodeVin; r.vinControlecijferOk = true; setVinBron('barcode'); }
    }
    if (versie !== fotoVersie.current) return;
    setOcr(vulIn(r) ? 'gelezen' : 'niets');
  };

  const opAanwijzen = async (e: MouseEvent) => {
    if (!foto || gebiedBezig) return;
    const img = e.currentTarget as HTMLImageElement;
    const rect = img.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / rect.width, ry = (e.clientY - rect.top) / rect.height;
    setGebiedBezig(true);
    setGebiedMelding('');
    try {
      const r = await leesGebied(foto.groot, rx, ry);
      setRuw(r.ruw);
      if (vulIn(r, true)) {
        if (r.kenteken) aangeraakt.current.kenteken = true;
        if (r.vin) { aangeraakt.current.vin = true; setVinBron(''); }
        setOcr('gelezen');
        setAanwijzen(false);
      } else {
        setGebiedMelding('Op die plek niets herkend. Tik precies op de tekst, of maak de foto van dichterbij.');
      }
    } catch (err) {
      setGebiedMelding(`Tekstherkenning werkt niet: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setGebiedBezig(false);
    }
  };

  const reset = () => {
    fotoVersie.current++;
    setFoto(null);
    setVoorbeeld('');
    setOcr('leeg');
    setVinBron('');
    setRuw('');
    setOcrFout('');
    setFormulier(false);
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
        <div class="kaart" aria-live="polite">
          <div class="fotovoorbeeld">
            {voorbeeld ? <img src={voorbeeld} alt="Gemaakte foto" /> : <span class="spinner" aria-hidden="true" />}
            <div>
              {ocr === 'verwerken' && <>Foto verwerken…</>}
              {ocr === 'lezen' && <><span class="spinner" aria-hidden="true" /> Tekst lezen…</>}
              {ocr === 'barcode' && <><span class="spinner" aria-hidden="true" /> Barcode zoeken…</>}
              {ocr === 'gelezen' && <><strong>Gelezen: controleer even</strong><div class="hint">{vinBron === 'barcode' ? 'VIN uit de barcode gelezen. ' : ''}Klopt het niet? Pas het hieronder aan.</div></>}
              {ocr === 'niets' && formulier && <><strong>Dit lijkt een formulier</strong><div class="hint">Daar kunnen meerdere kentekens op staan. Tik op “Aanwijzen in foto” en dan op het juiste kenteken, of typ het zelf in.</div></>}
              {ocr === 'niets' && !formulier && <><strong>Geen kenteken of VIN herkend</strong><div class="hint">Tik hieronder op “Aanwijzen in foto”, typ het zelf in, of scan de VIN-barcode.</div></>}
              {ocr === 'fout' && <span class="hint fout">De foto kon niet worden verwerkt. Probeer het opnieuw.</span>}
            </div>
          </div>
          {ocrFout && (
            <div class="melding rood" role="alert" style={{ marginTop: '10px', marginBottom: 0 }}>
              <strong>Tekstherkenning werkt niet op dit toestel</strong>
              Typ het kenteken of de VIN zelf in, of scan de barcode. Technische melding: {ocrFout}
            </div>
          )}
          {foto && (ocr === 'gelezen' || ocr === 'niets') && (
            <button type="button" class="knop breed" style={{ marginTop: '10px' }} onClick={() => { setGebiedMelding(''); setGrootUrl(URL.createObjectURL(foto.blob)); setAanwijzen(true); }}>
              Aanwijzen in foto
            </button>
          )}
          {ruw && (
            <details style={{ marginTop: '8px' }}>
              <summary class="hint">Wat las de app?</summary>
              <pre class="hint" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', margin: '6px 0 0' }}>{ruw}</pre>
            </details>
          )}
        </div>
      )}

      {aanwijzen && foto && (
        <Dialoog titel="Tik op het kenteken of de VIN" onSluit={() => { setAanwijzen(false); if (grootUrl) URL.revokeObjectURL(grootUrl); }}>
          <p class="hint" style={{ marginTop: 0 }}>Tik midden op de tekst. De app leest dan alleen die plek, extra scherp.</p>
          <img
            src={grootUrl}
            alt="Foto: tik op het kenteken of het chassisnummer"
            style={{ width: '100%', borderRadius: '10px', cursor: 'crosshair', opacity: gebiedBezig ? 0.5 : 1 }}
            onClick={opAanwijzen}
          />
          <div aria-live="polite" style={{ minHeight: '24px', margin: '8px 0' }}>
            {gebiedBezig && <><span class="spinner" aria-hidden="true" /> Lezen…</>}
            {!gebiedBezig && gebiedMelding && <span class="hint waarschuwing">{gebiedMelding}</span>}
          </div>
          <button class="knop breed" onClick={() => setAanwijzen(false)}>Sluiten</button>
        </Dialoog>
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
          onVin={async (gevonden, beeld) => {
            setScannen(false);
            aangeraakt.current.vin = true;
            setVin(gevonden);
            setVinBron('barcode');
            // Nog geen foto bij deze auto? Dan het camerabeeld van de scan als foto bewaren.
            // Een bestaande foto (bijv. van het kenteken) blijft staan.
            if (beeld && !foto) {
              const versie = ++fotoVersie.current;
              try {
                const f = await verwerkFoto(beeld);
                if (versie !== fotoVersie.current) return;
                setFoto(f);
                setVoorbeeld(URL.createObjectURL(f.thumb));
                setOcr('gelezen');
                toon({ tekst: `VIN gescand en foto bewaard: ${gevonden}` });
                return;
              } catch (err) {
                console.error(err);
              }
            }
            toon({ tekst: `VIN gescand: ${gevonden}` });
          }}
        />
      )}
    </main>
  );
}
