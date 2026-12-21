import { useState } from 'react';
import { Keyboard, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  applyHidProfilePreset,
  DEFAULT_HID_CONFIG,
  HID_READER_PROFILES,
  loadHidConfig,
  parseHidRawScan,
  saveHidConfig,
  type HidReaderProfileId,
  type HidScannerConfig,
  type HidSuffixMode,
} from '../../services/hidConfig';
import { classifySingleToken } from '../../utils/awbValidator';

interface HidSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onNotify?: (kind: 'ok' | 'warn' | 'err' | 'info', text: string) => void;
}

const SUFFIX_MODES: Array<{ id: HidSuffixMode; label: string }> = [
  { id: 'ENTER', label: 'Enter' },
  { id: 'TAB', label: 'Tab' },
  { id: 'CR', label: 'CR (\\r)' },
  { id: 'LF', label: 'LF (\\n)' },
  { id: 'CRLF', label: 'CRLF' },
  { id: 'CUSTOM', label: 'Własny' },
];

export function HidSettingsModal({ open, onClose, onNotify }: HidSettingsModalProps) {
  const [cfg, setCfg] = useState<HidScannerConfig>(() => loadHidConfig());
  const [probeInput, setProbeInput] = useState(']C1003404341234567892');

  if (!open) return null;

  const updateCfg = (patch: Partial<HidScannerConfig>) => {
    const next = saveHidConfig(patch);
    setCfg(next);
  };

  const handleProfile = (profileId: HidReaderProfileId) => {
    const next = applyHidProfilePreset(profileId);
    setCfg(next);
    onNotify?.('info', `Zastosowano profil czytnika HID: ${HID_READER_PROFILES[profileId].label}`);
  };

  const parsedHid = parseHidRawScan(probeInput, cfg);
  const awbPreview = parsedHid.normalized
    ? classifySingleToken(parsedHid.normalized, parsedHid.normalized, { isBarcode: true })
    : null;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 bg-[#0B0E12]/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Konfiguracja czytnika HID (USB / Bluetooth)"
      data-hid-block="true"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-2xl bg-[#141920] border border-[#313E50] p-4 shadow-2xl space-y-3.5 text-[12px]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Keyboard className="w-4 h-4 text-[#6B9EC8] shrink-0" aria-hidden="true" />
            <h2 className="text-[15px] font-bold text-[#E3E8EF] truncate">Profil skanera HID</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij profil HID"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#8896AA] hover:text-[#E3E8EF] hover:bg-[#1B222C]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <section className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8896AA]">
            Profil urządzenia
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(HID_READER_PROFILES) as HidReaderProfileId[]).map((pid) => {
              const p = HID_READER_PROFILES[pid];
              const active = cfg.profile === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => handleProfile(pid)}
                  aria-pressed={active}
                  className={`min-h-[42px] px-2.5 py-1.5 rounded-xl border text-left transition-colors ${
                    active
                      ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                      : 'bg-[#0F1318] border-[#26303D] text-[#97A3B4] hover:text-[#E3E8EF]'
                  }`}
                >
                  <div className="font-semibold text-[11px] truncate">{p.label}</div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#8896AA]">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
            <span>Prefiks, sufiks i AIM</span>
          </div>

          <label className="flex items-center justify-between gap-2 cursor-pointer">
            <span className="text-[#E3E8EF]">Usuwaj identyfikator AIM (np. ]C1, ]E0, ]d2)</span>
            <input
              type="checkbox"
              checked={cfg.stripAimIdentifier}
              onChange={(e) => updateCfg({ stripAimIdentifier: e.target.checked })}
              className="w-4 h-4 accent-[#6B9EC8]"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label className="flex items-center gap-1.5 text-[11px] text-[#97A3B4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.prefixEnabled}
                  onChange={(e) => updateCfg({ prefixEnabled: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[#6B9EC8]"
                />
                <span>Prefiks do zdjęcia</span>
              </label>
              <input
                type="text"
                value={cfg.prefix}
                disabled={!cfg.prefixEnabled}
                onChange={(e) => updateCfg({ prefix: e.target.value })}
                placeholder="np. STX lub #"
                className="w-full min-h-[36px] rounded-lg bg-[#141920] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF] disabled:opacity-40"
              />
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-1.5 text-[11px] text-[#97A3B4] cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.suffixEnabled}
                  onChange={(e) => updateCfg({ suffixEnabled: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[#6B9EC8]"
                />
                <span>Sufiks tekstowy</span>
              </label>
              <input
                type="text"
                value={cfg.suffix}
                disabled={!cfg.suffixEnabled}
                onChange={(e) => updateCfg({ suffix: e.target.value })}
                placeholder="np. ;;"
                className="w-full min-h-[36px] rounded-lg bg-[#141920] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF] disabled:opacity-40"
              />
            </div>
          </div>

          <div className="space-y-1">
            <span className="block text-[11px] text-[#8896AA]">Znak końca odczytu</span>
            <div className="grid grid-cols-3 gap-1">
              {SUFFIX_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => updateCfg({ suffixMode: m.id })}
                  className={`min-h-[34px] rounded-lg border text-[11px] font-semibold ${
                    cfg.suffixMode === m.id
                      ? 'bg-[#6B9EC8]/15 border-[#6B9EC8] text-[#E3E8EF]'
                      : 'bg-[#141920] border-[#26303D] text-[#8896AA]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 pt-1">
            <label className="space-y-1">
              <span className="block text-[11px] text-[#8896AA] tabular-nums">
                Timeout znaków: <strong className="text-[#E3E8EF]">{cfg.interCharTimeoutMs} ms</strong>
              </span>
              <input
                type="range"
                min={25}
                max={120}
                step={5}
                value={cfg.interCharTimeoutMs}
                onChange={(e) => updateCfg({ interCharTimeoutMs: Number(e.target.value) })}
                className="w-full accent-[#6B9EC8]"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[11px] text-[#8896AA] tabular-nums">
                Okno duplikatu: <strong className="text-[#E3E8EF]">{cfg.duplicateWindowMs} ms</strong>
              </span>
              <input
                type="range"
                min={0}
                max={5000}
                step={250}
                value={cfg.duplicateWindowMs}
                onChange={(e) => updateCfg({ duplicateWindowMs: Number(e.target.value) })}
                className="w-full accent-[#6B9EC8]"
              />
            </label>
          </div>
        </section>

        <section className="rounded-xl bg-[#0F1318] border border-[#26303D] p-3 space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#8896AA]">
            Test dekodowania RAW → AWB
          </div>
          <input
            type="text"
            value={probeInput}
            onChange={(e) => setProbeInput(e.target.value)}
            placeholder="Wpisz lub zeskanuj próbny ciąg z czytnika…"
            className="w-full min-h-[38px] rounded-lg bg-[#141920] border border-[#313E50] px-2.5 font-mono text-[12px] text-[#E3E8EF]"
          />
          <div className="rounded-lg bg-[#141920] border border-[#26303D] p-2 font-mono text-[11px] space-y-0.5 text-[#97A3B4]">
            <div>RAW: <span className="text-[#E3E8EF]">{parsedHid.raw || '—'}</span></div>
            <div>
              AIM: <span className="text-[#6B9EC8]">{parsedHid.aimIdentifier ?? 'brak'}</span>
              {parsedHid.symbologyHint ? ` (${parsedHid.symbologyHint})` : ''}
            </div>
            <div>Znormalizowany: <span className="text-[#E3E8EF]">{parsedHid.normalized || '—'}</span></div>
            {awbPreview && (
              <div>
                Klasyfikacja: <span className="text-[#3BB273]">{awbPreview.carrier}</span> ·{' '}
                <span className="text-[#E3E8EF]">{awbPreview.validationStatus}</span>
              </div>
            )}
          </div>
        </section>

        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setCfg(saveHidConfig(DEFAULT_HID_CONFIG))}
            className="min-h-[40px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#97A3B4] hover:text-[#E3E8EF] flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Domyślne</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-5 rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] text-[12px] font-bold"
          >
            Gotowe
          </button>
        </div>
      </div>
    </div>
  );
}
