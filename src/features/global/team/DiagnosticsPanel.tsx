import { useEffect, useState } from 'react';
import { AlertTriangle, Database, HardDrive, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import { isFirebaseConfigured } from '../../../config/env';
import { kapiDb } from '../../../db/kapiDb';

interface DiagnosticsSnapshot {
  dexieVersion: number;
  tableCounts: Record<string, number>;
  photoCounts: { LOCAL_ONLY: number; PENDING: number; SYNCED: number; ERROR: number };
  storageUsageMb: string | null;
  storageQuotaMb: string | null;
  persisted: boolean | null;
  swStatus: string;
}

interface DiagnosticsPanelProps {
  repoMode: 'MOCK' | 'FIREBASE';
  pendingOutboxCount: number;
  deadLetterCount: number;
  zebraOnline: boolean;
  zebraQueuedCount: number;
  updateAvailable: boolean;
  onOpenDeadLetters: () => void;
  onCheckSwUpdate: () => void;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const APP_VERSION = '1.0.0-k3b';

export function DiagnosticsPanel({
  repoMode,
  pendingOutboxCount,
  deadLetterCount,
  zebraOnline,
  zebraQueuedCount,
  updateAvailable,
  onOpenDeadLetters,
  onCheckSwUpdate,
  onToast,
}: DiagnosticsPanelProps) {
  const [snap, setSnap] = useState<DiagnosticsSnapshot | null>(null);
  const [requestingPersist, setRequestingPersist] = useState(false);

  const loadDiagnostics = async () => {
    const [
      packages,
      atypicalRecords,
      gateDeliveries,
      gateUnits,
      gateDispatches,
      gateDrivers,
      localPhotos,
      syncOutbox,
      auditLogs,
      gateAudit,
    ] = await Promise.all([
      kapiDb.packages.count(),
      kapiDb.atypicalRecords.count(),
      kapiDb.gateDeliveries.count(),
      kapiDb.gateUnits.count(),
      kapiDb.gateDispatches.count(),
      kapiDb.gateDrivers.count(),
      kapiDb.localPhotos.toArray(),
      kapiDb.syncOutbox.count(),
      kapiDb.auditLogs.count(),
      kapiDb.gateAudit.count(),
    ]);

    const photoCounts = { LOCAL_ONLY: 0, PENDING: 0, SYNCED: 0, ERROR: 0 };
    for (const p of localPhotos) {
      if (p.syncStatus in photoCounts) photoCounts[p.syncStatus]++;
    }

    let storageUsageMb: string | null = null;
    let storageQuotaMb: string | null = null;
    let persisted: boolean | null = null;

    if (typeof navigator !== 'undefined' && navigator.storage) {
      try {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number') storageUsageMb = (est.usage / (1024 * 1024)).toFixed(2);
        if (typeof est.quota === 'number') storageQuotaMb = (est.quota / (1024 * 1024)).toFixed(0);
      } catch {
        // ignore
      }
      try {
        if (typeof navigator.storage.persisted === 'function') {
          persisted = await navigator.storage.persisted();
        }
      } catch {
        persisted = null;
      }
    }

    let swStatus = 'Niedostępny';
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
      swStatus = reg?.active ? 'Aktywny' : reg ? 'Instalowanie' : 'Nie zarejestrowano';
    }

    setSnap({
      dexieVersion: kapiDb.verno,
      tableCounts: {
        packages,
        atypicalRecords,
        gateDeliveries,
        gateUnits,
        gateDispatches,
        gateDrivers,
        localPhotos: localPhotos.length,
        syncOutbox,
        auditLogs,
        gateAudit,
      },
      photoCounts,
      storageUsageMb,
      storageQuotaMb,
      persisted,
      swStatus,
    });
  };

  useEffect(() => {
    void loadDiagnostics();
  }, []);

  const handleRequestPersist = async () => {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      onToast('Przeglądarka nie obsługuje żądania trwałej pamięci (storage.persist).', 'warning');
      return;
    }
    setRequestingPersist(true);
    try {
      const granted = await navigator.storage.persist();
      onToast(
        granted ? 'Przyznano trwałą pamięć urządzenia.' : 'Przeglądarka nie przyznała trwałej pamięci.',
        granted ? 'info' : 'warning',
      );
      await loadDiagnostics();
    } finally {
      setRequestingPersist(false);
    }
  };

  const secureCtx = typeof window !== 'undefined' ? window.isSecureContext : false;

  return (
    <div className="space-y-3">
      {/* Środowisko (ZERO PII: brak email, uid, tokenów) */}
      <section className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
          <ShieldCheck className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>Środowisko i wersja</span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px] tabular-nums">
          <dt className="text-[#8896AA]">Wersja buildu</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{APP_VERSION}</dd>
          <dt className="text-[#8896AA]">Tryb repozytorium</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{repoMode === 'MOCK' ? 'MOCK' : 'LIVE'}</dd>
          <dt className="text-[#8896AA]">isFirebaseConfigured</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{String(isFirebaseConfigured())}</dd>
          <dt className="text-[#8896AA]">Schemat Dexie</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">v{snap?.dexieVersion ?? 4}</dd>
          <dt className="text-[#8896AA]">isSecureContext</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{String(secureCtx)}</dd>
        </dl>
      </section>

      {/* Kolejka synchronizacji i zdjęcia */}
      <section className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
          <Database className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>Kolejka syncOutbox i localPhotos</span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px] tabular-nums">
          <dt className="text-[#8896AA]">Oczekujące w outbox</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{pendingOutboxCount}</dd>
          <dt className="text-[#8896AA]">DEAD_LETTER</dt>
          <dd className={`font-mono text-right ${deadLetterCount > 0 ? 'text-[#E06C6C]' : 'text-[#3BB273]'}`}>
            {deadLetterCount}
          </dd>
          <dt className="text-[#8896AA]">Zdjęcia LOCAL_ONLY</dt>
          <dd className="text-[#97A3B4] font-mono text-right">{snap?.photoCounts.LOCAL_ONLY ?? 0}</dd>
          <dt className="text-[#8896AA]">Zdjęcia PENDING</dt>
          <dd className="text-[#D6983A] font-mono text-right">{snap?.photoCounts.PENDING ?? 0}</dd>
          <dt className="text-[#8896AA]">Zdjęcia ERROR</dt>
          <dd className="text-[#E06C6C] font-mono text-right">{snap?.photoCounts.ERROR ?? 0}</dd>
        </dl>
        <button
          type="button"
          onClick={onOpenDeadLetters}
          className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-[#D6983A]" aria-hidden="true" />
          <span>Otwórz DeadLetterDialog ({deadLetterCount})</span>
        </button>
      </section>

      {/* Pamięć Dexie i quota */}
      <section className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
          <HardDrive className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>Pamięć urządzenia i tabele Dexie</span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12px] tabular-nums">
          <dt className="text-[#8896AA]">Użycie / Limit</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">
            {snap?.storageUsageMb && snap?.storageQuotaMb
              ? `${snap.storageUsageMb} / ${snap.storageQuotaMb} MB`
              : 'Brak danych'}
          </dd>
          <dt className="text-[#8896AA]">Trwała pamięć (persisted)</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">
            {snap?.persisted === null ? 'Nieobsługiwane' : snap?.persisted ? 'Tak' : 'Nie'}
          </dd>
          {snap &&
            Object.entries(snap.tableCounts).map(([name, count]) => (
              <div key={name} className="contents">
                <dt className="text-[#8896AA] font-mono text-[11px]">{name}</dt>
                <dd className="text-[#E3E8EF] font-mono text-[11px] text-right">{count}</dd>
              </div>
            ))}
        </dl>
        <button
          type="button"
          disabled={requestingPersist}
          onClick={() => void handleRequestPersist()}
          className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] disabled:opacity-50"
        >
          Poproś o trwałą pamięć
        </button>
      </section>

      {/* PWA i Zebra */}
      <section className="rounded-2xl bg-[#141920] border border-[#26303D] p-3.5 space-y-2.5">
        <div className="flex items-center gap-2 text-[13px] font-semibold text-[#E3E8EF]">
          <Printer className="w-4 h-4 text-[#6B9EC8]" aria-hidden="true" />
          <span>Service Worker i mostek Zebra LAN</span>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[12px] tabular-nums">
          <dt className="text-[#8896AA]">Service Worker</dt>
          <dd className="text-[#E3E8EF] font-mono text-right">{snap?.swStatus ?? 'Sprawdzam...'}</dd>
          <dt className="text-[#8896AA]">Mostek Zebra LAN</dt>
          <dd className={`font-mono text-right ${zebraOnline ? 'text-[#3BB273]' : 'text-[#97A3B4]'}`}>
            {zebraOnline ? 'Online' : 'Offline'} (kolejka: {zebraQueuedCount})
          </dd>
        </dl>
        <button
          type="button"
          onClick={onCheckSwUpdate}
          className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{updateAvailable ? 'Zainstaluj aktualizację PWA' : 'Sprawdź aktualizację PWA'}</span>
        </button>
        <p className="text-[11px] text-[#8896AA] leading-relaxed">
          RODO TTL (Firestore Timestamp, plan Blaze) nie usuwa plików ze Storage — stosuj Cloud
          Function onDocumentDeleted (walidacja regexu storagePath + ignorowanie object-not-found)
          albo GCS Lifecycle na customTime po zamknięciu sprawy (nie ślepy Age 90 dni). Hosting
          HTTPS i CSP blokują http:// LAN (Mixed Content) — na produkcji używaj mostka HTTPS lub
          eksportu .zpl.
        </p>
      </section>
    </div>
  );
}
