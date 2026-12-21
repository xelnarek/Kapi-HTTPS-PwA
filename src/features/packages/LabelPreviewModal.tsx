import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import {
  CARRIER_LABELS,
  SECTOR_LABELS,
  type PackageRecord,
} from '../../types/packages';
import { renderBarcode1D, renderBarcode2D } from '../../utils/barcodeRender';
import { WarehouseFormatters } from '../../utils/formatters';

interface LabelPreviewModalProps {
  record: PackageRecord | null;
  onClose: () => void;
}

export function LabelPreviewModal({ record, onClose }: LabelPreviewModalProps) {
  const canvas1dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!record) return;
    if (canvas1dRef.current) {
      try {
        renderBarcode1D(canvas1dRef.current, record.awb);
      } catch {
        // ignore invalid 1D char edge case
      }
    }
    if (canvas2dRef.current) {
      void renderBarcode2D(canvas2dRef.current, record.awb, 'qrcode');
    }
  }, [record]);

  if (!record) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0E12]/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Podgląd etykiety termicznej"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#1B222C] border border-[#313E50] p-4 shadow-2xl space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#E3E8EF]">
            Podgląd etykiety termicznej
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            aria-label="Zamknij podgląd"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Jedyny dopuszczony biały podgląd wydruku etykiety i kodu */}
        <div className="rounded-xl bg-[#FFFFFF] p-4 text-[#0B0E12] flex flex-col items-center gap-2">
          <div className="w-full flex items-center justify-between text-[12px] font-bold">
            <span>{CARRIER_LABELS[record.carrier]}</span>
            <span>{SECTOR_LABELS[record.sector]}</span>
          </div>
          <canvas ref={canvas1dRef} className="max-w-full" />
          <div className="flex items-center gap-3 w-full pt-1 border-t border-[#CBD5E1]">
            <canvas ref={canvas2dRef} className="w-20 h-20 shrink-0" />
            <div className="text-[12px] space-y-0.5 tabular-nums">
              <div className="font-bold">
                {WarehouseFormatters.formatPackagingCount(record.colliScanned, record.colliTotal)}
              </div>
              <div>Waga: {WarehouseFormatters.formatWeightOrDash(record.weightKg)}</div>
            </div>
          </div>
        </div>

        <p className="text-[12px] text-[#97A3B4] leading-relaxed">
          Gotowy podgląd kodów 1D (Code128) i 2D (QR). Do druku na Zebrze użyj panelu Zebra (ZPL II / mostek LAN).
        </p>
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
        >
          Zamknij
        </button>
      </div>
    </div>
  );
}
