import { useState } from 'preact/hooks';
import type { Instellingen } from '../lib/types';
import { VESTIGINGEN } from '../lib/types';
import { bestaandToestelId } from '../lib/instellingen';

interface Props { huidig: Instellingen | null; onKlaar: (i: Instellingen) => void; onAnnuleer?: () => void }

export function Setup({ huidig, onKlaar, onAnnuleer }: Props) {
  const [teller, setTeller] = useState(huidig?.teller ?? '');
  const [vestiging, setVestiging] = useState(huidig?.vestiging ?? '');
  const [fotoBib, setFotoBib] = useState(huidig?.fotoBibliotheek ?? false);
  const [fout, setFout] = useState('');
  const [toestelId] = useState(() => huidig?.toestelId ?? bestaandToestelId());

  const opslaan = (e: Event) => {
    e.preventDefault();
    if (!teller.trim()) return setFout('Vul je naam in.');
    if (!vestiging) return setFout('Kies een vestiging.');
    onKlaar({ teller: teller.trim(), vestiging, toestelId, fotoBibliotheek: fotoBib });
  };

  return (
    <main class="setup">
      <h1>{huidig ? 'Instellingen' : 'Welkom bij de autotelling'}</h1>
      {!huidig && <p class="uitleg">Vul eenmalig je naam en vestiging in. Dit wordt op dit toestel onthouden. Je hebt geen account nodig.</p>}
      <form onSubmit={opslaan} class="kaart" noValidate>
        <div class="veld">
          <label for="teller">Je naam</label>
          <input id="teller" type="text" autoComplete="name" value={teller} onInput={(e) => setTeller((e.target as HTMLInputElement).value)} />
        </div>
        <div class="veld">
          <label for="vestiging">Vestiging</label>
          <select id="vestiging" value={vestiging} onChange={(e) => setVestiging((e.target as HTMLSelectElement).value)}>
            <option value="" disabled>Kies een vestiging…</option>
            {VESTIGINGEN.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </div>
        <div class="veld">
          <label class="schakelaar">
            <input type="checkbox" checked={fotoBib} onChange={(e) => setFotoBib((e.target as HTMLInputElement).checked)} aria-describedby="fotobib-uitleg" />
            Foto ook in fotobibliotheek bewaren
          </label>
          <p id="fotobib-uitleg" class="hint">
            Een web-app mag niet ongevraagd in je fotobibliotheek schrijven. Daarom staan de foto’s altijd in de app en in de ZIP-export.
            Zet je dit aan, dan krijg je na elke foto op iPhone een knop “Bewaar in Foto’s” (via het deelvenster) en op Android een download.
          </p>
        </div>
        <p class="hint">Toestel-ID: <strong>{toestelId}</strong> (komt in de export, zodat telefoons uit elkaar te houden zijn)</p>
        {fout && <div class="melding rood" role="alert">{fout}</div>}
        <div class="rij">
          {onAnnuleer && <button type="button" class="knop" onClick={onAnnuleer}>Annuleren</button>}
          <button type="submit" class="knop primair">{huidig ? 'Opslaan' : 'Beginnen met tellen'}</button>
        </div>
      </form>
    </main>
  );
}
