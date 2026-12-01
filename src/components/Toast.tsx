import { useEffect, useState } from 'preact/hooks';

export interface ToastData { tekst: string; actie?: { label: string; doe: () => void }; duur?: number }
type Luisteraar = (t: ToastData | null) => void;
let luisteraar: Luisteraar | null = null;

export function toon(t: ToastData) { luisteraar?.(t); }

export function ToastHouder() {
  const [t, setT] = useState<ToastData | null>(null);
  useEffect(() => { luisteraar = setT; return () => { luisteraar = null; }; }, []);
  useEffect(() => {
    if (!t) return;
    const h = setTimeout(() => setT(null), t.duur ?? (t.actie ? 8000 : 2500));
    return () => clearTimeout(h);
  }, [t]);
  if (!t) return <div class="sr-only" role="status" aria-live="polite" />;
  return (
    <div class="toast" role="status" aria-live="polite">
      <span>{t.tekst}</span>
      {t.actie && <button class="knop" onClick={() => { t.actie!.doe(); setT(null); }}>{t.actie.label}</button>}
    </div>
  );
}
