export const VESTIGINGEN = ['Amsterdam', 'Rotterdam', 'Eindhoven', 'Breda', 'Arnhem', 'Den Haag', 'HQ'] as const;
export type Vestiging = (typeof VESTIGINGEN)[number];

export interface Telling {
  id: string;
  vestiging: string;
  /** Kenteken zonder streepjes, in hoofdletters; '' als er geen is. */
  kenteken: string;
  /** VIN in hoofdletters; '' als er geen is. */
  vin: string;
  opmerking: string;
  teller: string;
  toestelId: string;
  /** Tijdstip van tellen (ms sinds epoch). */
  tijd: number;
  /** Bestandsnaam van de foto, bijv. "AB123C.jpg"; null zonder foto. */
  fotoNaam: string | null;
  /** Lokaal: is dit record al eens geëxporteerd? */
  geexporteerd?: boolean;
  /** Lokaal: eigen telling of geïmporteerd van een ander toestel. */
  bron?: 'eigen' | 'import';
}

export interface Instellingen {
  teller: string;
  vestiging: string;
  toestelId: string;
  fotoBibliotheek: boolean;
}
