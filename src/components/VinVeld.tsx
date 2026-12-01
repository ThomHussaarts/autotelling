import { vinStatus } from '../lib/vin';

interface Props { id: string; waarde: string; onInput: (v: string) => void }

export function VinVeld({ id, waarde, onInput }: Props) {
  const s = vinStatus(waarde);
  const hintId = `${id}-hint`;
  let hint: { tekst: string; soort: string } | null = null;
  if (s.verbodenTekens.length) {
    hint = { tekst: `Een VIN bevat nooit ${s.verbodenTekens.join(', ')}. Bedoel je ${s.verbodenTekens.map((t) => (t === 'I' ? '1' : '0')).join(', ')}?`, soort: 'fout' };
  } else if (s.lengte > 0 && s.lengte < 17) {
    hint = { tekst: `Nog ${17 - s.lengte} teken${17 - s.lengte === 1 ? '' : 's'}.`, soort: '' };
  } else if (s.lengte > 17) {
    hint = { tekst: 'Te lang: een VIN heeft precies 17 tekens.', soort: 'fout' };
  } else if (s.formaatGeldig && s.controlecijferOk === false) {
    hint = { tekst: 'Controlecijfer (9e teken) klopt niet. Bij Europese auto’s komt dat voor; controleer het even.', soort: 'waarschuwing' };
  } else if (s.formaatGeldig) {
    hint = { tekst: 'Geldig chassisnummer.', soort: 'ok' };
  }
  return (
    <div class="veld">
      <label for={id}>
        Chassisnummer (VIN)
        <span class={`vin-teller${s.lengte === 17 ? ' vol' : ''}`} aria-hidden="true">{s.lengte}/17</span>
      </label>
      <input
        id={id}
        class="vin-input"
        type="text"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellcheck={false}
        maxLength={20}
        placeholder="17 tekens"
        value={waarde}
        aria-describedby={hintId}
        onInput={(e) => onInput((e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
      />
      <div id={hintId} class={`hint ${hint?.soort ?? ''}`} aria-live="polite">
        <span class="sr-only">{s.lengte} van 17 tekens. </span>
        {hint?.tekst}
      </div>
    </div>
  );
}
