import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

interface Props { titel: string; onSluit: () => void; children: ComponentChildren }

/** Toegankelijke dialoog: focus erin, Escape sluit, tik op de achtergrond sluit. */
export function Dialoog({ titel, onSluit, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vorige = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('button, input, select, textarea')?.focus();
    const toets = (e: KeyboardEvent) => e.key === 'Escape' && onSluit();
    document.addEventListener('keydown', toets);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', toets);
      document.body.style.overflow = '';
      vorige?.focus?.();
    };
  }, []);
  return (
    <div class="dialoog-achtergrond" onClick={(e) => e.target === e.currentTarget && onSluit()}>
      <div class="dialoog" role="dialog" aria-modal="true" aria-labelledby="dialoog-titel" ref={ref}>
        <h2 id="dialoog-titel">{titel}</h2>
        {children}
      </div>
    </div>
  );
}
