import { useEffect, useState } from 'preact/hooks';
import type { Telling } from '../lib/types';
import { VESTIGINGEN } from '../lib/types';
import { Dialoog } from '../components/Dialoog';
import { Kentekenplaat } from '../components/Kentekenplaat';
import { VinVeld } from '../components/VinVeld';
import { toon } from '../components/Toast';
import { haalFoto, updateTelling, verwijderTelling } from '../lib/db';
import { formatKenteken, kentekenCompact } from '../lib/kenteken';
import { vinSchoon } from '../lib/vin';
import { fotoBasis, uniekeFotonaam } from '../lib/fotonaam';
import { zoekDubbel } from '../lib/merge';

interface Props { telling: Telling; tellingen: Telling[]; onSluit: () => void; onWijziging: () => void }

export function BewerkDialoog({ telling, tellingen, onSluit, onWijziging }: Props) {
  const [kenteken, setKenteken] = useState(telling.kenteken ? formatKenteken(telling.kenteken) : '');
  const [vin, setVin] = useState(telling.vin);
  const [opmerking, setOpmerking] = useState(telling.opmerking);
  const [vestiging, setVestiging] = useState(telling.vestiging);
  const [fotoUrl, setFotoUrl] = useState('');
  const [bevestigVerwijderen, setBevestigVerwijderen] = useState(false);
  const [fout, setFout] = useState('');

  useEffect(() => {
    let u = '';
    if (telling.fotoNaam) haalFoto(telling.id).then((b) => b && setFotoUrl((u = URL.createObjectURL(b))));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [telling.id]);

  const k = kentekenCompact(kenteken);
  const v = vinSchoon(vin);
  const dubbel = (k || v) ? zoekDubbel(tellingen, k, v, telling.id) : undefined;

  const opslaan = async () => {
    if (!k && !v) return setFout('Vul een kenteken of een chassisnummer in.');
    let fotoNaam = telling.fotoNaam;
    // Fotonaam volgt het (gecorrigeerde) kenteken of de VIN.
    if (fotoNaam && fotoBasis(k, v) !== fotoBasis(telling.kenteken, telling.vin)) {
      fotoNaam = uniekeFotonaam(fotoBasis(k, v), tellingen.filter((t) => t.id !== telling.id).map((t) => t.fotoNaam).filter(Boolean) as string[]);
    }
    await updateTelling({ ...telling, kenteken: k, vin: v, opmerking: opmerking.trim(), vestiging, fotoNaam, geexporteerd: false });
    toon({ tekst: 'Wijziging opgeslagen' });
    onWijziging();
  };

  const verwijder = async () => {
    await verwijderTelling(telling.id);
    toon({ tekst: 'Telling verwijderd' });
    onWijziging();
  };

  if (bevestigVerwijderen) {
    return (
      <Dialoog titel="Telling verwijderen?" onSluit={() => setBevestigVerwijderen(false)}>
        <p>
          {k ? `Kenteken ${formatKenteken(k)}` : `VIN ${v}`} en de foto worden van dit toestel verwijderd. Dit kan niet ongedaan worden gemaakt.
        </p>
        <div class="rij">
          <button class="knop" onClick={() => setBevestigVerwijderen(false)}>Annuleren</button>
          <button class="knop gevaar vol" onClick={verwijder}>Ja, verwijderen</button>
        </div>
      </Dialoog>
    );
  }

  return (
    <Dialoog titel="Telling bewerken" onSluit={onSluit}>
      {fotoUrl && <img class="grote-foto" src={fotoUrl} alt={`Foto ${telling.fotoNaam}`} />}
      {telling.fotoNaam && <p class="hint" style={{ marginTop: '-6px' }}>Foto: {telling.fotoNaam}</p>}
      <div class="veld">
        <label for="b-kenteken">Kenteken</label>
        <Kentekenplaat id="b-kenteken" waarde={kenteken} onInput={setKenteken} />
      </div>
      <VinVeld id="b-vin" waarde={vin} onInput={setVin} />
      <div class="veld">
        <label for="b-vestiging">Vestiging</label>
        <select id="b-vestiging" value={vestiging} onChange={(e) => setVestiging((e.target as HTMLSelectElement).value)}>
          {[...new Set([...VESTIGINGEN, vestiging])].map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      <div class="veld">
        <label for="b-opmerking">Opmerking</label>
        <textarea id="b-opmerking" rows={2} value={opmerking} onInput={(e) => setOpmerking((e.target as HTMLTextAreaElement).value)} />
      </div>
      <p class="hint">Geteld door {telling.teller} (toestel {telling.toestelId}) op {new Date(telling.tijd).toLocaleString('nl-NL')}</p>
      {dubbel && <div class="melding geel">Deze auto staat nog een keer in de lijst ({dubbel.vestiging}, {new Date(dubbel.tijd).toLocaleString('nl-NL')}).</div>}
      {fout && <div class="melding rood" role="alert">{fout}</div>}
      <div class="rij" style={{ marginBottom: '10px' }}>
        <button class="knop" onClick={onSluit}>Annuleren</button>
        <button class="knop primair" onClick={opslaan}>Opslaan</button>
      </div>
      <button class="knop gevaar breed" onClick={() => setBevestigVerwijderen(true)}>Verwijderen…</button>
    </Dialoog>
  );
}
