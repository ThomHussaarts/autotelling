import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Instellingen, Telling } from '../lib/types';
import { VESTIGINGEN } from '../lib/types';
import { KleinePlaat } from '../components/Kentekenplaat';
import { Download, Importeer } from '../components/iconen';
import { toon } from '../components/Toast';
import { haalThumb, opslagInfo, type OpslagInfo, haalFoto, bewaarTelling, markeerGeexporteerd } from '../lib/db';
import { formatKenteken } from '../lib/kenteken';
import { formatMB } from '../lib/share';
import { leesZip, maakFotonamenUniek } from '../lib/zip';
import { ontdubbel, voegSamen } from '../lib/merge';
import { maakThumb } from '../lib/foto';
import { BewerkDialoog } from './BewerkDialoog';
import { ExportDialoog, type ExportSoort } from './ExportDialoog';

interface Props { inst: Instellingen; tellingen: Telling[]; onWijziging: () => void }

const tijdTekst = (ms: number) => new Date(ms).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function Thumb({ id, heeftFoto }: { id: string; heeftFoto: boolean }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!heeftFoto) return;
    let u = '';
    let weg = false;
    haalThumb(id).then((b) => { if (b && !weg) setUrl((u = URL.createObjectURL(b))); });
    return () => { weg = true; if (u) URL.revokeObjectURL(u); };
  }, [id, heeftFoto]);
  return url ? <img class="thumb" src={url} alt="" loading="lazy" /> : <div class="thumb" aria-hidden="true" />;
}

