import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Printer, X } from 'lucide-react';
import { appendGateAudit } from '../../services/gateRepoHelper';
import type { GateDelivery, GateUnit } from '../../types/gate';
import type { LocalPhotoRecord } from '../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../utils/formatters';

interface DamageProtocolPrintViewProps {
  open: boolean;
  onClose: () => void;
  delivery?: GateDelivery;
  damagedUnits: readonly GateUnit[];
  localPhotos: readonly LocalPhotoRecord[];
  actorUid: string;
  mode?: 'MOCK' | 'FIREBASE';
}

export const DamageProtocolPrintView: React.FC<DamageProtocolPrintViewProps> = ({
  open,
  onClose,
  delivery,
  damagedUnits,
  localPhotos,
  actorUid,
  mode = 'MOCK',
}) => {
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [printing, setPrinting] = useState(false);
  const imgRefs = useRef<HTMLImageElement[]>([]);

  useEffect(() => {
    if (!open) {
      setPhotoUrls([]);
      return;
    }

    const deliveryIds = new Set<string>();
    if (delivery) deliveryIds.add(delivery.id);
    for (const u of damagedUnits) {
      deliveryIds.add(u.deliveryId);
      deliveryIds.add(u.id);
    }

    const matching = localPhotos
      .filter((p) => deliveryIds.has(p.ownerId) && p.blob)
      .slice(0, 6);

    const urls = matching.map((p) => URL.createObjectURL(p.blob));
    setPhotoUrls(urls);

    return () => {
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [open, delivery, damagedUnits, localPhotos]);

  if (!open) return null;

  const handlePrintProtocol = async () => {
    setPrinting(true);
    try {
      // Czekaj na decode miniatur z limitem 3s, aby uszkodzone zdjęcie nie zablokowało wydruku
      const decodePromises = imgRefs.current
        .filter((img) => Boolean(img))
        .map((img) =>
          Promise.race([
            typeof img.decode === 'function' ? img.decode().catch(() => undefined) : Promise.resolve(),
            new Promise<void>((res) => setTimeout(res, 3000)),
          ]),
        );
      await Promise.all(decodePromises);

      const targetId = delivery?.id ?? damagedUnits[0]?.deliveryId ?? 'CIR-PROTOCOL';
      await appendGateAudit(
        targetId,
        'PRINT_CIR_PROTOCOL',
        `Wygenerowano protokół C.I.R. (palet: ${damagedUnits.length}, zdjęć: ${photoUrls.length})`,
        actorUid,
        targetId,
        mode,
      );

      window.print();
    } finally {
      setPrinting(false);
    }
  };

  const nowStr = new Intl.DateTimeFormat('pl-PL', {
    timeZone: 'Europe/Warsaw',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date());

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Protokół szkody C.I.R."
        className="no-print fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0E12]/85 backdrop-blur-sm"
      >
        <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl bg-[#1B222C] border border-[#313E50] shadow-2xl text-[#E3E8EF]">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#26303D]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-[#E06C6C]" aria-hidden="true" />
              <div>
                <h2 className="text-[15px] font-bold text-[#E3E8EF]">Protokół szkody C.I.R. (A4)</h2>
                <p className="text-[12px] text-[#8896AA]">
                  {delivery ? delivery.reference : `${damagedUnits.length} palet`} · Zdjęć: {photoUrls.length}/6
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Zamknij protokół C.I.R."
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF]"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3 text-[12px]">
            {delivery?.cirStatus === 'DISCREPANCY' && (
              <div className="rounded-xl bg-[#E06C6C]/10 border border-[#E06C6C]/40 p-3">
                <div className="font-bold text-[#E06C6C]">Niezgodność dostawy {delivery.reference}</div>
                <p className="text-[#E3E8EF] mt-1">{delivery.cirNotes || delivery.blockReason || '—'}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="font-semibold text-[#97A3B4]">Uszkodzone / zablokowane palety ({damagedUnits.length}):</div>
              {damagedUnits.map((u) => (
                <div key={u.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-2.5">
                  <div className="font-mono font-bold text-[#E3E8EF]">{u.unitCode} · {u.location || '—'}</div>
                  <div className="text-[#E06C6C]">{u.damageNote || u.blockReason || 'Blokada / Szkoda'}</div>
                </div>
              ))}
            </div>

            {photoUrls.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {photoUrls.map((url, idx) => (
                  <img
                    key={url}
                    ref={(el) => {
                      if (el) imgRefs.current[idx] = el;
                    }}
                    src={url}
                    alt={`Dokumentacja C.I.R. ${idx + 1}`}
                    className="w-full h-24 object-cover rounded-lg border border-[#26303D]"
                  />
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 p-4 border-t border-[#26303D]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl bg-[#232C38] border border-[#313E50] text-[13px] font-semibold text-[#E3E8EF]"
            >
              Zamknij
            </button>
            <button
              type="button"
              disabled={printing}
              onClick={() => void handlePrintProtocol()}
              className="min-h-[44px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[13px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>{printing ? 'Przygotowanie…' : 'Drukuj protokół C.I.R.'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Wydruk A4 C.I.R. */}
      <div className="print-only space-y-4">
        <div className="border-b border-slate-400 pb-2">
          <h1 style={{ fontSize: '15pt', fontWeight: 700 }}>
            PROTOKÓŁ SZKODY I NIEZGODNOŚCI (C.I.R.) · Gate CFS
          </h1>
          <p style={{ fontSize: '9pt' }}>
            Data sporządzenia: {nowStr} · Dostawa: {delivery?.reference ?? 'Zbiorczy'} · Booking: {delivery?.bookingRef ?? '—'}
          </p>
        </div>

        {delivery?.cirNotes && (
          <div style={{ border: '1px solid #94a3b8', padding: '6pt', fontSize: '9.5pt' }}>
            <strong>Opis niezgodności C.I.R.:</strong> {delivery.cirNotes}
          </div>
        )}

        <table className="print-table">
          <thead>
            <tr><th>Kod palety</th><th>Alejka</th><th>Waga</th><th>Status</th><th>Opis szkody / blokady</th></tr>
          </thead>
          <tbody>
            {damagedUnits.map((u) => (
              <tr key={u.id}>
                <td>{u.unitCode}</td>
                <td>{u.location || '—'}</td>
                <td>{WarehouseFormatters.formatWeightOrDash(u.weightKg)}</td>
                <td>{u.status}</td>
                <td>{u.damageNote || u.blockReason || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {photoUrls.length > 0 && (
          <div style={{ breakInside: 'avoid' }}>
            <h2 style={{ fontSize: '10pt', fontWeight: 700, marginBottom: '4pt' }}>Dokumentacja fotograficzna ({photoUrls.length})</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6pt' }}>
              {photoUrls.map((url, idx) => (
                <img key={url} src={url} alt={`Foto ${idx + 1}`} style={{ width: '100%', height: '110pt', objectFit: 'cover', border: '1px solid #cbd5e1' }} />
              ))}
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16pt', paddingTop: '28pt', breakInside: 'avoid', fontSize: '9pt' }}>
          <div style={{ borderTop: '1px solid #334155', paddingTop: '4pt', textAlign: 'center' }}>Magazynier (podpis)</div>
          <div style={{ borderTop: '1px solid #334155', paddingTop: '4pt', textAlign: 'center' }}>Kierowca (podpis)</div>
          <div style={{ borderTop: '1px solid #334155', paddingTop: '4pt', textAlign: 'center' }}>Biuro / Spedycja (podpis)</div>
        </div>
      </div>
    </>
  );
};
