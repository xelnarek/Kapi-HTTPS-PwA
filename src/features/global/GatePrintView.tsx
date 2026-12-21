export interface GatePrintColumn {
  label: string;
  widthPercent: number;
}

export interface GatePrintViewProps {
  title: string;
  subtitle: string;
  columns: readonly GatePrintColumn[];
  rows: ReadonlyArray<ReadonlyArray<string>>;
}

/**
 * Deklaratywny widok wydruku dla Gate CFS (zero innerHTML, zero min-w-[660px], zero zoom:1).
 * Widoczny wyłącznie w @media print z powtarzanym thead i pełnymi znakami PL.
 */
export function GatePrintView({ title, subtitle, columns, rows }: GatePrintViewProps) {
  return (
    <div className="print-only">
      <h1 style={{ fontSize: '15pt', fontWeight: 700, marginBottom: '4pt' }}>
        {title}
      </h1>
      <p style={{ fontSize: '9pt', marginBottom: '10pt' }}>
        {subtitle} · Wygenerowano: {new Date().toLocaleString('pl-PL')}
      </p>

      <table className="print-table">
        <thead>
          <tr>
            {columns.map((col, idx) => (
              <th key={idx} style={{ width: `${col.widthPercent}%` }}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rIdx) => (
            <tr key={rIdx}>
              {row.map((cell, cIdx) => (
                <td key={cIdx}>{cell || '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
