import { useMemo, useState } from 'react';
import { Clock, Download, Image as ImageIcon, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { ToastMessage } from '../../../components/ToastBanner';
import { canRoleDelete, UserRole } from '../../../config/roles';
import { getWmsRepository, type AtypicalUpsertInput } from '../../../services/repository';
import {
  ATYPICAL_STATUSES,
  ATYPICAL_STATUS_LABELS,
  AtypicalStatus,
  type AtypicalRecord,
  type T1CarrierSide,
} from '../../../types/packages';
import { buildSafeCsv, triggerCsvDownload } from '../../../utils/csvSafe';
import { WarehouseFormatters } from '../../../utils/formatters';
import { getT1DeadlineAlert } from './mrnValidator';
import { T1FormModal } from './T1FormModal';
import { T1GroupCard } from './T1GroupCard';
import { buildGroupStatusBatchInputs, buildT1Groups, type T1GroupBucket } from './t1Groups';
import { T1PhotoPreviewModal } from './T1PhotoPreviewModal';

interface T1TabProps {
  records: AtypicalRecord[];
  uid: string;
  userRole: UserRole;
  operatorName: string;
  onSave: (input: AtypicalUpsertInput) => Promise<void>;
  onBatchSave?: (items: AtypicalUpsertInput[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onNotify: (kind: ToastMessage['kind'], text: string) => void;
}

const STATUS_BADGE: Record<AtypicalStatus, string> = {
  [AtypicalStatus.NOWE]: 'bg-[#6B9EC8]/12 border-[#6B9EC8]/40 text-[#6B9EC8]',
  [AtypicalStatus.W_ODPRAWIE]: 'bg-[#D6983A]/12 border-[#D6983A]/40 text-[#D6983A]',
  [AtypicalStatus.ZWOLNIONE]: 'bg-[#3BB273]/12 border-[#3BB273]/40 text-[#3BB273]',
  [AtypicalStatus.WSTRZYMANE]: 'bg-[#E06C6C]/12 border-[#E06C6C]/40 text-[#E06C6C]',
};

export function T1Tab({ records, uid, userRole, operatorName, onSave, onBatchSave, onDelete, onNotify }: T1TabProps) {
  const canDelete = canRoleDelete(userRole);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | AtypicalStatus>('ALL');
  const [sideFilter, setSideFilter] = useState<'ALL' | T1CarrierSide>('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AtypicalRecord | null>(null);
  const [deleting, setDeleting] = useState<AtypicalRecord | null>(null);
  const [releasingGroup, setReleasingGroup] = useState<T1GroupBucket | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ id: string; mrn: string } | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      if (sideFilter !== 'ALL' && rec.carrierSide !== sideFilter) return false;
      if (!q) return true;
      return (
        rec.mrn.toLowerCase().includes(q) ||
        (rec.awb ?? '').toLowerCase().includes(q) ||
        (rec.groupId ?? '').toLowerCase().includes(q) ||
        rec.sender.toLowerCase().includes(q) ||
        rec.consignee.toLowerCase().includes(q)
      );
    });
  }, [records, query, statusFilter, sideFilter]);

  const { groups, ungrouped } = useMemo(() => buildT1Groups(filtered), [filtered]);

  const handleExportCsv = () => {
    const headers = ['Grupa', 'Strona', 'MRN', 'AWB', 'Nadawca', 'Odbiorca', 'Status', 'Termin', 'Liczba opakowań', 'Waga kg', 'Uwagi', 'Testowy'];
    const rows = filtered.map((r) => [
      r.groupId ?? '',
      r.carrierSide ?? '',
      r.mrn,
      r.awb ?? '',
      r.sender,
      r.consignee,
      ATYPICAL_STATUS_LABELS[r.status],
      r.deadlineAt ? new Date(r.deadlineAt).toISOString() : '',
      r.colliTotal,
      r.weightKg,
      r.notes,
      r.isDemoOrTest ? 'TAK' : 'NIE',
    ]);
    triggerCsvDownload(`t1-mrn-${new Date().toISOString().slice(0, 10)}.csv`, buildSafeCsv(headers, rows));
    onNotify('ok', `Wyeksportowano CSV (${WarehouseFormatters.formatEntryCount(filtered.length)}).`);
  };

  const handleReleaseGroup = async (group: T1GroupBucket) => {
    const batch = buildGroupStatusBatchInputs(group.items, AtypicalStatus.ZWOLNIONE, uid, operatorName);
    if (onBatchSave) {
      await onBatchSave(batch);
    } else {
      for (const item of batch) await onSave(item);
    }
    onNotify('ok', `Zwolniono całą grupę ${group.groupId} (${batch.length} poz.).`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <label className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-[#8896AA] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj MRN, AWB, grupy KK-NST…"
            className="w-full min-h-[42px] rounded-xl bg-[#141920] border border-[#26303D] pl-9 pr-3 text-[13px] text-[#E3E8EF] placeholder:text-[#6E7D92]"
          />
        </label>
        <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
          <button type="button" onClick={handleExportCsv} className="min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5">
            <Download className="w-4 h-4 text-[#97A3B4]" aria-hidden="true" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            className="min-h-[44px] px-3 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold flex items-center justify-center gap-1.5"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            Dodaj T1
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtruj status i stronę T1">
        <button type="button" onClick={() => setStatusFilter('ALL')} className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold tabular-nums ${statusFilter === 'ALL' ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#141920] border-[#26303D] text-[#8896AA]'}`}>
          Wszystkie ({records.length})
        </button>
        {ATYPICAL_STATUSES.map((st) => {
          const count = records.filter((r) => r.status === st).length;
          return (
            <button key={st} type="button" onClick={() => setStatusFilter(st)} className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold tabular-nums ${statusFilter === st ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]' : 'bg-[#141920] border-[#26303D] text-[#8896AA]'}`}>
              {ATYPICAL_STATUS_LABELS[st]} ({count})
            </button>
          );
        })}
        {(['ALL', 'DHL', 'FEDEX'] as const).map((side) => (
          <button key={side} type="button" onClick={() => setSideFilter(side)} className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold ${sideFilter === side ? 'bg-[#1B222C] border-[#6B9EC8] text-[#6B9EC8]' : 'bg-[#141920] border-[#26303D] text-[#8896AA]'}`}>
            {side === 'ALL' ? 'Strona: Wszystkie' : side}
          </button>
        ))}
      </div>

      <p className="text-[11px] text-[#8896AA]">
        Izolowana kolekcja <span className="font-mono">atypical_records</span> — nie wchodzi do KPI paczek i nie podlega masowemu czyszczeniu.
      </p>

      {filtered.length === 0 ? (
        <div className="rounded-xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          Brak wpisów T1/MRN dla wybranych filtrów.
        </div>
      ) : (
        <div className="space-y-2.5">
          {groups.map((grp) => (
            <T1GroupCard
              key={grp.groupId}
              group={grp}
              canDelete={canDelete}
              onEdit={(rec) => {
                setEditing(rec);
                setFormOpen(true);
              }}
              onDelete={(rec) => setDeleting(rec)}
              onPreviewPhoto={(photo) => setPreviewPhoto(photo)}
              onRequestReleaseGroup={(g) => setReleasingGroup(g)}
            />
          ))}

          {ungrouped.map((rec) => {
            const alert = getT1DeadlineAlert(rec);
            return (
              <article key={rec.id} className="rounded-xl bg-[#141920] border border-[#26303D] p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${STATUS_BADGE[rec.status]}`}>
                        {ATYPICAL_STATUS_LABELS[rec.status]}
                      </span>
                      {rec.carrierSide && (
                        <span className="px-1.5 py-0.5 rounded bg-[#0F1318] border border-[#313E50] text-[10px] font-bold text-[#6B9EC8]">
                          {rec.carrierSide}
                        </span>
                      )}
                      {rec.isDemoOrTest && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md border border-[#313E50] bg-[#1B222C] text-[10px] font-semibold text-[#8896AA]">
                          TEST
                        </span>
                      )}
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
                    <button type="button" onClick={() => { setEditing(rec); setFormOpen(true); }} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]" aria-label={`Edytuj ${rec.mrn}`}>
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" disabled={!canDelete} onClick={() => setDeleting(rec)} className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#1B222C] border border-[#26303D] text-[#8896AA] hover:text-[#E06C6C] disabled:opacity-35 disabled:cursor-not-allowed" aria-label={`Usuń ${rec.mrn}`}>
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[12px] text-[#97A3B4]">
                  <p><span className="text-[#8896AA]">Nadawca:</span> {rec.sender || '—'}</p>
                  <p><span className="text-[#8896AA]">Odbiorca:</span> {rec.consignee || '—'}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8896AA] tabular-nums pt-0.5 border-t border-[#26303D]/70">
                  <span>
                    Liczba opakowań: {rec.colliTotal}
                    {rec.weightKg > 0 ? ` · ${WarehouseFormatters.formatWeightKg(rec.weightKg)}` : ''}
                    {rec.deadlineAt ? ` · Termin: ${WarehouseFormatters.formatDateTimeShort(rec.deadlineAt)}` : ''}
                  </span>
                  {rec.hasLocalPhoto && rec.localPhotoId && (
                    <button type="button" onClick={() => setPreviewPhoto({ id: rec.localPhotoId!, mrn: rec.mrn })} className="min-h-[32px] px-2 rounded-lg bg-[#1B222C] border border-[#313E50] text-[11px] font-semibold text-[#6B9EC8] flex items-center gap-1">
                      <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
                      Podgląd (LOCAL_ONLY)
                    </button>
                  )}
                </div>
                {rec.notes && <p className="text-[12px] text-[#97A3B4]">{rec.notes}</p>}
              </article>
            );
          })}
        </div>
      )}

      <div className="pt-1 flex justify-center">
        <button
          type="button"
          onClick={() => {
            const oldest = records.length > 0 ? Math.min(...records.map((r) => r.updatedAt)) : null;
            void getWmsRepository().loadOlderAtypicalRecords?.(oldest).then((loaded) => {
              onNotify('info', loaded.length > 0 ? `Dociągnięto ${loaded.length} starszych wpisów T1/MRN.` : 'Brak starszych wpisów T1/MRN.');
            });
          }}
          className="min-h-[38px] px-3.5 rounded-xl bg-[#141920] border border-[#313E50] text-[12px] font-semibold text-[#6B9EC8]"
        >
          Załaduj starsze wpisy T1/MRN
        </button>
      </div>

      <T1FormModal
        open={formOpen}
        editing={editing}
        allRecords={records}
        uid={uid}
        operatorName={operatorName}
        onSave={async (input) => {
          await onSave(input);
          onNotify('ok', `Zapisano wpis T1/MRN ${input.mrn}.`);
        }}
        onClose={() => setFormOpen(false)}
        onError={(msg) => onNotify('err', msg)}
      />

      <T1PhotoPreviewModal photoId={previewPhoto?.id ?? null} mrn={previewPhoto?.mrn ?? ''} onClose={() => setPreviewPhoto(null)} />

      <ConfirmDialog
        open={deleting !== null}
        title="Usunąć wpis T1 / MRN?"
        description={deleting ? `Wpis ${deleting.mrn} oraz powiązane lokalne zdjęcie zostaną trwale usunięte.` : ''}
        confirmLabel="Usuń"
        destructive
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (target) void onDelete(target.id).then(() => onNotify('info', `Usunięto wpis T1/MRN ${target.mrn}.`));
        }}
      />

      <ConfirmDialog
        open={releasingGroup !== null}
        title={`Zwolnić grupę ${releasingGroup?.groupId ?? ''}?`}
        description={releasingGroup ? `Wszystkie ${releasingGroup.items.length} wpisów w grupie zostaną oznaczone jako Zwolnione.` : ''}
        confirmLabel="Zwolnij grupę"
        onCancel={() => setReleasingGroup(null)}
        onConfirm={() => {
          const grp = releasingGroup;
          setReleasingGroup(null);
          if (grp) void handleReleaseGroup(grp);
        }}
      />
    </div>
  );
}
