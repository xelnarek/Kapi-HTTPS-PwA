import { createWorker, OEM, type Worker } from 'tesseract.js';
import type { EnhancedOcrImage } from '../utils/ocrImageEnhancer';

export interface LocalOcrResult {
  ok: boolean;
  rawText: string;
  meanConfidence: number;
  usedStrips: number;
  durationMs: number;
  error?: string;
}

const RECOGNIZE_TIMEOUT_MS = 25_000;

let activeWorkerPromise: Promise<Worker> | null = null;
let recognizeChain: Promise<unknown> = Promise.resolve();
let progressListener: ((progressPct: number) => void) | null = null;

export function getLocalTesseractAssetBase(): string {
  const basePath = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  return new URL(`${basePath}tesseract`, origin).href.replace(/\/$/, '');
}

async function getOrCreateWorker(): Promise<Worker> {
  if (!activeWorkerPromise) {
    const assetBase = getLocalTesseractAssetBase();
    activeWorkerPromise = createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: `${assetBase}/worker.min.js`,
      corePath: assetBase,
      langPath: assetBase,
      workerBlobURL: false,
      gzip: true,
      logger: (msg) => {
        if (msg.status === 'recognizing text' && typeof msg.progress === 'number' && progressListener) {
          progressListener(Math.round(msg.progress * 100));
        }
      },
    }).catch((err) => {
      activeWorkerPromise = null;
      throw err;
    });
  }
  return activeWorkerPromise;
}

export async function terminateLocalOcrWorker(): Promise<void> {
  const pending = activeWorkerPromise;
  activeWorkerPromise = null;
  if (!pending) return;
  try {
    const w = await pending;
    await w.terminate();
  } catch {
    // ignoruj błędy zamykania
  }
}

async function recognizeWithTimeout(worker: Worker, imageSource: string): Promise<{ text: string; confidence: number }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const result = await Promise.race([
      worker.recognize(imageSource),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('Przekroczono limit czasu lokalnego OCR (25 s).'));
        }, RECOGNIZE_TIMEOUT_MS);
      }),
    ]);
    return {
      text: result.data.text ?? '',
      confidence: typeof result.data.confidence === 'number' ? Math.max(0, Math.min(1, result.data.confidence / 100)) : 0,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function runLocalOfflineOcr(
  enhanced: EnhancedOcrImage,
  onProgress?: (pct: number) => void,
): Promise<LocalOcrResult> {
  const job = async (): Promise<LocalOcrResult> => {
    const started = Date.now();
    progressListener = onProgress ?? null;
    try {
      const worker = await getOrCreateWorker();
      const inputs =
        enhanced.stripDataUrls && enhanced.stripDataUrls.length > 1
          ? enhanced.stripDataUrls
          : [enhanced.binaryDataUrl ?? enhanced.dataUrl];

      const texts: string[] = [];
      let confSum = 0;

      for (let i = 0; i < inputs.length; i++) {
        if (onProgress && inputs.length > 1) {
          onProgress(Math.round((i / inputs.length) * 100));
        }
        const pass = await recognizeWithTimeout(worker, inputs[i]);
        if (pass.text.trim()) texts.push(pass.text.trim());
        confSum += pass.confidence;
      }

      if (onProgress) onProgress(100);
      return {
        ok: true,
        rawText: texts.join('\n'),
        meanConfidence: inputs.length > 0 ? Math.round((confSum / inputs.length) * 100) / 100 : 0,
        usedStrips: inputs.length,
        durationMs: Date.now() - started,
      };
    } catch (err) {
      await terminateLocalOcrWorker();
      return {
        ok: false,
        rawText: '',
        meanConfidence: 0,
        usedStrips: 0,
        durationMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'Błąd lokalnego silnika OCR.',
      };
    } finally {
      progressListener = null;
    }
  };

  const queued = recognizeChain.then(job, job);
  recognizeChain = queued.catch(() => undefined);
  return queued;
}
