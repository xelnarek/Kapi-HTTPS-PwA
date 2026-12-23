import { useCallback, useEffect, useState } from 'react';
import { isQuotaExceededError, kapiDb } from '../../db/kapiDb';
import type {
  PrintQueueItem,
  PrintTemplateType,
  ZebraConfigRecord,
  ZebraDpi,
  ZebraLabelPreset,
} from '../../types/gate';
import { pingZebraBridge, sendZplToBridge, validateZebraBridgeUrl } from './zebraLanBridge';
import { clampCopies } from './zplGenerator';

export interface ZebraDraftTarget {
  templateType: PrintTemplateType;
  targetId: string;
  code: string;
  title: string;
  subtitle?: string;
  metaLine?: string;
  weightText?: string;
}

const DEFAULT_CONFIG: ZebraConfigRecord = {
  id: 'default',
  bridgeUrl: '',
  bridgeToken: '',
  dpi: 203,
  labelPreset: '100x150',
  darkness: 15,
  speed: 4,
  updatedAt: 0,
};

export function useZebraState(onToast: (message: string, tone?: 'info' | 'warning' | 'danger') => void) {
  const [config, setConfig] = useState<ZebraConfigRecord>(DEFAULT_CONFIG);
  const [queue, setQueue] = useState<PrintQueueItem[]>([]);
  const [bridgeOnline, setBridgeOnline] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [draftTarget, setDraftTarget] = useState<ZebraDraftTarget | null>(null);

  const reload = useCallback(async () => {
    const [cfg, jobs] = await Promise.all([
      kapiDb.zebraConfig.get('default'),
      kapiDb.printQueue.orderBy('createdAt').reverse().toArray(),
    ]);
    if (cfg) setConfig(cfg);
    setQueue(jobs);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleStorageError = useCallback(
    (err: unknown) => {
      if (isQuotaExceededError(err)) {
        onToast('Brak miejsca w pamięci przeglądarki — wyczyść stare zadania z kolejki wydruku.', 'danger');
      } else {
        onToast('Nie udało się zapisać danych drukarki w pamięci lokalnej.', 'warning');
      }
    },
    [onToast],
  );

  const saveConfig = useCallback(
    async (patch: {
      bridgeUrl?: string;
      bridgeToken?: string;
      dpi?: ZebraDpi;
      labelPreset?: ZebraLabelPreset;
      darkness?: number;
      speed?: number;
      activeProfileId?: string;
    }) => {
      const nextUrl = patch.bridgeUrl !== undefined ? patch.bridgeUrl.trim() : config.bridgeUrl;
      if (nextUrl) {
        const valid = validateZebraBridgeUrl(nextUrl);
        if (!valid.ok) {
          onToast(valid.error ?? 'Nieprawidłowy adres mostka LAN.', 'danger');
          return false;
        }
      }
      const next: ZebraConfigRecord = {
        id: 'default',
        bridgeUrl: nextUrl ? (validateZebraBridgeUrl(nextUrl).normalizedUrl ?? nextUrl) : '',
        bridgeToken: patch.bridgeToken !== undefined ? patch.bridgeToken.trim() : (config.bridgeToken ?? ''),
        dpi: patch.dpi ?? config.dpi,
        labelPreset: patch.labelPreset ?? config.labelPreset,
        darkness: patch.darkness ?? config.darkness ?? 15,
        speed: patch.speed ?? config.speed ?? 4,
        activeProfileId: patch.activeProfileId ?? config.activeProfileId,
        updatedAt: Date.now(),
      };
      try {
        await kapiDb.zebraConfig.put(next);
        setConfig(next);
        if (patch.bridgeUrl !== undefined) setBridgeOnline(false);
        return true;
      } catch (err) {
        handleStorageError(err);
        return false;
      }
    },
    [config, handleStorageError, onToast],
  );

  const pingBridge = useCallback(
    async (overrideUrl?: string, overrideToken?: string) => {
      const url = overrideUrl ?? config.bridgeUrl;
      const token = overrideToken ?? config.bridgeToken;
      setPinging(true);
      try {
        const res = await pingZebraBridge(url, token);
        setBridgeOnline(res.ok);
        if (res.ok) {
          const hs = res.hostStatus;
          if (hs?.hasBlockingAlert || hs?.paperOut || hs?.ribbonOut || hs?.headUp || hs?.paused || hs?.bufferFull || hs?.overTemp) {
            onToast(
              `Mostek Zebra online — uwaga drukarki: ${hs.summaryMessage || 'sprawdź papier/taśmę/głowicę'}.`,
              'warning',
            );
          } else {
            onToast('Mostek Zebra LAN odpowiada poprawnie (online).', 'info');
          }
        } else {
          onToast(res.error ?? 'Mostek LAN offline.', 'warning');
        }
        return res;
      } finally {
        setPinging(false);
      }
    },
    [config.bridgeUrl, config.bridgeToken, onToast],
  );

  const sendJob = useCallback(
    async (jobId: string): Promise<boolean> => {
      const job = await kapiDb.printQueue.get(jobId);
      if (!job) return false;
      if (!config.bridgeUrl) {
        const updated: PrintQueueItem = {
          ...job,
          status: 'OCZEKUJE',
          lastError: 'Brak skonfigurowanego mostka LAN — pobierz plik .zpl lub dodaj adres.',
          updatedAt: Date.now(),
        };
        await kapiDb.printQueue.put(updated);
        await reload();
        onToast('Zadanie dodane do kolejki (tryb PDF/.zpl — brak mostka LAN).', 'info');
        return false;
      }
      const res = await sendZplToBridge(config.bridgeUrl, job.zplPayload, {
        jobKey: `${job.id}:${job.attempts}`,
        verifyBeforePrint: true,
        bridgeToken: config.bridgeToken,
      });
      const updated: PrintQueueItem = {
        ...job,
        status: res.ok ? 'WYSŁANE' : res.uncertainDelivery ? 'WYMAGA_WERYFIKACJI' : 'BŁĄD',
        attempts: job.attempts + 1,
        lastError: res.ok ? null : (res.error ?? 'Błąd wysyłki ZPL.'),
        updatedAt: Date.now(),
      };
      try {
        await kapiDb.printQueue.put(updated);
      } catch (err) {
        handleStorageError(err);
      }
      setBridgeOnline(res.ok);
      await reload();
      if (res.ok) onToast(`Wysłano etykietę: ${job.title}`, 'info');
      else onToast(res.error ?? 'Nie udało się wysłać etykiety.', res.uncertainDelivery ? 'warning' : 'danger');
      return res.ok;
    },
    [config.bridgeUrl, config.bridgeToken, handleStorageError, onToast, reload],
  );

  const enqueueJob = useCallback(
    async (input: {
      templateType: PrintTemplateType;
      targetId: string;
      title: string;
      zplPayload: string;
      copies: number;
      isRawCustom: boolean;
      sendImmediately?: boolean;
    }) => {
      const now = Date.now();
      const job: PrintQueueItem = {
        id: `pq-${now}-${Math.random().toString(36).slice(2, 6)}`,
        templateType: input.templateType,
        targetId: input.targetId,
        title: input.title,
        zplPayload: input.zplPayload,
        copies: clampCopies(input.copies),
        isRawCustom: input.isRawCustom,
        status: 'OCZEKUJE',
        attempts: 0,
        lastError: null,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await kapiDb.printQueue.put(job);
        await reload();
        if (input.sendImmediately) {
          await sendJob(job.id);
        } else {
          onToast(`Dodano do kolejki wydruku: ${job.title}`, 'info');
        }
      } catch (err) {
        handleStorageError(err);
      }
    },
    [handleStorageError, onToast, reload, sendJob],
  );

  const deleteJob = useCallback(
    async (jobId: string) => {
      await kapiDb.printQueue.delete(jobId);
      await reload();
    },
    [reload],
  );

  const clearQueue = useCallback(async () => {
    await kapiDb.printQueue.clear();
    await reload();
    onToast('Wyczyszczono kolejkę zadań drukarki.', 'info');
  }, [onToast, reload]);

  const openForTarget = useCallback((target: ZebraDraftTarget | null) => {
    setDraftTarget(target);
    setPanelOpen(true);
  }, []);

  const queuedCount = queue.filter((j) => j.status === 'OCZEKUJE').length;
  const hasError = queue.some((j) => j.status === 'BŁĄD');

  return {
    config,
    queue,
    bridgeOnline,
    pinging,
    panelOpen,
    setPanelOpen,
    draftTarget,
    queuedCount,
    hasError,
    saveConfig,
    pingBridge,
    enqueueJob,
    sendJob,
    deleteJob,
    clearQueue,
    openForTarget,
  };
}
