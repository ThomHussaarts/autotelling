import { useEffect, useState } from 'preact/hooks';
import type { Instellingen, Telling } from './lib/types';
import { VESTIGINGEN } from './lib/types';
import { laadInstellingen, bewaarInstellingen } from './lib/instellingen';
import { alleTellingen } from './lib/db';
import { Setup } from './screens/Setup';
import { Tellen } from './screens/Tellen';
import { Overzicht } from './screens/Overzicht';
import { ToastHouder } from './components/Toast';
import { Camera, Lijst, Tandwiel } from './components/iconen';

type Tab = 'tellen' | 'overzicht';

export function App() {
  const [inst, setInst] = useState<Instellingen | null>(laadInstellingen);
  const [instellingenOpen, setInstellingenOpen] = useState(false);
  const [tellingen, setTellingen] = useState<Telling[]>([]);
  const [tab, setTab] = useState<Tab>('tellen');
  const [laadFout, setLaadFout] = useState('');

  const herlaad = () => alleTellingen().then(setTellingen).catch((e) => { console.error(e); setLaadFout('De opgeslagen tellingen konden niet worden geladen.'); });
  useEffect(() => { herlaad(); }, []);

  const bewaar = (i: Instellingen) => { bewaarInstellingen(i); setInst(i); setInstellingenOpen(false); };

  if (!inst || instellingenOpen) {
    return <><Setup huidig={inst} onKlaar={bewaar} onAnnuleer={inst ? () => setInstellingenOpen(false) : undefined} /><ToastHouder /></>;
  }

  return (
    <>
      <header class="kop">
        <h1>Autotelling</h1>
        <label for="kop-vestiging" class="sr-only">Vestiging</label>
        <select id="kop-vestiging" value={inst.vestiging} onChange={(e) => bewaar({ ...inst, vestiging: (e.target as HTMLSelectElement).value })}>
          {VESTIGINGEN.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
        <button class="icoonknop" aria-label="Instellingen" onClick={() => setInstellingenOpen(true)}><Tandwiel /></button>
      </header>
      {laadFout && <div class="melding rood" role="alert" style={{ margin: '12px' }}>{laadFout}</div>}
      {tab === 'tellen'
        ? <Tellen inst={inst} tellingen={tellingen} onOpgeslagen={(t) => setTellingen((l) => [...l, t])} />
        : <Overzicht inst={inst} tellingen={tellingen} onWijziging={herlaad} />}
      <nav class="tabs" aria-label="Hoofdmenu">
        <button aria-current={tab === 'tellen' ? 'page' : undefined} onClick={() => setTab('tellen')}><Camera />Tellen</button>
        <button aria-current={tab === 'overzicht' ? 'page' : undefined} onClick={() => setTab('overzicht')}><Lijst />Overzicht ({tellingen.length})</button>
      </nav>
      <ToastHouder />
    </>
  );
}
