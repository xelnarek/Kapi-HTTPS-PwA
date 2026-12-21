import type { AtypicalUpsertInput } from '../../../services/repository';
import { AtypicalStatus, type AtypicalRecord, type T1CarrierSide } from '../../../types/packages';

export interface T1GroupBucket {
  groupId: string;
  carrierSide: T1CarrierSide | null;
  items: AtypicalRecord[];
  totalColli: number;
  totalWeightKg: number;
  allReleased: boolean;
}

const KK_NST_RE = /^KK-NST-(\d+)/i;

/**
 * Generuje bezkolizyjne ID grupy KK-NST-XXX na podstawie max+1 oraz unikalnego przyrostka przy ewentualnym konflikcie.
 */
export function generateNextT1GroupId(records: readonly AtypicalRecord[]): string {
  let maxNum = 0;
  const existing = new Set<string>();
  for (const r of records) {
    if (!r.groupId) continue;
    const up = r.groupId.trim().toUpperCase();
    existing.add(up);
    const m = up.match(KK_NST_RE);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const base = `KK-NST-${String(maxNum + 1).padStart(3, '0')}`;
  if (!existing.has(base)) return base;
  return `${base}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

export function buildT1Groups(records: readonly AtypicalRecord[]): {
  groups: T1GroupBucket[];
  ungrouped: AtypicalRecord[];
} {
  const byGroup = new Map<string, AtypicalRecord[]>();
  const ungrouped: AtypicalRecord[] = [];

  for (const rec of records) {
    const gid = rec.groupId?.trim().toUpperCase();
    if (!gid) {
      ungrouped.push(rec);
      continue;
    }
    const list = byGroup.get(gid) ?? [];
    list.push(rec);
    byGroup.set(gid, list);
  }

  const groups: T1GroupBucket[] = [];
  for (const [groupId, items] of byGroup.entries()) {
    const carrierSide = items.find((i) => i.carrierSide)?.carrierSide ?? null;
    const totalColli = items.reduce((sum, i) => sum + Math.max(1, i.colliTotal), 0);
    const totalWeightKg = Math.round(items.reduce((sum, i) => sum + (i.weightKg || 0), 0) * 100) / 100;
    const allReleased = items.length > 0 && items.every((i) => i.status === AtypicalStatus.ZWOLNIONE);
    groups.push({ groupId, carrierSide, items, totalColli, totalWeightKg, allReleased });
  }

  groups.sort((a, b) => b.groupId.localeCompare(a.groupId));
  return { groups, ungrouped };
}

export function buildGroupStatusBatchInputs(
  items: readonly AtypicalRecord[],
  targetStatus: AtypicalStatus,
  uid: string,
  operatorName: string,
): AtypicalUpsertInput[] {
  return items.map((rec) => ({
    id: rec.id,
    mrn: rec.mrn,
    awb: rec.awb,
    groupId: rec.groupId,
    carrierSide: rec.carrierSide,
    sender: rec.sender,
    consignee: rec.consignee,
    status: targetStatus,
    deadlineAt: rec.deadlineAt,
    colliTotal: rec.colliTotal,
    weightKg: rec.weightKg,
    notes: rec.notes,
    hasLocalPhoto: rec.hasLocalPhoto,
    localPhotoId: rec.localPhotoId,
    isDemoOrTest: rec.isDemoOrTest,
    updatedByUid: uid,
    operatorName,
  }));
}
