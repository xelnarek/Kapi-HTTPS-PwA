import { useMemo } from 'react';
import {
  ACTIVE_SECTORS,
  CARRIER_LABELS,
  PackageCarrier,
  PackageSector,
  PackageStatus,
  type PackageRecord,
} from '../../types/packages';

interface DatabaseFilterBarProps {
  baseRecords: readonly PackageRecord[];
  viewTab: 'TO_SORT' | 'ISSUED_HISTORY';
  carrierFilter: PackageCarrier | 'ALL';
  sectorFilter: PackageSector | 'ALL';
  statusFilter: PackageStatus | 'ALL';
  onChangeCarrier: (c: PackageCarrier | 'ALL') => void;
  onChangeSector: (s: PackageSector | 'ALL') => void;
  onChangeStatus: (st: PackageStatus | 'ALL') => void;
}

const CARRIER_DOT: Record<PackageCarrier, string> = {
  [PackageCarrier.DHL]: 'bg-[#D6983A]',
  [PackageCarrier.FEDEX]: 'bg-[#9E8EE8]',
  [PackageCarrier.DPD]: 'bg-[#E06C6C]',
  [PackageCarrier.GLS]: 'bg-[#3BB273]',
  [PackageCarrier.INPOST]: 'bg-[#E8B86B]',
  [PackageCarrier.INNE]: 'bg-[#6B9EC8]',
};

const SECTOR_DOT: Record<PackageSector, string> = {
  [PackageSector.PATON]: 'bg-[#3BB273]',
  [PackageSector.B25]: 'bg-[#6B9EC8]',
  [PackageSector.B10]: 'bg-[#9E8EE8]',
  [PackageSector.WC]: 'bg-[#E06C6C]',
  [PackageSector.BRAK]: 'bg-[#8896AA]',
};

export function DatabaseFilterBar({
  baseRecords,
  viewTab,
  carrierFilter,
  sectorFilter,
  statusFilter,
  onChangeCarrier,
  onChangeSector,
  onChangeStatus,
}: DatabaseFilterBarProps) {
  const counts = useMemo(() => {
    const carrierMap: Record<PackageCarrier, number> = {
      [PackageCarrier.DHL]: 0,
      [PackageCarrier.FEDEX]: 0,
      [PackageCarrier.DPD]: 0,
      [PackageCarrier.GLS]: 0,
      [PackageCarrier.INPOST]: 0,
      [PackageCarrier.INNE]: 0,
    };
    const sectorMap: Record<PackageSector, number> = {
      [PackageSector.PATON]: 0,
      [PackageSector.B25]: 0,
      [PackageSector.B10]: 0,
      [PackageSector.WC]: 0,
      [PackageSector.BRAK]: 0,
    };
    let zostaje = 0;
    let oczekiwanie = 0;

    for (const r of baseRecords) {
      carrierMap[r.carrier] = (carrierMap[r.carrier] ?? 0) + 1;
      sectorMap[r.sector] = (sectorMap[r.sector] ?? 0) + 1;
      if (r.status === PackageStatus.ZOSTAJE) zostaje += 1;
      if (r.status === PackageStatus.OCZEKIWANIE) oczekiwanie += 1;
    }

    return { total: baseRecords.length, carrierMap, sectorMap, zostaje, oczekiwanie };
  }, [baseRecords]);

  const carrierList = useMemo(() => {
    const core = [PackageCarrier.DHL, PackageCarrier.FEDEX];
    const extras = [PackageCarrier.DPD, PackageCarrier.GLS, PackageCarrier.INPOST].filter(
      (c) => counts.carrierMap[c] > 0 || carrierFilter === c,
    );
    return [...core, ...extras, PackageCarrier.INNE];
  }, [counts.carrierMap, carrierFilter]);

  const chipClass = (active: boolean) =>
    `min-h-[38px] px-2.5 rounded-xl border text-[11px] font-bold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
      active
        ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
        : 'bg-[#141920] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
    }`;

  const pillCount = (n: number) => (
    <span className="px-1.5 py-0.5 rounded-md bg-[#1F2733] text-[10px] font-mono text-[#CBD5E1] tabular-nums">
      {n}
    </span>
  );

  const isAllActive = carrierFilter === 'ALL' && sectorFilter === 'ALL' && statusFilter === 'ALL';

  return (
    <div className="space-y-1.5" role="region" aria-label="Filtry bazy paczek">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            onChangeCarrier('ALL');
            onChangeSector('ALL');
            onChangeStatus('ALL');
          }}
          aria-pressed={isAllActive}
          className={chipClass(isAllActive)}
        >
          <span>WSZYSTKIE</span>
          {pillCount(counts.total)}
        </button>

        {carrierList.map((c) => {
          const active = carrierFilter === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => onChangeCarrier(active ? 'ALL' : c)}
              aria-pressed={active}
              className={chipClass(active)}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${CARRIER_DOT[c]}`} aria-hidden="true" />
              <span>{CARRIER_LABELS[c].toUpperCase()}</span>
              {pillCount(counts.carrierMap[c])}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {ACTIVE_SECTORS.map((sec) => {
          const active = sectorFilter === sec;
          return (
            <button
              key={sec}
              type="button"
              onClick={() => onChangeSector(active ? 'ALL' : sec)}
              aria-pressed={active}
              className={chipClass(active)}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${SECTOR_DOT[sec]}`} aria-hidden="true" />
              <span>{sec}</span>
              {pillCount(counts.sectorMap[sec])}
            </button>
          );
        })}
      </div>

      {viewTab === 'TO_SORT' && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChangeStatus(
                statusFilter === PackageStatus.ZOSTAJE ? 'ALL' : PackageStatus.ZOSTAJE,
              )
            }
            aria-pressed={statusFilter === PackageStatus.ZOSTAJE}
            className={chipClass(statusFilter === PackageStatus.ZOSTAJE)}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#3BB273]" aria-hidden="true" />
            <span>ZOSTAJE</span>
            {pillCount(counts.zostaje)}
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeStatus(
                statusFilter === PackageStatus.OCZEKIWANIE ? 'ALL' : PackageStatus.OCZEKIWANIE,
              )
            }
            aria-pressed={statusFilter === PackageStatus.OCZEKIWANIE}
            className={chipClass(statusFilter === PackageStatus.OCZEKIWANIE)}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#D6983A]" aria-hidden="true" />
            <span>OCZEKIWANIE</span>
            {pillCount(counts.oczekiwanie)}
          </button>
        </div>
      )}
    </div>
  );
}
