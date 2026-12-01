import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import type { Telling } from './types';
import { VESTIGINGEN } from './types';
import { formatKenteken } from './kenteken';
import { ontdubbel, sorteerVestigingTijd } from './merge';

/** Excel-serienummer (lokale tijd) voor een tijdstip. */
export function excelSerie(ms: number): number {
  const d = new Date(ms);
  const lokaal = ms - d.getTimezoneOffset() * 60000;
  return lokaal / 86400000 + 25569;
}

const KOP = ['Nr', 'Vestiging', 'Kenteken', 'Chassisnummer (VIN)', 'Opmerking', 'Geteld door', 'Toestel-ID', 'Datum', 'Tijd', 'Foto'];
const BREEDTES = [6, 13, 12, 22, 30, 16, 11, 12, 8, 26];

const tekst = (v: string): XLSX.CellObject => ({ t: 's', v });

function tellingBlad(rijen: Telling[]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  KOP.forEach((k, c) => (ws[XLSX.utils.encode_cell({ r: 0, c })] = tekst(k)));
  rijen.forEach((t, i) => {
    const r = i + 1;
    const serie = excelSerie(t.tijd);
    const cellen: XLSX.CellObject[] = [
      { t: 'n', v: i + 1 },
      tekst(t.vestiging),
      tekst(t.kenteken ? formatKenteken(t.kenteken) : ''),
      tekst(t.vin),
      tekst(t.opmerking),
      tekst(t.teller),
      tekst(t.toestelId),
      { t: 'n', v: Math.floor(serie), z: 'dd-mm-yyyy' },
      { t: 'n', v: serie - Math.floor(serie), z: 'hh:mm' },
      t.fotoNaam
        ? { t: 's', v: `fotos/${t.fotoNaam}`, l: { Target: `fotos/${t.fotoNaam}`, Tooltip: 'Open foto' } }
        : tekst(''),
    ];
    cellen.forEach((cel, c) => (ws[XLSX.utils.encode_cell({ r, c })] = cel));
  });
  const ref = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rijen.length, 1), c: KOP.length - 1 } });
  ws['!ref'] = ref;
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rijen.length, 1), c: KOP.length - 1 } }) };
  ws['!cols'] = BREEDTES.map((wch) => ({ wch }));
  return ws;
}

function vestigingBlad(uniek: Telling[]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  ws.A1 = tekst('Vestiging');
  ws.B1 = tekst('Aantal');
  const namen = [...VESTIGINGEN, ...new Set(uniek.map((t) => t.vestiging).filter((v) => !(VESTIGINGEN as readonly string[]).includes(v)))];
  const n = uniek.length;
  namen.forEach((v, i) => {
    const r = i + 2;
    ws[`A${r}`] = tekst(v);
    const aantal = uniek.filter((t) => t.vestiging === v).length;
    ws[`B${r}`] = { t: 'n', v: aantal, f: `COUNTIF(Telling!B2:B${n + 1},A${r})` };
  });
  const tot = namen.length + 2;
  ws[`A${tot}`] = tekst('Totaal');
  ws[`B${tot}`] = { t: 'n', v: n, f: `SUM(B2:B${tot - 1})` };
  ws['!ref'] = `A1:B${tot}`;
  ws['!cols'] = [{ wch: 16 }, { wch: 10 }];
  return ws;
}

/**
 * SheetJS (community) schrijft geen vastgezette rijen; die voegen we toe in de XML
 * van elk werkblad: bovenste rij vast.
 */
async function zetBovensteRijVast(xlsx: ArrayBuffer, aantalBladen: number): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(xlsx);
  const pane = '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>';
  for (let i = 1; i <= aantalBladen; i++) {
    const pad = `xl/worksheets/sheet${i}.xml`;
    const f = zip.file(pad);
    if (!f) continue;
    let xml = await f.async('string');
    xml = xml.replace(/<sheetViews>.*?<\/sheetViews>/s, '');
    xml = xml.replace(/(<dimension [^>]*\/>)/, `$1${pane}`);
    if (!xml.includes('<sheetViews>')) xml = xml.replace(/(<sheetFormatPr|<cols>|<sheetData)/, `${pane}$1`);
    zip.file(pad, xml);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export interface ExcelResultaat { data: Uint8Array; uniek: number; dubbel: number }

/** Bouwt autotelling.xlsx met de tabbladen Telling, Per vestiging en (als nodig) Dubbel geteld. */
export async function maakExcel(tellingen: Telling[]): Promise<ExcelResultaat> {
  const { uniek, dubbel } = ontdubbel(tellingen);
  const wb = XLSX.utils.book_new();
  const uniekGesorteerd = sorteerVestigingTijd(uniek);
  XLSX.utils.book_append_sheet(wb, tellingBlad(uniekGesorteerd), 'Telling');
  XLSX.utils.book_append_sheet(wb, vestigingBlad(uniekGesorteerd), 'Per vestiging');
  if (dubbel.length) XLSX.utils.book_append_sheet(wb, tellingBlad(sorteerDubbel(dubbel)), 'Dubbel geteld');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true }) as ArrayBuffer;
  const data = await zetBovensteRijVast(buf, wb.SheetNames.length);
  return { data, uniek: uniek.length, dubbel: dubbel.length };
}

/** Dubbele regels per auto bij elkaar houden: op VIN/kenteken en dan op tijd. */
function sorteerDubbel(d: Telling[]): Telling[] {
  return [...d].sort((a, b) => (a.vin || a.kenteken).localeCompare(b.vin || b.kenteken) || a.tijd - b.tijd);
}
