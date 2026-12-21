import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express, { type Express, type Router } from 'express';
import { UserRole } from '../src/config/roles';
import { type AuthedRequest, checkTrustedOrigin, requireFirebaseAuth } from './authMiddleware';
import { getImapConfigFromEnv, getSmtpConfigFromEnv } from './mailService';
import { isOcrProxyConfigured } from './ocrService';
import { getZebraPrinterTarget } from './zebraBridge';

export interface TowerSnapshotData {
  updatedAt: number;
  updatedByUid: string;
  packagesCount: number;
  atypicalCount: number;
  deliveriesCount: number;
  unitsCount: number;
  dispatchesCount: number;
  pendingOutboxCount: number;
  deadLetterCount: number;
}

export interface TowerAuditEvent {
  id: string;
  at: number;
  actorUid: string;
  actorRole: string;
  action: string;
}

let latestSnapshot: TowerSnapshotData | null = null;
const towerEvents: TowerAuditEvent[] = [];

function recordTowerEvent(actorUid: string, actorRole: string, action: string): void {
  towerEvents.unshift({
    id: `tw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    actorUid,
    actorRole,
    action,
  });
  if (towerEvents.length > 100) towerEvents.length = 100;
}

export function createControlTowerRouter(): Router {
  const router = express.Router();

  router.use((req, res, next) => {
    if (!checkTrustedOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Niedozwolony Origin dla Control Tower.' });
      return;
    }
    const origin = req.header('origin');
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    next();
  });

  // Minimalny publiczny status żywotności (zero danych operacyjnych i PII)
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'KapiKluska Control Tower',
      port: Number(process.env.CONTROL_TOWER_PORT || 8080),
      uptimeSec: Math.round(process.uptime()),
    });
  });

  // Status podsystemów (wymaga logowania WMS)
  router.get('/status', requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE]), (req: AuthedRequest, res) => {
    const imap = getImapConfigFromEnv();
    const smtp = getSmtpConfigFromEnv();
    const zebra = getZebraPrinterTarget();
    recordTowerEvent(req.authUser!.uid, req.authUser!.role, 'TOWER_STATUS_READ');
    res.json({
      ok: true,
      role: req.authUser!.role,
      subsystems: {
        ocrConfigured: isOcrProxyConfigured(),
        imapConfigured: Boolean(imap),
        smtpConfigured: Boolean(smtp),
        zebraConfigured: Boolean(zebra),
        zebraTarget: zebra ? `${zebra.host}:${zebra.port}` : null,
      },
      snapshot: latestSnapshot,
    });
  });

  // Odbiór telemetrii z terminali magazynowych (WAREHOUSE+)
  router.post('/telemetry', requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE, UserRole.WAREHOUSE]), (req: AuthedRequest, res) => {
    const body = (req.body ?? {}) as Partial<TowerSnapshotData>;
    latestSnapshot = {
      updatedAt: Date.now(),
      updatedByUid: req.authUser!.uid,
      packagesCount: Math.max(0, Math.round(Number(body.packagesCount ?? 0))),
      atypicalCount: Math.max(0, Math.round(Number(body.atypicalCount ?? 0))),
      deliveriesCount: Math.max(0, Math.round(Number(body.deliveriesCount ?? 0))),
      unitsCount: Math.max(0, Math.round(Number(body.unitsCount ?? 0))),
      dispatchesCount: Math.max(0, Math.round(Number(body.dispatchesCount ?? 0))),
      pendingOutboxCount: Math.max(0, Math.round(Number(body.pendingOutboxCount ?? 0))),
      deadLetterCount: Math.max(0, Math.round(Number(body.deadLetterCount ?? 0))),
    };
    recordTowerEvent(req.authUser!.uid, req.authUser!.role, 'TOWER_TELEMETRY_PUSH');
    res.json({ ok: true, updatedAt: latestSnapshot.updatedAt });
  });

  // Logi i audyt (wyłącznie MANAGER / ADMIN)
  router.get('/logs', requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER]), (req: AuthedRequest, res) => {
    recordTowerEvent(req.authUser!.uid, req.authUser!.role, 'TOWER_LOGS_READ');
    res.json({ ok: true, events: towerEvents.slice(0, 50) });
  });

  // Eksport migawki (OFFICE / MANAGER / ADMIN)
  router.get('/export', requireFirebaseAuth([UserRole.ADMIN, UserRole.MANAGER, UserRole.OFFICE]), (req: AuthedRequest, res) => {
    recordTowerEvent(req.authUser!.uid, req.authUser!.role, 'TOWER_EXPORT');
    res.json({
      ok: true,
      exportedAt: Date.now(),
      snapshot: latestSnapshot,
    });
  });

  return router;
}

const TOWER_HTML = `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>KapiKluska WMS — Control Tower (8080)</title>
<style>
  body { background:#0B0E12; color:#E3E8EF; font-family:system-ui,sans-serif; margin:0; padding:24px; }
  .card { max-width:680px; margin:0 auto; background:#141920; border:1px solid #26303D; border-radius:16px; padding:20px; }
  h1 { margin:0 0 8px; font-size:20px; }
  p { color:#97A3B4; font-size:13px; }
  input { width:100%; box-sizing:border-box; padding:10px; border-radius:10px; border:1px solid #313E50; background:#0F1318; color:#E3E8EF; margin:8px 0; }
  button { background:#6B9EC8; color:#0B0E12; font-weight:700; border:none; border-radius:10px; padding:10px 16px; cursor:pointer; }
  pre { background:#0F1318; border:1px solid #26303D; border-radius:10px; padding:12px; overflow:auto; font-size:12px; color:#A8C6DF; }
</style>
</head>
<body>
  <div class="card">
    <h1>Control Tower LAN (Port 8080)</h1>
    <p>Panel administracyjny WMS zabezpieczony weryfikacją Firebase Bearer Token i RBAC.</p>
    <input id="tok" type="password" placeholder="Wklej Firebase ID Token (ADMIN / MANAGER / OFFICE)" />
    <button id="btn">Pobierz status podsystemów</button>
    <pre id="out">Oczekiwanie na autoryzację...</pre>
  </div>
  <script>
    document.getElementById('btn').addEventListener('click', async () => {
      const token = document.getElementById('tok').value.trim();
      const out = document.getElementById('out');
      const r = await fetch('/api/tower/status', { headers: token ? { Authorization: 'Bearer ' + token } : {} });
      out.textContent = JSON.stringify(await r.json(), null, 2);
    });
  </script>
</body>
</html>`;

export function createControlTowerApp(): Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/tower', createControlTowerRouter());
  app.get('/', (_req, res) => {
    res.type('html').send(TOWER_HTML);
  });
  return app;
}

const isEntry =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isEntry) {
  const port = Number(process.env.CONTROL_TOWER_PORT || 8080);
  const app = createControlTowerApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`[ControlTower] Serwer LAN działa na porcie ${port}`);
  });
}
