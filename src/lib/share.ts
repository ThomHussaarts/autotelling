export const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function kanBestandDelen(naam = 'x.jpg', type = 'image/jpeg'): boolean {
  try {
    return !!navigator.canShare?.({ files: [new File([new Blob()], naam, { type })] });
  } catch {
    return false;
  }
}

export function download(blob: Blob, naam: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = naam;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Opent het deelvenster. Moet direct vanuit een tik worden aangeroepen (iOS). */
export async function deel(blob: Blob, naam: string): Promise<'gedeeld' | 'geannuleerd' | 'niet-ondersteund'> {
  const file = new File([blob], naam, { type: blob.type || 'application/octet-stream' });
  if (!navigator.canShare?.({ files: [file] })) return 'niet-ondersteund';
  try {
    await navigator.share({ files: [file], title: naam });
    return 'gedeeld';
  } catch (e) {
    if ((e as DOMException).name === 'AbortError') return 'geannuleerd';
    return 'niet-ondersteund';
  }
}

export function formatMB(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString('nl-NL', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}
