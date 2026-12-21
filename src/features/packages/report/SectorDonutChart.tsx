import { useEffect, useRef } from 'react';
import {
  ArcElement,
  Chart,
  DoughnutController,
  Legend,
  Tooltip,
} from 'chart.js';
import {
  ALL_SECTORS,
  PackageSector,
  SECTOR_LABELS,
  type PackageRecord,
} from '../../../types/packages';

Chart.register(DoughnutController, ArcElement, Tooltip, Legend);

interface SectorDonutChartProps {
  packages?: readonly PackageRecord[];
  bySector?: Record<PackageSector, number>;
}

const SECTOR_COLORS: Record<PackageSector, string> = {
  [PackageSector.PATON]: '#6B9EC8',
  [PackageSector.B25]: '#3BB273',
  [PackageSector.B10]: '#D6983A',
  [PackageSector.WC]: '#A78BFA',
  [PackageSector.BRAK]: '#8896AA',
};

export function SectorDonutChart({ packages, bySector }: SectorDonutChartProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const counts: Record<PackageSector, number> = {
    [PackageSector.PATON]: 0,
    [PackageSector.B25]: 0,
    [PackageSector.B10]: 0,
    [PackageSector.WC]: 0,
    [PackageSector.BRAK]: 0,
  };

  let total = 0;
  if (bySector) {
    for (const s of ALL_SECTORS) {
      counts[s] = bySector[s] || 0;
      total += counts[s];
    }
  } else if (packages) {
    const realPackages = packages.filter((p) => !p.isDemoOrTest);
    total = realPackages.length;
    for (const p of realPackages) {
      if (p.sector in counts) {
        counts[p.sector]++;
      } else {
        counts[PackageSector.BRAK]++;
      }
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || total === 0) return;

    const dataValues = ALL_SECTORS.map((s) => counts[s]);
    const labels = ALL_SECTORS.map((s) => {
      const c = counts[s];
      const pct = total > 0 ? Math.round((c / total) * 100) : 0;
      return `${SECTOR_LABELS[s]}: ${c} (${pct}%)`;
    });

    const chart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels,
        datasets: [
          {
            data: dataValues,
            backgroundColor: ALL_SECTORS.map((s) => SECTOR_COLORS[s]),
            borderColor: '#141920',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        layout: {
          padding: 4,
        },
        plugins: {
          legend: {
            position: 'bottom',
            labels: {
              color: '#97A3B4',
              boxWidth: 10,
              padding: 8,
              font: {
                size: 11,
              },
            },
          },
          tooltip: {
            backgroundColor: '#1B222C',
            borderColor: '#313E50',
            borderWidth: 1,
            titleColor: '#E3E8EF',
            bodyColor: '#97A3B4',
            padding: 8,
            callbacks: {
              label: (item) => {
                const val = Number(item.raw) || 0;
                const pct = total > 0 ? Math.round((val / total) * 100) : 0;
                return ` ${val} szt. (${pct}%)`;
              },
            },
          },
        },
      },
    });

    return () => {
      chart.destroy();
    };
  }, [total, counts[PackageSector.PATON], counts[PackageSector.B25], counts[PackageSector.B10], counts[PackageSector.WC], counts[PackageSector.BRAK]]);

  if (total === 0) {
    return (
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3 text-center">
        <h3 className="text-[12px] font-semibold text-[#97A3B4] mb-2">Rozkład sektorów (donut)</h3>
        <div className="h-56 flex flex-col items-center justify-center text-[#8896AA] text-[12px] space-y-1">
          <p className="font-semibold text-[#E3E8EF]">Brak paczek w bieżącym filtrze</p>
          <p>Wykres pojawi się po zeskanowaniu lub zaimportowaniu przesyłek.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-[12px] font-semibold text-[#97A3B4]">Rozkład sektorów (donut)</h3>
        <span className="text-[11px] font-mono text-[#8896AA] tabular-nums">
          Razem: {total}
        </span>
      </div>
      <div className="relative h-56">
        <canvas ref={canvasRef} aria-label="Wykres kołowy rozkładu sektorów" />
      </div>
    </section>
  );
}
