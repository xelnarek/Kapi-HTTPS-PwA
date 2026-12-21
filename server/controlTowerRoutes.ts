import type { Router } from 'express';
import { UserRole } from '../src/config/roles';
import { type AuthedRequest, requireFirebaseAuth } from './authMiddleware';
import {
  type ControlTowerStore,
  exportTowerGateCsv,
  queryTowerPackages,
  recordTowerAudit,
  sanitizeCarrier,
  sanitizeSector,
  sanitizeStatus,
  type TowerPackageItem,
} from './controlTowerStore';

const ALL_OPS = [UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE] as const;
const OFFICE_UP = [UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE] as const;
const LEAD_UP = [UserRole.ADMIN, UserRole.MANAGER] as const;

function upsertPkg(store: ControlTowerStore, raw: Record<string, unknown>, actorUid: string): TowerPackageItem | null {
  const awb = typeof raw.awb === 'string' ? raw.awb.trim().toUpperCase() : '';
  if (awb.length < 4 || awb.length > 48) return null;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `pkg-${awb}`;
  const prev = store.packages.get(id);
  const now = Date.now();
  const next: TowerPackageItem = {
    id,
    awb,
    carrier: sanitizeCarrier(raw.carrier ?? prev?.carrier),
    sector: sanitizeSector(raw.sector ?? prev?.sector),
    status: sanitizeStatus(raw.status ?? prev?.status),
    colliTotal: Math.max(1, Math.round(Number(raw.colliTotal ?? prev?.colliTotal ?? 1))),
    weightKg: Math.max(0, Math.round(Number(raw.weightKg ?? prev?.weightKg ?? 0) * 100) / 100),
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 200) : (prev?.notes ?? ''),
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
    updatedByUid: actorUid,
  };
  store.packages.set(id, next);
  return next;
}

