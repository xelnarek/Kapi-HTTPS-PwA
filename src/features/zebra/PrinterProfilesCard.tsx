import { useEffect, useState } from 'react';
import { AlertTriangle, BookmarkPlus, Trash2, Wifi } from 'lucide-react';
import {
  deleteZebraProfile,
  listZebraProfiles,
  saveZebraProfile,
} from '../../db/kapiDb';
import type {
  ZebraConfigRecord,
  ZebraDpi,
  ZebraLabelPreset,
  ZebraPrinterProfile,
} from '../../types/gate';
import { detectMixedContentWarning, validateZebraBridgeUrl } from './zebraLanBridge';
import { clampDarkness, clampSpeed } from './zplBlockRenderer';

interface PrinterProfilesCardProps {
  config: ZebraConfigRecord;
  bridgeOnline: boolean;
  pinging: boolean;
  onSaveConfig: (patch: {
    bridgeUrl?: string;
    bridgeToken?: string;
    dpi?: ZebraDpi;
    labelPreset?: ZebraLabelPreset;
    darkness?: number;
    speed?: number;
    activeProfileId?: string;
  }) => Promise<boolean>;
  onPingBridge: (url?: string, token?: string) => Promise<unknown>;
  onToast: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

const PRESETS: ZebraLabelPreset[] = ['100x150', '100x100', '50x30'];
const DPIS: ZebraDpi[] = [203, 300, 600];

export function PrinterProfilesCard({
  config,
  bridgeOnline,
  pinging,
  onSaveConfig,
  onPingBridge,
  onToast,
}: PrinterProfilesCardProps) {
  const [bridgeInput, setBridgeInput] = useState(config.bridgeUrl);
  const [bridgeTokenInput, setBridgeTokenInput] = useState(config.bridgeToken ?? '');
  const [profileName, setProfileName] = useState('');
  const [profiles, setProfiles] = useState<ZebraPrinterProfile[]>([]);
  const [darkness, setDarkness] = useState(() => clampDarkness(config.darkness));
  const [speed, setSpeed] = useState(() => clampSpeed(config.speed));

  useEffect(() => {
    setBridgeInput(config.bridgeUrl);
    setBridgeTokenInput(config.bridgeToken ?? '');
    setDarkness(clampDarkness(config.darkness));
    setSpeed(clampSpeed(config.speed));
  }, [config.bridgeUrl, config.bridgeToken, config.darkness, config.speed]);

  const reloadProfiles = async () => {
    setProfiles(await listZebraProfiles());
  };

  useEffect(() => {
    void reloadProfiles();
  }, []);

  const bridgeValidation = bridgeInput.trim() ? validateZebraBridgeUrl(bridgeInput) : null;
  const mixedWarning = config.bridgeUrl ? detectMixedContentWarning(config.bridgeUrl) : undefined;

  const handleSaveProfile = async () => {
    const cleanName = profileName.trim();
    if (!cleanName) {
      onToast('Podaj nazwę profilu drukarki.', 'warning');
      return;
    }
    if (bridgeInput.trim()) {
      const check = validateZebraBridgeUrl(bridgeInput);
      if (!check.ok) {
        onToast(check.error ?? 'Nieprawidłowy adres mostka LAN.', 'danger');
        return;
      }
    }
    const profile: ZebraPrinterProfile = {
      id: `zp-${Date.now()}`,
      name: cleanName,
      bridgeUrl: bridgeInput.trim(),
      dpi: config.dpi,
      labelPreset: config.labelPreset,
      darkness,
      speed,
      isDefault: profiles.length === 0,
      updatedAt: Date.now(),
    };
    const res = await saveZebraProfile(profile);
    if (!res.ok) {
      onToast(res.error, 'danger');
      return;
    }
    setProfileName('');
    await onSaveConfig({
      bridgeUrl: profile.bridgeUrl,
      dpi: profile.dpi,
      labelPreset: profile.labelPreset,
      darkness: profile.darkness,
      speed: profile.speed,
      activeProfileId: profile.id,
    });
    await reloadProfiles();
    onToast(`Zapisano profil drukarki: ${cleanName}`, 'info');
  };

  const applyProfile = async (p: ZebraPrinterProfile) => {
    setBridgeInput(p.bridgeUrl);
    setDarkness(clampDarkness(p.darkness));
    setSpeed(clampSpeed(p.speed));
    await onSaveConfig({
      bridgeUrl: p.bridgeUrl,
      dpi: p.dpi,
      labelPreset: p.labelPreset,
      darkness: p.darkness,
      speed: p.speed,
      activeProfileId: p.id,
    });
    onToast(`Załadowano profil: ${p.name}`, 'info');
  };

  return (
    <section className="rounded-xl bg-[#141920] border border-[#26303D] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-[#E3E8EF]">Profile drukarki i Mostek LAN</h3>
        <span className={`text-[12px] font-semibold flex items-center gap-1.5 ${bridgeOnline ? 'text-[#3BB273]' : 'text-[#97A3B4]'}`}>
          <span className={`w-2 h-2 rounded-full ${bridgeOnline ? 'bg-[#3BB273]' : 'bg-[#97A3B4]'}`} aria-hidden="true" />
          {bridgeOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      {profiles.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {profiles.map((p) => (
            <div key={p.id} className="inline-flex items-center rounded-lg border border-[#313E50] bg-[#0F1318] overflow-hidden">
              <button
                type="button"
                onClick={() => void applyProfile(p)}
                className={`min-h-[34px] px-2.5 text-[11px] font-semibold ${
                  config.activeProfileId === p.id ? 'bg-[#6B9EC81F] text-[#E3E8EF]' : 'text-[#97A3B4]'
                }`}
              >
                {p.name} ({p.dpi} DPI)
              </button>
              <button
                type="button"
                onClick={() => void deleteZebraProfile(p.id).then(reloadProfiles)}
                aria-label={`Usuń profil ${p.name}`}
                className="min-h-[34px] px-1.5 text-[#8896AA] hover:text-[#E06C6C]"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      <input
        type="url"
        value={bridgeInput}
        onChange={(e) => setBridgeInput(e.target.value)}
        placeholder="http://192.168.1.50:8080"
        className="w-full min-h-[42px] px-3 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono placeholder:text-[#738296]"
      />
      <label className="block space-y-1">
        <span className="text-[11px] text-[#8896AA] font-semibold">TOKEN MOSTKA (BEARER)</span>
        <input
          type="password"
          autoComplete="new-password"
          value={bridgeTokenInput}
          onChange={(e) => setBridgeTokenInput(e.target.value)}
          placeholder="Token skonfigurowany na serwerze Zebra"
          className="w-full min-h-[42px] px-3 rounded-lg bg-[#0F1318] border border-[#313E50] text-[13px] text-[#E3E8EF] font-mono placeholder:text-[#738296]"
        />
        <span className="block text-[10px] leading-relaxed text-[#8896AA]">Token jest przechowywany lokalnie w tej przeglądarce. Nie udostępniaj go w profilu współdzielonym.</span>
      </label>
      {bridgeValidation && !bridgeValidation.ok && (
        <p className="text-[12px] text-[#E06C6C]">{bridgeValidation.error}</p>
      )}
      {(bridgeValidation?.warning || mixedWarning) && (
        <div className="rounded-lg bg-[#D6983A]/10 border border-[#D6983A]/40 p-2.5 text-[12px] text-[#D6983A] flex gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{bridgeValidation?.warning ?? mixedWarning}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="text-[11px] text-[#8896AA] block mb-1">Rozmiar (mm)</label>
          <select
            value={config.labelPreset}
            onChange={(e) => void onSaveConfig({ labelPreset: e.target.value as ZebraLabelPreset })}
            className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]"
          >
            {PRESETS.map((p) => (
              <option key={p} value={p}>{p} mm</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[11px] text-[#8896AA] block mb-1">Rozdzielczość</label>
          <select
            value={config.dpi}
            onChange={(e) => void onSaveConfig({ dpi: Number(e.target.value) as ZebraDpi })}
            className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]"
          >
            {DPIS.map((d) => (
              <option key={d} value={d}>{d} DPI</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[11px] text-[#8896AA] block mb-1">
            Ciemność (~SD: <span className="font-mono text-[#E3E8EF]">{darkness}</span>)
          </label>
          <input
            type="range"
            min={0}
            max={30}
            value={darkness}
            onChange={(e) => {
              const v = clampDarkness(Number(e.target.value));
              setDarkness(v);
              void onSaveConfig({ darkness: v });
            }}
            className="w-full accent-[#6B9EC8]"
          />
        </div>
        <div>
          <label className="text-[11px] text-[#8896AA] block mb-1">
            Prędkość (^PR: <span className="font-mono text-[#E3E8EF]">{speed}</span>)
          </label>
          <input
            type="range"
            min={2}
            max={14}
            value={speed}
            onChange={(e) => {
              const v = clampSpeed(Number(e.target.value));
              setSpeed(v);
              void onSaveConfig({ speed: v });
            }}
            className="w-full accent-[#6B9EC8]"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void onSaveConfig({ bridgeUrl: bridgeInput, bridgeToken: bridgeTokenInput, darkness, speed })}
          className="min-h-[42px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF]"
        >
          Zapisz ustawienia
        </button>
        <button
          type="button"
          disabled={pinging || !bridgeInput.trim()}
          onClick={() => void onSaveConfig({ bridgeUrl: bridgeInput, bridgeToken: bridgeTokenInput }).then((ok) => { if (ok) void onPingBridge(bridgeInput, bridgeTokenInput); })}
          className="min-h-[42px] rounded-lg bg-[#1B222C] border border-[#313E50] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-1.5 disabled:opacity-50"
        >
          <Wifi className={`w-4 h-4 ${pinging ? 'text-[#6B9EC8]' : 'text-[#97A3B4]'}`} aria-hidden="true" />
          <span>{pinging ? 'Test...' : 'Testuj ping'}</span>
        </button>
      </div>

      <div className="flex gap-2 pt-1 border-t border-[#26303D]">
        <input
          value={profileName}
          onChange={(e) => setProfileName(e.target.value)}
          placeholder="Nazwa profilu (np. Rampa 1 ZD421)"
          className="flex-1 min-w-0 min-h-[40px] px-2.5 rounded-lg bg-[#0F1318] border border-[#313E50] text-[12px] text-[#E3E8EF]"
        />
        <button
          type="button"
          onClick={() => void handleSaveProfile()}
          className="min-h-[40px] px-3 rounded-lg bg-[#1B222C] border border-[#6B9EC8]/60 text-[12px] font-semibold text-[#6B9EC8] flex items-center gap-1 shrink-0"
        >
          <BookmarkPlus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Zapisz profil</span>
        </button>
      </div>
    </section>
  );
}
