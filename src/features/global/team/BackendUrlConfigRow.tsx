import { useState } from 'react';
import { Globe, CheckCircle2, XCircle } from 'lucide-react';
import {
  checkBackendHealth,
  getActiveApiBaseUrl,
  getSavedBackendUrl,
  saveBackendUrl,
} from '../../../config/apiConfig';

export function BackendUrlConfigRow() {
  const [urlInput, setUrlInput] = useState<string>(() => getSavedBackendUrl());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusOk, setStatusOk] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSaveAndTest = async () => {
    const res = saveBackendUrl(urlInput);
    if (!res.ok) {
      setStatusOk(false);
      setStatusMsg(res.error ?? 'Nieprawidłowy adres URL.');
      return;
    }
    setBusy(true);
    try {
      const probe = await checkBackendHealth();
      setStatusOk(probe.ok);
      setStatusMsg(
        probe.ok
          ? `Połączono z ${probe.url}`
          : `${probe.url}: ${probe.error ?? 'Brak odpowiedzi'}`,
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="flex items-center gap-1.5 font-semibold text-[#E3E8EF]">
          <Globe className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
          <span>Adres Backend API (OCR / Mail / Tower)</span>
        </span>
        <span className="font-mono text-[#8896AA] truncate max-w-[160px]" title={getActiveApiBaseUrl()}>
          {getActiveApiBaseUrl()}
        </span>
      </div>
      <div className="flex gap-1.5">
        <input
          type="url"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Domyślnie /Kapi-HTTPS-PwA/api lub np. https://api.wms.pl"
          aria-label="Bazowy URL backendu API"
          className="flex-1 min-w-0 min-h-[38px] rounded-lg bg-[#141920] border border-[#313E50] px-2.5 text-[11px] font-mono text-[#E3E8EF] placeholder:text-[#6E7D92]"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSaveAndTest()}
          className="min-h-[38px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 hover:border-[#6B9EC8] text-[11px] font-semibold text-[#E3E8EF] shrink-0 disabled:opacity-50"
        >
          {busy ? '…' : 'Zapisz / Test'}
        </button>
      </div>
      {statusMsg && (
        <div
          className={`flex items-center gap-1.5 text-[11px] ${
            statusOk ? 'text-[#3BB273]' : 'text-[#E06C6C]'
          }`}
        >
          {statusOk ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">{statusMsg}</span>
        </div>
      )}
    </div>
  );
}
