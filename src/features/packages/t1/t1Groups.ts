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

/**
 * Generator ID grupy T1 zgodny z APK v10: KK-NST-<YYYYMMDD>-<8 zn. UUID>.
 */
export function generateT1UuidGroupId(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  let hex = '';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    hex = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  } else {
    hex = Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0').toUpperCase();
  }
  return `KK-NST-${y}${m}${day}-${hex}`;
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
