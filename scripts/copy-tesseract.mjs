// Kopieert de tesseract.js-worker, -core (WASM) en Engelse taaldata naar public/tesseract,
// zodat OCR volledig offline werkt zonder CDN.
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const out = 'public/tesseract';
mkdirSync(out, { recursive: true });
const files = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];
for (const [src, dst] of files) {
  if (!existsSync(src)) { console.warn('ontbreekt:', src); continue; }
  copyFileSync(src, join(out, dst));
}
console.log('tesseract-bestanden gekopieerd naar', out);

// Barcode-/QR-lezer (zxing-cpp als WebAssembly) voor toestellen zonder ingebouwde BarcodeDetector
// (iPhone). Ook van onze eigen host, zodat hij offline werkt.
mkdirSync('public/zxing', { recursive: true });
const zxingWasm = 'node_modules/zxing-wasm/dist/reader/zxing_reader.wasm';
if (existsSync(zxingWasm)) copyFileSync(zxingWasm, 'public/zxing/zxing_reader.wasm');
else console.warn('ontbreekt:', zxingWasm);
