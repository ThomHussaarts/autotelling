import { useEffect, useState } from 'preact/hooks';
import type { Telling } from '../lib/types';
import { Dialoog } from '../components/Dialoog';
import { Delen, Download } from '../components/iconen';
import { maakZip, exportBestandsnaam } from '../lib/zip';
import { maakExcel } from '../lib/excel';
import { deel, download, formatMB, kanBestandDelen } from '../lib/share';

export type ExportSoort = 'zip' | 'xlsx';

interface Props {
  soort: ExportSoort;
  tellingen: Telling[];
  scope: string;
  toestelId: string;
  haalFoto: (id: string) => Promise<Blob | undefined>;
  onGeexporteerd: () => void;
  onSluit: () => void;
}

const MIME = { zip: 'application/zip', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

/**
 * Maakt eerst het bestand en toont dan de knoppen. Delen moet direct op een tik gebeuren
 * (iOS), daarom niet automatisch na het genereren.
 */
export function ExportDialoog({ soort, tellingen, scope, toestelId, haalFoto, onGeexporteerd, onSluit }: Props) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [voortgang, setVoortgang] = useState('Bezig…');
  const [fout, setFout] = useState('');
  const [klaar, setKlaar] = useState(false);
  const naam = exportBestandsnaam(scope, toestelId, soort);

  useEffect(() => {
    let weg = false;
    (async () => {
      try {
        let b: Blob;
        if (soort === 'zip') {
          b = await maakZip(tellingen, haalFoto, (n, tot) => !weg && setVoortgang(`Foto’s verzamelen: ${n} van ${tot}`));
        } else {
          setVoortgang('Excel maken…');
          const { data } = await maakExcel(tellingen);
          b = new Blob([data as BlobPart], { type: MIME.xlsx });
        }
        if (!weg) setBlob(new Blob([b], { type: MIME[soort] }));
      } catch (e) {
        console.error(e);
        if (!weg) setFout('Exporteren is mislukt. Probeer “Alleen Excel” of exporteer per vestiging.');
      }
    })();
    return () => { weg = true; };
  }, []);

  const gedaan = () => { if (!klaar) { setKlaar(true); onGeexporteerd(); } };
  const kanDelen = blob ? kanBestandDelen(naam, MIME[soort]) : false;

  return (
    <Dialoog titel={soort === 'zip' ? 'Excel + foto’s (ZIP)' : 'Alleen Excel'} onSluit={onSluit}>
      {!blob && !fout && <p aria-live="polite"><span class="spinner" aria-hidden="true" /> {voortgang}</p>}
      {fout && <div class="melding rood" role="alert">{fout}</div>}
      {blob && (
        <>
          <p><strong>{naam}</strong><br /><span class="hint">{tellingen.length} auto’s · {formatMB(blob.size)}</span></p>
          {kanDelen && (
            <button class="knop primair breed" style={{ marginBottom: '10px' }} onClick={async () => { const r = await deel(blob, naam); if (r === 'gedeeld') gedaan(); else if (r === 'niet-ondersteund') { download(blob, naam); gedaan(); } }}>
              <Delen /> Delen (mail, WhatsApp, Bestanden…)
            </button>
          )}
          <button class={`knop breed${kanDelen ? '' : ' primair'}`} style={{ marginBottom: '10px' }} onClick={() => { download(blob, naam); gedaan(); }}>
            <Download /> Downloaden
          </button>
          {klaar && <div class="melding groen" role="status">Export klaar. Stuur het bestand door naar de coördinator van de telling.</div>}
        </>
      )}
      <button class="knop breed" onClick={onSluit}>Sluiten</button>
    </Dialoog>
  );
}
