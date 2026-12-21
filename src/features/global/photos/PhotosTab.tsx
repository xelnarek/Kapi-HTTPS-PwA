import { useMemo, useState } from 'react';
import { Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { UserRole } from '../../../config/roles';
import type { AddPhotoInput } from '../../../services/gatePhotoRepoHelper';
import type { GateDelivery, GateDispatch, GatePhoto, GateUnit } from '../../../types/gate';
import type { AtypicalRecord } from '../../../types/packages';
import type { LocalPhotoRecord, LocalPhotoSyncStatus } from '../../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../../utils/formatters';
import { PhotoAddModal } from './PhotoAddModal';
import { PhotoLightbox, type UnifiedKartotekaItem } from './PhotoLightbox';
import { canDeletePhotoRole, PHOTO_CATEGORY_LABELS } from './photoStorageContract';
import { PhotoThumbnail } from './PhotoThumbnail';

type PhotoFilterId =
  | 'ALL'
  | 'DELIVERY'
  | 'UNIT'
  | 'DISPATCH'
  | 'T1'
  | 'DAMAGE'
  | 'PENDING_OR_ERROR';

const FILTERS: ReadonlyArray<{ id: PhotoFilterId; label: string }> = [
  { id: 'ALL', label: 'Wszystkie' },
  { id: 'DELIVERY', label: 'Dostawy' },
  { id: 'UNIT', label: 'Palety' },
  { id: 'DISPATCH', label: 'Wydania' },
  { id: 'T1', label: 'T1-MRN' },
  { id: 'DAMAGE', label: 'Uszkodzenia' },
  { id: 'PENDING_OR_ERROR', label: 'Oczekujące lub Błędy' },
];

const DOT_COLOR: Record<LocalPhotoSyncStatus, string> = {
  LOCAL_ONLY: 'bg-[#97A3B4]',
  PENDING: 'bg-[#D6983A]',
  SYNCED: 'bg-[#3BB273]',
  ERROR: 'bg-[#E06C6C]',
};

const PAGE_SIZE = 20;

interface PhotosTabProps {
  photos: GatePhoto[];
  localPhotos: LocalPhotoRecord[];
  deliveries: GateDelivery[];
  units: GateUnit[];
  dispatches: GateDispatch[];
  atypicalRecords: AtypicalRecord[];
  actorUid: string;
  userRole: UserRole;
  repoMode: 'MOCK' | 'FIREBASE';
  onAddPhoto: (input: AddPhotoInput) => Promise<{ ok: boolean; error?: string }>;
  onRetryPhoto: (photoId: string) => Promise<{ ok: boolean; error?: string }>;
  onDeletePhoto: (photoId: string) => Promise<{ ok: boolean; error?: string }>;
  onPurgeExpired: () => Promise<{ ok: boolean; data?: number; error?: string }>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function PhotosTab({
  photos,
  localPhotos,
  deliveries,
  units,
  dispatches,
  atypicalRecords,
  actorUid,
  userRole,
  repoMode,
  onAddPhoto,
  onRetryPhoto,
  onDeletePhoto,
  onPurgeExpired,
  onToast,
}: PhotosTabProps) {
  const [filter, setFilter] = useState<PhotoFilterId>('ALL');
  const [hideDemo, setHideDemo] = useState(true);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [addOpen, setAddOpen] = useState(false);
  const [selected, setSelected] = useState<UnifiedKartotekaItem | null>(null);
  const [purgeConfirmOpen, setPurgeConfirmOpen] = useState(false);

  const canManage = canDeletePhotoRole(userRole);
  const now = Date.now();

  const unitIdSet = useMemo(() => new Set(units.map((u) => u.id)), [units]);
  const ownerLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of deliveries) map.set(d.id, d.reference);
    for (const u of units) map.set(u.id, u.unitCode);
    for (const dp of dispatches) map.set(dp.id, dp.truckPlate);
    for (const t of atypicalRecords) map.set(t.id, t.mrn);
    return map;
  }, [deliveries, units, dispatches, atypicalRecords]);

  // Deduplikacja po photoId między localPhotos i gate_photos
  const unifiedItems = useMemo<UnifiedKartotekaItem[]>(() => {
    const byId = new Map<string, UnifiedKartotekaItem>();

    for (const p of photos) {
      const oType = p.ownerType ?? 'GATE_DELIVERY';
      const oId = p.ownerId ?? p.deliveryId;
      byId.set(p.id, {
        id: p.id,
        ownerType: oType,
        ownerId: oId,
        ownerLabel: ownerLabelMap.get(oId) ?? oId,
        category: p.category ?? 'STAN_PRZYJECIA',
        notes: p.notes ?? '',
        mimeType: p.mimeType,
        sizeBytes: p.sizeBytes,
        syncStatus: p.syncState === 'SYNCED' ? 'SYNCED' : p.syncState === 'ERROR' ? 'ERROR' : 'PENDING',
        lastError: null,
        storagePath: p.storagePath,
        storageUploaded: p.storageUploaded,
        blob: null,
        createdAt: p.createdAt,
        retentionExpiresAt: p.retentionExpiresAt,
        isDemoOrTest: Boolean(p.isDemoOrTest),
      });
    }

    for (const lp of localPhotos) {
      byId.set(lp.id, {
        id: lp.id,
        ownerType: lp.ownerType,
        ownerId: lp.ownerId,
        ownerLabel: ownerLabelMap.get(lp.ownerId) ?? lp.ownerId,
        category: lp.category ?? 'STAN_PRZYJECIA',
        notes: lp.notes ?? '',
        mimeType: lp.mimeType,
        sizeBytes: lp.sizeBytes,
        syncStatus: lp.syncStatus,
        lastError: lp.lastError ?? null,
        storagePath: lp.storagePath,
        storageUploaded: lp.storageUploaded,
        blob: lp.blob,
        createdAt: lp.createdAt,
        retentionExpiresAt: lp.retentionExpiresAt,
        isDemoOrTest: Boolean(lp.isDemoOrTest),
      });
    }

    return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  }, [photos, localPhotos, ownerLabelMap]);

  const expiredCount = useMemo(
    () => unifiedItems.filter((it) => (!hideDemo || !it.isDemoOrTest) && it.retentionExpiresAt <= now).length,
    [unifiedItems, hideDemo, now],
  );

  const filtered = useMemo(() => {
    return unifiedItems.filter((it) => {
      if (hideDemo && it.isDemoOrTest) return false;
      if (filter === 'DELIVERY' && it.ownerType !== 'GATE_DELIVERY') return false;
      if (filter === 'UNIT' && !unitIdSet.has(it.ownerId)) return false;
      if (filter === 'DISPATCH' && it.ownerType !== 'GATE_DISPATCH') return false;
      if (filter === 'T1' && it.ownerType !== 'ATYPICAL_T1') return false;
      if (filter === 'DAMAGE' && it.category !== 'USZKODZENIE') return false;
      if (filter === 'PENDING_OR_ERROR' && it.syncStatus !== 'PENDING' && it.syncStatus !== 'ERROR') return false;
      return true;
    });
  }, [unifiedItems, hideDemo, filter, unitIdSet]);

  const shown = filtered.slice(0, visibleLimit);

  return (
    <div className="space-y-3.5 pb-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="min-h-[46px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[14px] font-semibold hover:bg-[#82B0D6] flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Dodaj zdjęcie</span>
        </button>

        {canManage && (
          <button
            type="button"
            disabled={expiredCount === 0}
            onClick={() => setPurgeConfirmOpen(true)}
            className="min-h-[42px] px-3 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#D6983A] text-[12px] font-semibold text-[#D6983A] disabled:opacity-45 flex items-center justify-center gap-1.5 sm:ml-auto"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Wyczyść przeterminowane (&gt;90 dni) ({expiredCount})</span>
          </button>
        )}
      </div>

      {/* Nota o cyklu życia plików Storage */}
      <div className="rounded-xl bg-[#141920] border border-[#26303D] px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] text-[#97A3B4] leading-snug">
        <ShieldAlert className="w-4 h-4 text-[#D6983A] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Automatyczne wygasanie wpisów w bazie nie usuwa plików ze Storage. Użyj usuwania przez
          funkcję chmurową po usunięciu rekordu lub cyklu życia opartego o czas zamknięcia sprawy
          (nie ślepego limitu wieku od wgrania).
        </span>
      </div>

      {/* Filtry flex-wrap */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setFilter(opt.id);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`min-h-[38px] px-3 rounded-lg border text-[12px] font-semibold transition-colors ${
                  active
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <label className="inline-flex items-center gap-2 text-[12px] text-[#97A3B4] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={hideDemo}
            onChange={(e) => setHideDemo(e.target.checked)}
            className="w-4 h-4 accent-[#6B9EC8] rounded"
          />
          <span>Ukryj wpisy testowe</span>
        </label>
      </div>

      {/* Siatka 2-kolumnowa */}
      {shown.length === 0 ? (
        <div className="rounded-2xl bg-[#141920] border border-[#26303D] p-6 text-center text-[13px] text-[#8896AA]">
          Brak zdjęć w kartotece dla wybranych filtrów.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            {shown.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelected(item)}
                className="rounded-2xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] overflow-hidden text-left transition-colors"
              >
                <div className="relative h-28 w-full bg-[#0F1318]">
                  <PhotoThumbnail
                    blob={item.blob}
                    alt={`${PHOTO_CATEGORY_LABELS[item.category]} ${item.ownerLabel}`}
                    className="w-full h-full"
                  />
                  <span
                    className={`absolute top-2 right-2 w-2.5 h-2.5 rounded-full ring-2 ring-[#0F1318] ${DOT_COLOR[item.syncStatus]}`}
                    aria-hidden="true"
                  />
                </div>
                <div className="p-2.5 space-y-0.5">
                  <div className="text-[12px] font-semibold text-[#E3E8EF] truncate">
                    {PHOTO_CATEGORY_LABELS[item.category]}
                  </div>
                  <div className="font-mono text-[11px] text-[#97A3B4] truncate tabular-nums">
                    {item.ownerLabel}
                  </div>
                  <div className="text-[10px] text-[#8896AA] tabular-nums">
                    {WarehouseFormatters.formatDateTimeShort(item.createdAt)}
                  </div>
                </div>
              </button>
            ))}
          </div>

          {filtered.length > visibleLimit && (
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
              className="w-full min-h-[44px] rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#6B9EC8] text-[13px] font-semibold text-[#E3E8EF]"
            >
              Pokaż więcej ({filtered.length - visibleLimit})
            </button>
          )}
        </>
      )}

      <PhotoAddModal
        open={addOpen}
        deliveries={deliveries}
        dispatches={dispatches}
        atypicalRecords={atypicalRecords}
        actorUid={actorUid}
        onAdd={async (input) => {
          const res = await onAddPhoto(input);
          if (res.ok) onToast('Dodano zdjęcie do kartoteki.', 'info');
          return res;
        }}
        onClose={() => setAddOpen(false)}
      />

      <PhotoLightbox
        item={selected}
        canDelete={canManage}
        isMockMode={repoMode === 'MOCK'}
        onRetry={(id) => {
          void onRetryPhoto(id).then((res) => {
            onToast(res.ok ? 'Ponowiono wysyłkę zdjęcia.' : (res.error ?? 'Błąd wysyłki.'), res.ok ? 'info' : 'danger');
            if (res.ok) setSelected(null);
          });
        }}
        onDelete={(id) => {
          setSelected(null);
          void onDeletePhoto(id).then((res) => {
            onToast(res.ok ? 'Usunięto zdjęcie z kartoteki.' : (res.error ?? 'Błąd usuwania.'), res.ok ? 'warning' : 'danger');
          });
        }}
        onClose={() => setSelected(null)}
      />

      <ConfirmDialog
        open={purgeConfirmOpen}
        title="Wyczyścić przeterminowane zdjęcia?"
        description={`Czy usunąć lokalnie ${expiredCount} zdjęć starszych niż 90 dni? Uwaga: nie zastępuje to reguły cyklu życia (lifecycle) w buckecie Storage.`}
        confirmLabel="Wyczyść"
        destructive
        onCancel={() => setPurgeConfirmOpen(false)}
        onConfirm={() => {
          setPurgeConfirmOpen(false);
          void onPurgeExpired().then((res) => {
            onToast(
              res.ok ? `Usunięto przeterminowanych zdjęć: ${res.data ?? 0}.` : (res.error ?? 'Błąd czyszczenia.'),
              res.ok ? 'warning' : 'danger',
            );
          });
        }}
      />
    </div>
  );
}
