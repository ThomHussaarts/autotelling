import JSZip from 'jszip';
import type { Telling } from './types';
import { maakExcel } from './excel';
import { uniekeFotonaam } from './fotonaam';

export const MANIFEST = 'autotelling.json';

/**
 * Zorgt dat elke foto een unieke bestandsnaam heeft binnen één set (bijv. twee telefoons
 * die allebei GZ123B.jpg hebben). Geeft kopieën terug; de oorspronkelijke records blijven gelijk.
 */
export function maakFotonamenUniek(tellingen: Telling[], alInGebruik: Iterable<string> = []): Telling[] {
  const gebruikt = new Set(Array.from(alInGebruik, (n) => n.toUpperCase()));
  return tellingen.map((t) => {
    if (!t.fotoNaam) return t;
    let naam = t.fotoNaam;
    if (gebruikt.has(naam.toUpperCase())) {
      naam = uniekeFotonaam(naam.replace(/(_\d+)?\.jpg$/i, ''), gebruikt);
    }
    gebruikt.add(naam.toUpperCase());
    return naam === t.fotoNaam ? t : { ...t, fotoNaam: naam };
  });
}

export function exportBestandsnaam(scope: string, toestelId: string, ext: 'zip' | 'xlsx', datum = new Date()): string {
  const d = `${datum.getFullYear()}-${String(datum.getMonth() + 1).padStart(2, '0')}-${String(datum.getDate()).padStart(2, '0')}`;
  const s = scope.toLowerCase().replace(/\s+/g, '-');
  return `autotelling-${s}-${toestelId}-${d}.${ext}`;
}

/** Bouwt de ZIP: autotelling.xlsx, fotos/…, en een JSON-manifest voor het samenvoegen. */
export async function maakZip(
  tellingen: Telling[],
  haalFoto: (id: string) => Promise<Blob | undefined>,
  voortgang?: (gedaan: number, totaal: number) => void,
): Promise<Blob> {
  const rijen = maakFotonamenUniek(tellingen);
  const zip = new JSZip();
  const map = zip.folder('fotos')!;
  let gedaan = 0;
  for (const t of rijen) {
    if (t.fotoNaam) {
      const blob = await haalFoto(t.id);
      if (blob) map.file(t.fotoNaam, blob, { binary: true });
    }
    voortgang?.(++gedaan, rijen.length);
  }
  const { data } = await maakExcel(rijen);
  zip.file('autotelling.xlsx', data);
  const manifest = {
    app: 'autotelling',
    versie: 1,
    gemaakt: new Date().toISOString(),
    tellingen: rijen.map(({ geexporteerd: _g, bron: _b, ...rest }) => rest),
  };
  zip.file(MANIFEST, JSON.stringify(manifest, null, 2));
  // Foto's zijn al JPEG: opslaan zonder extra compressie is veel sneller.
  return zip.generateAsync({ type: 'blob', compression: 'STORE', mimeType: 'application/zip' });
}

export interface ZipInhoud { tellingen: Telling[]; fotos: Map<string, Blob> }

/** Leest een eerder geëxporteerde ZIP in (van dit of een ander toestel). */
export async function leesZip(bestand: Blob): Promise<ZipInhoud> {
  const zip = await JSZip.loadAsync(bestand);
  const m = zip.file(MANIFEST);
  if (!m) throw new Error('Dit is geen export van de autotelling-app (autotelling.json ontbreekt).');
  const json = JSON.parse(await m.async('string'));
  if (json?.app !== 'autotelling' || !Array.isArray(json.tellingen)) throw new Error('Onbekend exportformaat.');
  const tellingen: Telling[] = json.tellingen.map((t: Telling) => ({
    id: String(t.id),
    vestiging: String(t.vestiging ?? ''),
    kenteken: String(t.kenteken ?? ''),
    vin: String(t.vin ?? ''),
    opmerking: String(t.opmerking ?? ''),
    teller: String(t.teller ?? ''),
    toestelId: String(t.toestelId ?? ''),
    tijd: Number(t.tijd),
    fotoNaam: t.fotoNaam ? String(t.fotoNaam) : null,
  }));
  const fotos = new Map<string, Blob>();
  for (const t of tellingen) {
    if (!t.fotoNaam) continue;
    const f = zip.file(`fotos/${t.fotoNaam}`);
    if (f) fotos.set(t.fotoNaam, new Blob([await f.async('arraybuffer')], { type: 'image/jpeg' }));
  }
  return { tellingen, fotos };
}
