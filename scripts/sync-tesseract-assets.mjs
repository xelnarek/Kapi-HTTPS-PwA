import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'public', 'tesseract');

const ASSETS = [
  ['node_modules/tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract-core-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core.wasm.js', 'tesseract-core.wasm.js'],
  ['node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];

export function syncTesseractAssets() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  let copied = 0;

  for (const [srcRel, dstName] of ASSETS) {
    const src = path.join(ROOT, srcRel);
    const dst = path.join(OUT_DIR, dstName);
    if (!fs.existsSync(src)) {
      console.warn(`[sync-tesseract] Pominięto brakujący plik: ${srcRel}`);
      continue;
    }
    const srcStat = fs.statSync(src);
    if (fs.existsSync(dst)) {
      const dstStat = fs.statSync(dst);
      if (dstStat.size === srcStat.size && dstStat.mtimeMs >= srcStat.mtimeMs) {
        continue;
      }
    }
    fs.copyFileSync(src, dst);
    copied++;
  }

  return copied;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const count = syncTesseractAssets();
  console.log(`[sync-tesseract] Zsynchronizowano lokalne zasoby Tesseract (${count} zaktualizowano).`);
}
