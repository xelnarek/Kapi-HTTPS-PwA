import { PackageStatus, type PackageRecord } from '../../types/packages';

export type BatchEntryKind = 'inbound' | 'sector';

export interface BatchDedupEntry<T = unknown> {
  cleanAwb: string;
  type: BatchEntryKind;
  payload: T;
}

export interface BatchDedupResult<T = unknown> {
  accepted: BatchDedupEntry<T>[];
  rejectedCount: number;
  skippedAwbsPreview: string[];
  rejectedKeys: string[];
}

export function makeBatchDedupKey(cleanAwb: string, type: BatchEntryKind): string {
  return `${cleanAwb.trim().toUpperCase()}::${type}`;
}

/**
 * Deduplikacja bufora po kluczu zlozonym (cleanAwb, type: 'inbound' | 'sector').
 * Sprawdza kolizje z buforem, baza (inbound aktywne + history wydane) oraz wewnatrz biezacej paczki.
 */
export function deduplicateBatchEntries<T>(
  entries: readonly BatchDedupEntry<T>[],
  opts: {
    existingBufferEntries?: ReadonlyArray<{ awb: string; type: BatchEntryKind }>;
    existingPackages?: readonly PackageRecord[];
    existingInboundAwbs?: ReadonlySet<string>;
    existingHistoryAwbs?: ReadonlySet<string>;
  },
): BatchDedupResult<T> {
  const seenKeys = new Set<string>();

  for (const item of opts.existingBufferEntries ?? []) {
    const clean = item.awb.trim().toUpperCase();
    if (clean) seenKeys.add(makeBatchDedupKey(clean, item.type));
  }

  const dbInbound = new Set<string>(opts.existingInboundAwbs ?? []);
  const dbHistory = new Set<string>(opts.existingHistoryAwbs ?? []);
  for (const pkg of opts.existingPackages ?? []) {
    const clean = pkg.awb.trim().toUpperCase();
    if (!clean) continue;
    if (pkg.status === PackageStatus.WYDANE) dbHistory.add(clean);
    else dbInbound.add(clean);
  }

  const accepted: BatchDedupEntry<T>[] = [];
  const skippedAwbs: string[] = [];
  const rejectedKeys: string[] = [];
  let rejectedCount = 0;

  for (const entry of entries) {
    const cleanAwb = entry.cleanAwb.trim().toUpperCase();
    if (!cleanAwb) continue;
    const key = makeBatchDedupKey(cleanAwb, entry.type);

    const inDb = dbInbound.has(cleanAwb) || dbHistory.has(cleanAwb);
    if (seenKeys.has(key) || inDb) {
      rejectedCount += 1;
      rejectedKeys.push(key);
      if (skippedAwbs.length < 10) {
        skippedAwbs.push(cleanAwb);
      }
      continue;
    }

    seenKeys.add(key);
    accepted.push({ ...entry, cleanAwb });
  }

  return {
    accepted,
    rejectedCount,
    skippedAwbsPreview: skippedAwbs,
    rejectedKeys,
  };
}
