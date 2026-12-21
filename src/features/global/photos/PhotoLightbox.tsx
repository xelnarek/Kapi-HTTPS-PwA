import { useEffect, useState } from 'react';
import { RefreshCw, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import type { GatePhotoCategory } from '../../../types/gate';
import type { LocalPhotoOwnerType, LocalPhotoSyncStatus } from '../../../types/t1AndBuffer';
import { WarehouseFormatters } from '../../../utils/formatters';
import { PHOTO_CATEGORY_LABELS, PHOTO_OWNER_LABELS } from './photoStorageContract';

export interface UnifiedKartotekaItem {
  id: string;
  ownerType: LocalPhotoOwnerType;
  ownerId: string;
  ownerLabel: string;
  category: GatePhotoCategory;
  notes: string;
  mimeType: string;
  sizeBytes: number;
  syncStatus: LocalPhotoSyncStatus;
  lastError: string | null;
  storagePath?: string;
  storageUploaded?: boolean;
  blob: Blob | null;
  createdAt: number;
  retentionExpiresAt: number;
  isDemoOrTest: boolean;
}

const SYNC_STYLE: Record<LocalPhotoSyncStatus, { label: string; color: string }> = {
  LOCAL_ONLY: { label: 'Tylko lokalnie', color: 'text-[#97A3B4] bg-[#97A3B4]/15' },
  PENDING: { label: 'W kolejce', color: 'text-[#D6983A] bg-[#D6983A]/15' },
  SYNCED: { label: 'Wysłano', color: 'text-[#3BB273] bg-[#3BB273]/15' },
  ERROR: { label: 'Błąd wysyłki', color: 'text-[#E06C6C] bg-[#E06C6C]/15' },
};

interface PhotoLightboxProps {
  item: UnifiedKartotekaItem | null;
  canDelete: boolean;
  isMockMode: boolean;
  onRetry: (photoId: string) => void;
  onDelete: (photoId: string) => void;
  onClose: () => void;
}

export function PhotoLightbox({
  item,
  canDelete,
  isMockMode,
  onRetry,
  onDelete,
  onClose,
}: PhotoLightboxProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!item?.blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(item.blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [item]);

  if (!item) return null;

  const badge = SYNC_STYLE[item.syncStatus];
  const sizeKb = Math.max(1, Math.round(item.sizeBytes / 1024));
  const showRetry = !isMockMode && !item.isDemoOrTest && (item.syncStatus === 'ERROR' || item.syncStatus === 'PENDING');

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0B0E12]/95 p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Podgląd zdjęcia z kartoteki"
    >
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-[#E3E8EF] truncate">
            {PHOTO_CATEGORY_LABELS[item.category]} · {item.ownerLabel}
          </div>
          <div className="text-[11px] text-[#8896AA] tabular-nums">
            {PHOTO_OWNER_LABELS[item.ownerType]} · {sizeKb} KB · {WarehouseFormatters.formatDateTimeShort(item.createdAt)}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-10 h-10 flex items-center justify-center rounded-xl bg-[#1B222C] border border-[#313E50] text-[#E3E8EF] shrink-0"
          aria-label="Zamknij podgląd"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center overflow-hidden rounded-2xl bg-[#141920] border border-[#26303D]">
        {objectUrl ? (
          <img
            src={objectUrl}
            alt={item.notes || `${PHOTO_CATEGORY_LABELS[item.category]} ${item.ownerLabel}`}
            className="max-w-full max-h-full object-contain"
          />
        ) : (
          <div className="p-6 text-center text-[13px] text-[#8896AA]">
            Brak lokalnej kopii pliku na tym urządzeniu. Dostępne są metadane wpisu.
          </div>
        )}
      </div>

      <div className="pt-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.color}`}>
            {badge.label}
          </span>
          <span className="text-[11px] text-[#8896AA] tabular-nums">
            Retencja do: {WarehouseFormatters.formatDateTimeShort(item.retentionExpiresAt)}
          </span>
          {item.storageUploaded && (
            <span className="text-[11px] text-[#3BB273]">Plik zapisany w chmurze</span>
          )}
        </div>

        {item.notes && <p className="text-[13px] text-[#E3E8EF]">{item.notes}</p>}
        {item.lastError && <p className="text-[12px] text-[#E06C6C]">{item.lastError}</p>}

        <div className="flex flex-wrap gap-2">
          {showRetry && (
            <button
              type="button"
              onClick={() => onRetry(item.id)}
              className="min-h-[44px] px-4 rounded-xl bg-[#6B9EC8] text-[#0B0E12] text-[13px] font-semibold flex items-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>Ponów wysyłkę</span>
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="min-h-[44px] px-4 rounded-xl bg-[#1B222C] border border-[#E06C6C]/50 text-[#E06C6C] text-[13px] font-semibold flex items-center gap-1.5"
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              <span>Usuń zdjęcie</span>
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Usunąć zdjęcie?"
        description="Zdjęcie zostanie usunięte z kartoteki, urządzenia oraz (jeśli zostało wysłane) z magazynu chmurowego."
        confirmLabel="Usuń"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          onDelete(item.id);
        }}
      />
    </div>
  );
}
