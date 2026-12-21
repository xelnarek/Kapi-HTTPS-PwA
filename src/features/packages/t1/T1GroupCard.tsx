import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Clock, Image as ImageIcon, Pencil, Trash2 } from 'lucide-react';
import { ATYPICAL_STATUS_LABELS, AtypicalStatus, type AtypicalRecord } from '../../../types/packages';
import { WarehouseFormatters } from '../../../utils/formatters';
import { getT1DeadlineAlert } from './mrnValidator';
import type { T1GroupBucket } from './t1Groups';

interface T1GroupCardProps {
  group: T1GroupBucket;
  canDelete: boolean;
  onEdit: (rec: AtypicalRecord) => void;
  onDelete: (rec: AtypicalRecord) => void;
  onPreviewPhoto: (photo: { id: string; mrn: string }) => void;
  onRequestReleaseGroup: (group: T1GroupBucket) => void;
}

const STATUS_BADGE: Record<AtypicalStatus, string> = {
  [AtypicalStatus.NOWE]: 'bg-[#6B9EC8]/12 border-[#6B9EC8]/40 text-[#6B9EC8]',
  [AtypicalStatus.W_ODPRAWIE]: 'bg-[#D6983A]/12 border-[#D6983A]/40 text-[#D6983A]',
  [AtypicalStatus.ZWOLNIONE]: 'bg-[#3BB273]/12 border-[#3BB273]/40 text-[#3BB273]',
  [AtypicalStatus.WSTRZYMANE]: 'bg-[#E06C6C]/12 border-[#E06C6C]/40 text-[#E06C6C]',
};

export function T1GroupCard({
  group,
  canDelete,
  onEdit,
  onDelete,
  onPreviewPhoto,
  onRequestReleaseGroup,
}: T1GroupCardProps) {
  const [expanded, setExpanded] = useState(true);

  return (
    <section className="rounded-xl bg-[#141920] border border-[#313E50] overflow-hidden">
      <div className="p-3 bg-[#1B222C]/70 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex-1 min-w-0 flex items-center gap-2 text-left min-h-[40px]"
          aria-expanded={expanded}
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#8896AA] shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[13px] font-bold text-[#E3E8EF] tabular-nums">
                {group.groupId}
              </span>
              {group.carrierSide && (
                <span className="px-1.5 py-0.5 rounded bg-[#0F1318] border border-[#313E50] text-[10px] font-bold text-[#6B9EC8]">
                  {group.carrierSide}
                </span>
              )}
              <span className="text-[11px] text-[#8896AA] tabular-nums">
                ({group.items.length} poz. · {group.totalColli} szt.
                {group.totalWeightKg > 0 ? ` · ${WarehouseFormatters.formatWeightKg(group.totalWeightKg)}` : ''})
              </span>
            </div>
          </div>
        </button>

        {!group.allReleased ? (
          <button
            type="button"
            onClick={() => onRequestReleaseGroup(group)}
            className="min-h-[36px] px-2.5 rounded-lg bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Wydano grupę</span>
          </button>
        ) : (
          <span className="px-2 py-1 rounded-lg bg-[#3BB273]/15 text-[#3BB273] text-[11px] font-semibold shrink-0">
            Zwolnione
          </span>
        )}
      </div>

      {expanded && (
        <div className="divide-y divide-[#26303D]">
          {group.items.map((rec) => {
            const alert = getT1DeadlineAlert(rec);
            return (
              <article key={rec.id} className="p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${STATUS_BADGE[rec.status]}`}>
                        {ATYPICAL_STATUS_LABELS[rec.status]}
                      </span>
                      {alert.kind !== 'NONE' && (
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                          alert.kind === 'OVERDUE'
                            ? 'border-[#E06C6C]/45 bg-[#E06C6C]/12 text-[#E06C6C]'
                            : 'border-[#D6983A]/45 bg-[#D6983A]/12 text-[#D6983A]'
                        }`}>
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {alert.label}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[13px] font-semibold text-[#E3E8EF] tabular-nums break-all">{rec.mrn}</p>
                    {rec.awb && <p className="font-mono text-[11px] text-[#8896AA] tabular-nums">AWB: {rec.awb}</p>}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEdit(rec)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]"
                      aria-label={`Edytuj ${rec.mrn}`}
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={!canDelete}
                      onClick={() => onDelete(rec)}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#26303D] text-[#8896AA] hover:text-[#E06C6C] disabled:opacity-35"
                      aria-label={`Usuń ${rec.mrn}`}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8896AA] tabular-nums">
                  <span>
                    {rec.sender || '—'} → {rec.consignee || '—'} · {rec.colliTotal} szt.
                    {rec.weightKg > 0 ? ` · ${WarehouseFormatters.formatWeightKg(rec.weightKg)}` : ''}
                  </span>
                  {rec.hasLocalPhoto && rec.localPhotoId && (
                    <button
                      type="button"
                      onClick={() => onPreviewPhoto({ id: rec.localPhotoId!, mrn: rec.mrn })}
                      className="min-h-[30px] px-2 rounded-lg bg-[#1B222C] border border-[#313E50] text-[11px] font-semibold text-[#6B9EC8] flex items-center gap-1"
                    >
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      Podgląd (LOCAL_ONLY)
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
