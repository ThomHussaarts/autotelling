import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { App } from './app';
import './styles.css';

render(<App />, document.getElementById('app')!);

// Service worker: alle bestanden (ook OCR) offline beschikbaar; updates worden automatisch geladen.
registerSW({ immediate: true });

// Vraag de browser om de opslag niet automatisch op te ruimen.
navigator.storage?.persist?.().catch(() => {});