export function Overzicht({ inst, tellingen, onWijziging }: Props) {
  const [filter, setFilter] = useState<string>('alle');
  const [zoek, setZoek] = useState('');
  const [opslag, setOpslag] = useState<OpslagInfo | null>(null);
  const [bewerk, setBewerk] = useState<Telling | null>(null);
  const [exporteer, setExporteer] = useState<ExportSoort | null>(null);
  const [importeren, setImporteren] = useState('');
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => { opslagInfo().then(setOpslag).catch(() => {}); }, [tellingen]);

  const perVestiging = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tellingen) m.set(t.vestiging, (m.get(t.vestiging) ?? 0) + 1);
    return m;
  }, [tellingen]);
  const vestigingen = [...VESTIGINGEN, ...[...perVestiging.keys()].filter((v) => !(VESTIGINGEN as readonly string[]).includes(v))];

  const zichtbaar = useMemo(() => {
    const q = zoek.trim().toUpperCase().replace(/-/g, '');
    return tellingen
      .filter((t) => filter === 'alle' || t.vestiging === filter)
      .filter((t) => !q || t.kenteken.includes(q) || t.vin.includes(q) || t.opmerking.toUpperCase().includes(zoek.trim().toUpperCase()))
      .sort((a, b) => b.tijd - a.tijd);
  }, [tellingen, filter, zoek]);

  const scope = filter === 'alle' ? tellingen : tellingen.filter((t) => t.vestiging === filter);
  const nietGeexporteerd = tellingen.filter((t) => t.bron !== 'import' && !t.geexporteerd).length;
  const dubbelAantal = useMemo(() => ontdubbel(tellingen).dubbel.length, [tellingen]);

  const opImport = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const bestanden = Array.from(input.files ?? []);
    input.value = '';
    if (!bestanden.length) return;
    let huidig = [...tellingen];
    let toegevoegdTotaal = 0, overgeslagenTotaal = 0;
    const fouten: string[] = [];
    for (const [i, b] of bestanden.entries()) {
      setImporteren(`Bestand ${i + 1} van ${bestanden.length} inlezen…`);
      try {
        const { tellingen: nieuw, fotos } = await leesZip(b);
        const { toegevoegd, overgeslagen } = voegSamen(huidig, nieuw);
        // Fotonamen uniek houden ten opzichte van wat al op dit toestel staat.
        const hernoemd = maakFotonamenUniek(toegevoegd, huidig.map((t) => t.fotoNaam).filter(Boolean) as string[]);
        for (const [j, t] of hernoemd.entries()) {
          const foto = toegevoegd[j].fotoNaam ? fotos.get(toegevoegd[j].fotoNaam!) : undefined;
          const thumb = foto ? await maakThumb(foto).catch(() => undefined) : undefined;
          const rec: Telling = { ...t, fotoNaam: foto ? t.fotoNaam : null, bron: 'import', geexporteerd: true };
          await bewaarTelling(rec, foto, thumb);
          huidig.push(rec);
        }
        toegevoegdTotaal += hernoemd.length;
        overgeslagenTotaal += overgeslagen;
      } catch (err) {
        fouten.push(`${b.name}: ${(err as Error).message}`);
      }
    }
    setImporteren('');
    onWijziging();
    const dubbel = ontdubbel(huidig).dubbel.length;
    toon({
      tekst: `${toegevoegdTotaal} toegevoegd${overgeslagenTotaal ? `, ${overgeslagenTotaal} stonden er al` : ''}${dubbel ? `, ${dubbel} regels dubbel geteld (zie Excel)` : ''}.${fouten.length ? ` Fout: ${fouten.join('; ')}` : ''}`,
      duur: 7000,
    });
  };

  return (
    <main>
      <section class="kaart" aria-labelledby="totaal-kop">
        <h2 id="totaal-kop" class="sr-only">Totaal</h2>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
          <span class="totaal">{tellingen.length}</span>
          <span>auto{tellingen.length === 1 ? '' : '’s'} op dit toestel</span>
        </div>
        {opslag && (
          <p class="hint">
            {opslag.fotos} foto{opslag.fotos === 1 ? '' : '’s'} · {formatMB(opslag.bytes)} op dit toestel
            {opslag.persistent === true && ' · opslag beveiligd'}
            {opslag.persistent === false && ' · zet de app op je beginscherm voor veilige opslag'}
          </p>
        )}
        {dubbelAantal > 0 && <p class="hint waarschuwing">{dubbelAantal} regels gaan over een auto die vaker is geteld. Ze komen apart in het tabblad “Dubbel geteld”.</p>}
      </section>

      {nietGeexporteerd > 50 && (
        <div class="melding geel" role="alert">
          <strong>{nietGeexporteerd} auto’s nog niet geëxporteerd</strong>
          Maak een export en stuur de ZIP door, zodat er niets verloren kan gaan als dit toestel kwijtraakt.
        </div>
      )}

      <section class="kaart" aria-labelledby="export-kop">
        <h2 id="export-kop" style={{ margin: '0 0 10px', fontSize: '17px' }}>
          Exporteren: {filter === 'alle' ? 'alle vestigingen' : filter} ({scope.length})
        </h2>
        <button class="knop primair breed" disabled={!scope.length} onClick={() => setExporteer('zip')}><Download /> Excel + foto’s (ZIP)</button>
        <button class="knop breed" style={{ marginTop: '10px' }} disabled={!scope.length} onClick={() => setExporteer('xlsx')}><Download /> Alleen Excel</button>
        <button class="knop breed" style={{ marginTop: '10px' }} disabled={!!importeren} onClick={() => importInput.current?.click()}>
          <Importeer /> {importeren || 'ZIP’s van andere telefoons samenvoegen'}
        </button>
        <input ref={importInput} type="file" accept=".zip,application/zip" multiple class="sr-only" tabIndex={-1} aria-hidden="true" onChange={opImport} />
      </section>

      <div class="chips" role="group" aria-label="Filter op vestiging">
        <button class="chip" aria-pressed={filter === 'alle'} onClick={() => setFilter('alle')}>Alle<span class="n">{tellingen.length}</span></button>
        {vestigingen.map((v) => (
          <button key={v} class="chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>
            {v}<span class="n">{perVestiging.get(v) ?? 0}</span>
          </button>
        ))}
      </div>

      <div class="veld">
        <label for="zoek" class="sr-only">Zoeken</label>
        <input id="zoek" type="search" placeholder="Zoek op kenteken, VIN of opmerking" value={zoek} onInput={(e) => setZoek((e.target as HTMLInputElement).value)} />
      </div>

      {zichtbaar.length === 0 ? (
        <p class="leeg">{tellingen.length ? 'Niets gevonden.' : 'Nog geen auto’s geteld.'}</p>
      ) : (
        <ul class="lijst" aria-label={`${zichtbaar.length} tellingen`}>
          {zichtbaar.map((t) => (
            <li key={t.id}>
              <button class="regel" onClick={() => setBewerk(t)} aria-label={`${t.kenteken ? formatKenteken(t.kenteken) : t.vin}, bewerken`}>
                <Thumb id={t.id} heeftFoto={!!t.fotoNaam} />
                <span class="info">
                  {t.kenteken ? <KleinePlaat kenteken={t.kenteken} /> : <strong>Geen kenteken</strong>}
                  {t.bron === 'import' && <span class="badge">geïmporteerd</span>}
                  {t.vin && <div class="vin">{t.vin}</div>}
                  <div class="meta">{t.vestiging} · {t.teller} · {tijdTekst(t.tijd)}</div>
                  {t.opmerking && <div class="meta">“{t.opmerking}”</div>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {bewerk && <BewerkDialoog telling={bewerk} tellingen={tellingen} onSluit={() => setBewerk(null)} onWijziging={() => { setBewerk(null); onWijziging(); }} />}
      {exporteer && (
        <ExportDialoog
          soort={exporteer}
          tellingen={scope}
          scope={filter}
          toestelId={inst.toestelId}
          haalFoto={haalFoto}
          onGeexporteerd={async () => { await markeerGeexporteerd(scope.map((t) => t.id)); onWijziging(); }}
          onSluit={() => setExporteer(null)}
        />
      )}
    </main>
  );
}
