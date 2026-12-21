import { CARRIER_LABELS, SECTOR_LABELS, STATUS_LABELS, type PackageRecord } from '../../../types/packages';
import { WarehouseFormatters } from '../../../utils/formatters';
import type { ReportSummary } from './reportAnalytics';

interface ReportPrintViewProps {
  packages: PackageRecord[];
  summary: ReportSummary;
  dateRangeLabel: string;
}

/**
 * Pure declarative JSX print view (zero innerHTML, zero min-w-[660px], zero zoom:1).
 * Visible exclusively in @media print with repeating thead and full Polish diacritics.
 */
export function ReportPrintView({ packages, summary, dateRangeLabel }: ReportPrintViewProps) {
  return (
    <div className="print-only">
      <h1 style={{ fontSize: '15pt', fontWeight: 700, marginBottom: '4pt' }}>
        KapiKluska WMS — Raport Paczek
      </h1>
      <p style={{ fontSize: '9pt', marginBottom: '10pt' }}>
        Zakres: {dateRangeLabel} · Wygenerowano: {new Date().toLocaleString('pl-PL')} ·
        Wpisy: {summary.totalEntries} · Liczba opakowań: {summary.totalColli} ·
        Waga łączna: {WarehouseFormatters.formatWeightKg(summary.totalWeightKg)}
      </p>

      <table className="print-table">
        <thead>
          <tr>
            <th style={{ width: '24%' }}>AWB</th>
            <th style={{ width: '11%' }}>Przewoźnik</th>
            <th style={{ width: '12%' }}>Sektor</th>
            <th style={{ width: '14%' }}>Status</th>
            <th style={{ width: '11%' }}>Opakowania</th>
            <th style={{ width: '10%' }}>Waga</th>
            <th style={{ width: '18%' }}>Uwagi</th>
          </tr>
        </thead>
        <tbody>
          {packages.map((pkg) => (
            <tr key={pkg.id}>
              <td style={{ fontFamily: 'var(--font-mono)' }}>{pkg.awb}</td>
              <td>{CARRIER_LABELS[pkg.carrier]}</td>
              <td>{SECTOR_LABELS[pkg.sector]}</td>
              <td>{STATUS_LABELS[pkg.status]}</td>
              <td>{pkg.colliScanned}/{pkg.colliTotal}</td>
              <td>{pkg.weightKg > 0 ? WarehouseFormatters.formatWeightKg(pkg.weightKg) : '—'}</td>
              <td>{pkg.notes || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
