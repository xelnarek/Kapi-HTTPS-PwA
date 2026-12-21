import { useEffect, useRef } from 'react';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  ArcElement,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js';
import {
  ALL_SECTORS,
  CARRIER_LABELS,
  PACKAGE_CARRIERS,
  PACKAGE_STATUSES,
  PackageSector,
  STATUS_LABELS,
} from '../../../types/packages';
import { SectorDonutChart } from './SectorDonutChart';
import type { ReportSummary } from './reportAnalytics';

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  DoughnutController,
  ArcElement,
  Tooltip,
  Legend,
);

interface ReportChartsProps {
  summary: ReportSummary;
}

const CHART_TOOLTIP = {
  backgroundColor: '#1B222C',
  borderColor: '#313E50',
  borderWidth: 1,
  titleColor: '#E3E8EF',
  bodyColor: '#97A3B4',
  padding: 10,
};

const SHORT_SECTOR_LABELS: Record<PackageSector, string> = {
  [PackageSector.PATON]: 'PATON',
  [PackageSector.B25]: 'B25',
  [PackageSector.B10]: 'B10',
  [PackageSector.WC]: 'WC',
  [PackageSector.BRAK]: 'BRAK',
};

export function ReportCharts({ summary }: ReportChartsProps) {
  const sectorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const carrierCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = sectorCanvasRef.current;
    if (!canvas) return;
    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: ALL_SECTORS.map((s) => SHORT_SECTOR_LABELS[s]),
        datasets: [
          {
            label: 'Wpisy',
            data: ALL_SECTORS.map((s) => summary.bySector[s]),
            backgroundColor: '#6B9EC8',
            borderRadius: 6,
            maxBarThickness: 36,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { bottom: 6, left: 2, right: 2 } },
        plugins: {
          legend: { display: false },
          tooltip: CHART_TOOLTIP,
        },
        scales: {
          x: {
            display: true,
            ticks: { color: '#8896AA', autoSkip: false, maxRotation: 0, font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#8896AA', precision: 0, font: { size: 11 } },
            grid: { color: '#26303D' },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [summary]);

  useEffect(() => {
    const canvas = statusCanvasRef.current;
    if (!canvas) return;
    const chart = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: PACKAGE_STATUSES.map((s) => STATUS_LABELS[s]),
        datasets: [
          {
            data: PACKAGE_STATUSES.map((s) => summary.byStatus[s]),
            backgroundColor: ['#D6983A', '#6B9EC8', '#3BB273'],
            borderColor: '#141920',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { bottom: 4 } },
        cutout: '62%',
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: '#97A3B4', boxWidth: 10, font: { size: 11 } },
          },
          tooltip: CHART_TOOLTIP,
        },
      },
    });
    return () => chart.destroy();
  }, [summary]);

  useEffect(() => {
    const canvas = carrierCanvasRef.current;
    if (!canvas) return;
    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: PACKAGE_CARRIERS.map((c) => CARRIER_LABELS[c]),
        datasets: [
          {
            label: 'Wpisy',
            data: PACKAGE_CARRIERS.map((c) => summary.byCarrier[c]),
            backgroundColor: ['#D6983A', '#6B9EC8', '#E06C6C', '#4E8F6B', '#9D8CE0', '#8896AA'],
            borderRadius: 6,
            maxBarThickness: 36,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { bottom: 6, left: 2, right: 2 } },
        plugins: {
          legend: { display: false },
          tooltip: CHART_TOOLTIP,
        },
        scales: {
          x: {
            display: true,
            ticks: { color: '#8896AA', autoSkip: false, maxRotation: 0, font: { size: 11 } },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: '#8896AA', precision: 0, font: { size: 11 } },
            grid: { color: '#26303D' },
          },
        },
      },
    });
    return () => chart.destroy();
  }, [summary]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
        <h3 className="text-[12px] font-semibold text-[#97A3B4] mb-2">Rozkład sektorów (słupki)</h3>
        <div className="relative h-56">
          <canvas ref={sectorCanvasRef} aria-label="Wykres liczby wpisów w sektorach" />
        </div>
      </section>

      <SectorDonutChart bySector={summary.bySector} />

      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
        <h3 className="text-[12px] font-semibold text-[#97A3B4] mb-2">Statusy przesyłek</h3>
        <div className="relative h-56">
          <canvas ref={statusCanvasRef} aria-label="Wykres statusów przesyłek" />
        </div>
      </section>

      <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3">
        <h3 className="text-[12px] font-semibold text-[#97A3B4] mb-2">Przewoźnicy</h3>
        <div className="relative h-56">
          <canvas ref={carrierCanvasRef} aria-label="Wykres liczby wpisów wg przewoźnika" />
        </div>
      </section>
    </div>
  );
}