export function mountControlTowerOperationalRoutes(router: Router, store: ControlTowerStore): void {
  router.get('/packages', requireFirebaseAuth([...ALL_OPS]), (req, res) => {
    const page = queryTowerPackages(store, {
      sector: typeof req.query.sector === 'string' ? req.query.sector : undefined,
      carrier: typeof req.query.carrier === 'string' ? req.query.carrier : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
      offset: req.query.offset ? Number(req.query.offset) : undefined,
    });
    res.json({ ok: true, ...page });
  });

  // Dodawanie pozycji do rejestru — zgodne z zasadą BIURO/KIEROWNIK/ADMIN
  router.post('/add', requireFirebaseAuth([...OFFICE_UP]), (req: AuthedRequest, res) => {
    const saved = upsertPkg(store, (req.body ?? {}) as Record<string, unknown>, req.authUser!.uid);
    if (!saved) {
      res.status(400).json({ ok: false, error: 'Wymagane prawidłowe pole awb (4..48 znaków).' });
      return;
    }
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_PKG_ADD', saved.awb);
    res.json({ ok: true, item: saved });
  });

  router.post('/bulk_add', requireFirebaseAuth([...OFFICE_UP]), (req: AuthedRequest, res) => {
    const items = Array.isArray((req.body as { items?: unknown[] })?.items)
      ? (req.body as { items: unknown[] }).items
      : [];
    if (items.length === 0 || items.length > 200) {
      res.status(400).json({ ok: false, error: 'Wymagana tablica items (1..200 rekordów).' });
      return;
    }
    const added: TowerPackageItem[] = [];
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const saved = upsertPkg(store, raw as Record<string, unknown>, req.authUser!.uid);
      if (saved) added.push(saved);
    }
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_PKG_BULK_ADD', `count=${added.length}`);
    res.json({ ok: true, count: added.length, items: added });
  });

  router.post('/update_status', requireFirebaseAuth([...ALL_OPS]), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { id?: string; status?: unknown; sector?: unknown };
    const existing = body.id ? store.packages.get(String(body.id)) : undefined;
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Nie znaleziono przesyłki.' });
      return;
    }
    existing.status = sanitizeStatus(body.status ?? existing.status);
    if (body.sector !== undefined) existing.sector = sanitizeSector(body.sector);
    existing.updatedAt = Date.now();
    existing.updatedByUid = req.authUser!.uid;
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_PKG_STATUS', `${existing.awb}->${existing.status}`);
    res.json({ ok: true, item: existing });
  });

  router.post('/bulk_update', requireFirebaseAuth([...ALL_OPS]), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { ids?: string[]; status?: unknown; sector?: unknown };
    const ids = Array.isArray(body.ids) ? body.ids : [];
    let updated = 0;
    for (const id of ids.slice(0, 200)) {
      const rec = store.packages.get(String(id));
      if (!rec) continue;
      if (body.status !== undefined) rec.status = sanitizeStatus(body.status);
      if (body.sector !== undefined) rec.sector = sanitizeSector(body.sector);
      rec.updatedAt = Date.now();
      rec.updatedByUid = req.authUser!.uid;
      updated++;
    }
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_PKG_BULK_UPDATE', `updated=${updated}`);
    res.json({ ok: true, updated });
  });

  router.post('/delete', requireFirebaseAuth([...LEAD_UP]), (req: AuthedRequest, res) => {
    const id = String((req.body as { id?: string })?.id ?? '');
    const removed = store.packages.delete(id);
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Nie znaleziono przesyłki do usunięcia.' });
      return;
    }
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_PKG_DELETE', id);
    res.json({ ok: true });
  });

  router.post('/bulk_delete', requireFirebaseAuth([...LEAD_UP]), (req: AuthedRequest, res) => {
    const ids = Array.isArray((req.body as { ids?: string[] })?.ids) ? (req.body as { ids: string[] }).ids : [];
    let deleted = 0;
    for (const id of ids.slice(0, 200)) {
      if (store.packages.delete(String(id))) deleted++;
    }
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_PKG_BULK_DELETE', `deleted=${deleted}`);
    res.json({ ok: true, deleted });
  });

  // Gate CFS
  router.get('/gate/state', requireFirebaseAuth([...ALL_OPS]), (_req, res) => {
    res.json({ ok: true, deliveries: Array.from(store.gateDeliveries.values()) });
  });

  router.post('/gate/action', requireFirebaseAuth([...ALL_OPS]), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as {
      id?: string;
      action?: 'SCHEDULE' | 'ARRIVED' | 'LOAD' | 'CLOSE' | 'REOPEN';
      reference?: string;
      alley?: string;
      ramp?: string;
      palletsTotal?: number;
      reason?: string;
    };
    const id = body.id?.trim() || `gate-${Date.now()}`;
    if (body.action === 'SCHEDULE') {
      if (!(OFFICE_UP as readonly UserRole[]).includes(req.authUser!.role)) {
        res.status(403).json({ ok: false, error: 'Tylko BIURO / KIEROWNIK / ADMIN planuje dostawy.' });
        return;
      }
      store.gateDeliveries.set(id, {
        id,
        reference: (body.reference ?? id).slice(0, 48),
        alley: (body.alley ?? 'A1').slice(0, 16),
        ramp: (body.ramp ?? 'R-01').slice(0, 12),
        status: 'SCHEDULED',
        palletsTotal: Math.max(1, Math.round(Number(body.palletsTotal ?? 1))),
        palletsLoaded: 0,
        photoPaths: [],
        updatedAt: Date.now(),
      });
    } else {
      const rec = store.gateDeliveries.get(id);
      if (!rec) {
        res.status(404).json({ ok: false, error: 'Brak wskazanej dostawy Gate.' });
        return;
      }
      if (body.action === 'REOPEN') {
        if (!(LEAD_UP as readonly UserRole[]).includes(req.authUser!.role)) {
          res.status(403).json({ ok: false, error: 'Ponowne otwarcie wyłącznie przez KIEROWNIK/ADMIN.' });
          return;
        }
        if (!body.reason || body.reason.trim().length < 8) {
          res.status(400).json({ ok: false, error: 'Powód ponownego otwarcia wymaga min. 8 znaków.' });
          return;
        }
        rec.status = 'LOADING';
      } else if (body.action === 'ARRIVED') {
        rec.status = 'ARRIVED';
      } else if (body.action === 'LOAD') {
        rec.status = 'LOADING';
        rec.palletsLoaded = Math.min(rec.palletsTotal, rec.palletsLoaded + 1);
      } else if (body.action === 'CLOSE') {
        rec.status = 'CLOSED';
      }
      rec.updatedAt = Date.now();
    }
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, `GATE_${body.action ?? 'UPDATE'}`, id);
    res.json({ ok: true, delivery: store.gateDeliveries.get(id) });
  });

  router.post('/gate/photo', requireFirebaseAuth([...ALL_OPS]), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { id?: string; storagePath?: string };
    const rec = body.id ? store.gateDeliveries.get(body.id) : undefined;
    if (!rec || !body.storagePath) {
      res.status(400).json({ ok: false, error: 'Wymagane prawidłowe id dostawy oraz storagePath.' });
      return;
    }
    rec.photoPaths.push(String(body.storagePath).slice(0, 160));
    rec.updatedAt = Date.now();
    res.json({ ok: true, photoCount: rec.photoPaths.length });
  });

  router.get('/gate/export.csv', requireFirebaseAuth([...OFFICE_UP]), (_req, res) => {
    res.type('text/csv; charset=utf-8').send(exportTowerGateCsv(store));
  });

  // T1/MRN
  router.get('/t1', requireFirebaseAuth([...ALL_OPS]), (_req, res) => {
    res.json({ ok: true, items: Array.from(store.t1Records.values()) });
  });

  router.post('/t1/action', requireFirebaseAuth([...OFFICE_UP]), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as { id?: string; mrn?: string; awb?: string; status?: 'OPEN' | 'CLEARED' | 'BLOCKED' };
    const id = body.id?.trim() || `t1-${Date.now()}`;
    const item = {
      id,
      mrn: String(body.mrn ?? '').slice(0, 32),
      awb: String(body.awb ?? '').slice(0, 48),
      status: body.status ?? 'OPEN',
      updatedAt: Date.now(),
    };
    store.t1Records.set(id, item);
    recordTowerAudit(store, req.authUser!.uid, req.authUser!.role, 'TOWER_T1_ACTION', `${item.mrn}:${item.status}`);
    res.json({ ok: true, item });
  });
}
