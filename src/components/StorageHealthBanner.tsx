import { useEffect, useState } from 'react';
import { HardDrive, ShieldAlert, X } from 'lucide-react';
import { getLastStorageError, requestPersistentStorage } from '../utils/storageQuota';

export function StorageHealthBanner() {
  const [unpersisted, setUnpersisted] = useState(false);
  const [highUsagePct, setHighUsagePct] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        if (navigator.storage?.persisted) {
          const p = await navigator.storage.persisted();
          if (active && !p) setUnpersisted(true);
        }
        if (navigator.storage?.estimate) {
          const est = await navigator.storage.estimate();
          if (active && est.usage && est.quota && est.quota > 0) {
            const pct = Math.round((est.usage / est.quota) * 100);
            if (pct >= 80) setHighUsagePct(pct);
          }
        }
      } catch {
        // brak wsparcia StorageManager
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, []);

  const lastError = getLastStorageError();
  if (dismissed || (!unpersisted && highUsagePct === null && !lastError)) {
    return null;
  }

  return (
    <div
      role="status"
      className="no-print bg-[#1B1810] border-b border-[#D6983A]/45 px-3 py-2 text-[12px] text-[#F2D399]"
    >
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {lastError || highUsagePct !== null ? (
            <ShieldAlert className="w-4 h-4 text-[#D6983A] shrink-0" aria-hidden="true" />
          ) : (
            <HardDrive className="w-4 h-4 text-[#D6983A] shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {lastError
              ? `Ostrzeżenie zapisu pamięci: ${lastError.message}`
              : highUsagePct !== null
                ? `Pamięć przeglądarki zajęta w ${highUsagePct}% — wykonaj kopię lub wyczyść stare zdjęcia.`
                : 'Pamięć offline przeglądarki nie jest jeszcze utrwalona (Persistent Storage).'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {unpersisted && (
            <button
              type="button"
              onClick={() =>
                void requestPersistentStorage().then((ok) => {
                  if (ok) setUnpersisted(false);
                })
              }
              className="min-h-[30px] px-2.5 rounded-lg bg-[#D6983A] text-[#0B0E12] text-[11px] font-bold"
            >
              Utrwal pamięć
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Ukryj ostrzeżenie pamięci"
            className="min-h-[30px] min-w-[30px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
