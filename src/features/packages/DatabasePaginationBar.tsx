import { useState } from 'react';
import { History } from 'lucide-react';
import { getWmsRepository } from '../../services/repository';
import { PackageStatus, type PackageRecord } from '../../types/packages';

interface DatabasePaginationBarProps {
  viewTab: 'TO_SORT' | 'ISSUED_HISTORY';
  packages: readonly PackageRecord[];
  onNotify: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

export function DatabasePaginationBar({ viewTab, packages, onNotify }: DatabasePaginationBarProps) {
  const [loading, setLoading] = useState(false);

  const handleLoadOlder = async () => {
    setLoading(true);
    try {
      const repo = getWmsRepository();
      if (viewTab === 'ISSUED_HISTORY') {
        const archived = packages.filter((p) => !p.isDemoOrTest && p.status === PackageStatus.WYDANE);
        const oldest = archived.length > 0 ? Math.min(...archived.map((p) => p.updatedAt)) : null;
        const loaded = await repo.loadArchivedPackages(oldest);
        onNotify('info', loaded.length > 0 ? `Dociągnięto ${loaded.length} starszych wydań z chmury.` : 'Brak starszych wydanych paczek.');
      } else if (repo.loadOlderPackages) {
        const nonDemo = packages.filter((p) => !p.isDemoOrTest);
        const oldest = nonDemo.length > 0 ? Math.min(...nonDemo.map((p) => p.updatedAt)) : null;
        const loaded = await repo.loadOlderPackages(oldest);
        onNotify('info', loaded.length > 0 ? `Dociągnięto ${loaded.length} starszych rekordów paczek.` : 'Załadowano już całą historię paczek.');
      }
    } catch {
      onNotify('err', 'Nie udało się pobrać kolejnej strony historii.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="pt-1 flex justify-center">
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleLoadOlder()}
        className="min-h-[40px] px-4 rounded-xl bg-[#141920] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1.5 disabled:opacity-50"
      >
        <History className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>
          {loading
            ? 'Pobieranie kolejnej strony…'
            : viewTab === 'ISSUED_HISTORY'
              ? 'Załaduj starsze z archiwum (wydane)'
              : 'Załaduj starszą historię paczek'}
        </span>
      </button>
    </div>
  );
}
