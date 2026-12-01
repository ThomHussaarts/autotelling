import { Sterren } from './iconen';
import { formatKenteken } from '../lib/kenteken';

interface Props {
  id: string;
  waarde: string;
  onInput: (v: string) => void;
  beschrijving?: string;
}

/** Invoerveld in de stijl van een Nederlandse gele kentekenplaat met blauwe NL-strook. */
export function Kentekenplaat({ id, waarde, onInput, beschrijving }: Props) {
  return (
    <div class="plaat">
      <div class="nl" aria-hidden="true"><Sterren />NL</div>
      <input
        id={id}
        type="text"
        inputMode="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellcheck={false}
        maxLength={10}
        placeholder="XX-999-X"
        value={waarde}
        aria-describedby={beschrijving}
        onInput={(e) => onInput((e.target as HTMLInputElement).value.toUpperCase())}
        onBlur={(e) => {
          const v = (e.target as HTMLInputElement).value;
          if (v) onInput(formatKenteken(v));
        }}
      />
    </div>
  );
}

export function KleinePlaat({ kenteken }: { kenteken: string }) {
  return (
    <span class="plaat klein">
      <span class="nl" aria-hidden="true" />
      <span class="tekst">{formatKenteken(kenteken)}</span>
    </span>
  );
}
