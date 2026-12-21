import { PackageCarrier, type PackageSector, type PackageStatus } from '../types/packages';
import {
  classifySingleToken,
  extractColliCount,
  extractWeightKg,
  parseAwbInput,
  type ParsedAwbResult,
} from './awbValidator';
import { detectSectorAndStatusInText } from './ocrFuzzy';

export type OcrCandidateSource = 'BARCODE' | 'LOCAL_OCR' | 'AI_OCR';

export interface FusedOcrCandidate extends ParsedAwbResult {
  sources: OcrCandidateSource[];
  fusedScore: number;
  requiresConfirmation: boolean;
}

export interface OcrFusionInput {
  barcodeResults?: ParsedAwbResult[];
  localOcrText?: string;
  localOcrConfidence?: number;
  aiResults?: ParsedAwbResult[];
}

export interface OcrFusionOutput {
  candidates: FusedOcrCandidate[];
  best: FusedOcrCandidate | null;
  combinedRawText: string;
  colliHint: number | null;
  weightHintKg: number | null;
  sectorHint: PackageSector | null;
  statusHint: PackageStatus | null;
  requiresConfirmation: boolean;
}

function sourceWeight(sources: readonly OcrCandidateSource[]): number {
  let w = 0;
  if (sources.includes('BARCODE')) w += 35;
  if (sources.includes('AI_OCR')) w += 22;
  if (sources.includes('LOCAL_OCR')) w += 15;
  if (sources.length >= 2) w += 18;
  return w;
}

function statusScore(result: ParsedAwbResult): number {
  switch (result.validationStatus) {
    case 'VALID':
      return result.carrier !== PackageCarrier.INNE ? 40 : 20;
    case 'VALID_WARNING':
      return 22;
    case 'NEEDS_CONFIRMATION':
      return 12;
    case 'UNRECOGNIZED_CARRIER':
      return 6;
    case 'INVALID':
    default:
      return -100;
  }
}

export function fuseOcrCandidates(input: OcrFusionInput): OcrFusionOutput {
  const localRaw = input.localOcrText?.trim() ?? '';
  const localParsed = localRaw ? parseAwbInput(localRaw) : [];

  const textParts = [
    ...(input.barcodeResults ?? []).map((r) => r.raw || r.awb),
    localRaw,
    ...(input.aiResults ?? []).map((r) => r.raw || r.awb),
  ].filter(Boolean);
  const combinedRawText = textParts.join('\n');

  const meta = detectSectorAndStatusInText(combinedRawText);
  const colliHint = extractColliCount(combinedRawText);
  const weightHintKg = extractWeightKg(combinedRawText);

  const byAwb = new Map<string, { item: ParsedAwbResult; sources: Set<OcrCandidateSource> }>();

  const register = (item: ParsedAwbResult, src: OcrCandidateSource) => {
    const key = item.awb.trim().toUpperCase();
    if (!key) return;
    const normalized =
      src === 'LOCAL_OCR' && typeof input.localOcrConfidence === 'number'
        ? {
            ...item,
            confidence: Math.min(
              item.confidence ?? 0.7,
              Math.max(0.35, input.localOcrConfidence * 0.5 + (item.confidence ?? 0.6) * 0.5),
            ),
          }
        : item;

    const existing = byAwb.get(key);
    if (!existing) {
      byAwb.set(key, { item: normalized, sources: new Set([src]) });
      return;
    }
    existing.sources.add(src);
    if (statusScore(normalized) > statusScore(existing.item)) {
      existing.item = normalized;
    }
  };

  for (const r of input.barcodeResults ?? []) register(r, 'BARCODE');
  for (const r of localParsed) register(r, 'LOCAL_OCR');
  for (const r of input.aiResults ?? []) {
    const rechecked = r.awb ? classifySingleToken(r.awb, `${r.carrier} ${r.raw || r.awb}`) : r;
    register(rechecked, 'AI_OCR');
  }

  const candidates: FusedOcrCandidate[] = Array.from(byAwb.values())
    .map(({ item, sources }) => {
      const srcList = Array.from(sources);
      const fusedScore =
        Math.round((statusScore(item) + sourceWeight(srcList) + (item.confidence ?? 0.5) * 20) * 10) /
        10;
      const requiresConfirmation =
        !item.valid ||
        item.validationStatus !== 'VALID' ||
        (item.confidence ?? 0) < 0.75 ||
        item.carrier === PackageCarrier.INNE;

      return {
        ...item,
        colliTotal: item.colliTotal ?? colliHint,
        weightKg: item.weightKg ?? weightHintKg,
        sources: srcList,
        fusedScore,
        requiresConfirmation,
      };
    })
    .filter((c) => c.valid)
    .sort((a, b) => b.fusedScore - a.fusedScore);

  const best = candidates[0] ?? null;
  const requiresConfirmation = !best || best.requiresConfirmation;

  return {
    candidates,
    best,
    combinedRawText,
    colliHint,
    weightHintKg,
    sectorHint: meta.sector,
    statusHint: meta.status,
    requiresConfirmation,
  };
}
