import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Play, Volume2, VolumeX, X, AlertTriangle } from 'lucide-react';
import {
  type AudioMode,
  type DevicePrefs,
  loadDevicePrefs,
  saveDevicePrefs,
  subscribeDevicePrefs,
} from '../config/devicePrefs';
import { playTone, resumeAudioContext, speakPolish } from '../utils/feedback';
import {
  type AudioTuningPrefs,
  loadAudioTuningPrefs,
  saveAudioTuningPrefs,
} from '../utils/feedbackPrefs';

interface VoiceSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onToast?: (msg: string, tone?: 'info' | 'warning' | 'danger') => void;
}

export function VoiceSettingsModal({ open, onClose, onToast }: VoiceSettingsModalProps) {
  const [prefs, setPrefs] = useState<DevicePrefs>(() => loadDevicePrefs());
  const [tuning, setTuning] = useState<AudioTuningPrefs>(() => loadAudioTuningPrefs());
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [hasLoadedVoices, setHasLoadedVoices] = useState(false);

  useEffect(() => {
    return subscribeDevicePrefs((next) => setPrefs(next));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const available = window.speechSynthesis.getVoices();
      if (available.length > 0) {
        setVoices(available);
        setHasLoadedVoices(true);
      }
    };

    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);

    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  if (!open) return null;

  const polishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('pl'));
  const hasPlVoice = polishVoices.length > 0;

  const handleAudioModeChange = (mode: AudioMode) => {
    saveDevicePrefs({ audioMode: mode });
  };

  const handleSelectVoice = (uri: string) => {
    saveDevicePrefs({ selectedVoiceURI: uri });
  };

  const handleTogglePref = (key: 'speakSector' | 'speakCarrier' | 'speakWarnings') => {
    saveDevicePrefs({ [key]: !prefs[key] });
  };

  const runSoundTest = async (kind: 'ok' | 'warn' | 'err') => {
    await resumeAudioContext();
    playTone(kind);
  };

  const runVoiceTest = async () => {
    await resumeAudioContext();
    speakPolish('KapiKluska WMS. Sektor Paton. Zeskanowano pomyślnie.', false);
    onToast?.('Odtwarzanie próbki głosu...', 'info');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Ustawienia głosu i dźwięku"
      data-hid-block="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#0F1318] border border-[#26303D] shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
        {/* Nagłówek */}
        <div className="px-4 py-3.5 border-b border-[#26303D] flex items-center justify-between shrink-0 bg-[#141920]">
          <div className="flex items-center gap-2.5">
            <Volume2 className="w-5 h-5 text-[#6B9EC8]" aria-hidden="true" />
            <div>
              <h2 className="text-[15px] font-bold text-[#E3E8EF]">Ustawienia głosu (TTS)</h2>
              <p className="text-[11px] text-[#8896AA]">Dźwięki, syntezator mowy i komunikaty operacyjne</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#97A3B4] hover:text-[#E3E8EF] hover:bg-[#1B222C]"
            aria-label="Zamknij ustawienia głosu"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Zawartość */}
        <div className="p-4 overflow-y-auto space-y-4 text-[13px]">
          {/* Tryb audio */}
          <section className="space-y-2">
            <h3 className="text-[12px] font-semibold text-[#8896AA] uppercase tracking-wider">Tryb audio</h3>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => handleAudioModeChange('AUTO')}
                className={`min-h-[44px] p-2 rounded-xl border flex flex-col items-center justify-center text-center transition-colors ${
                  prefs.audioMode === 'AUTO'
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
                }`}
              >
                <span className="font-semibold text-[12px]">AUTO</span>
                <span className="text-[10px] text-[#6E7D92]">Głos + tony</span>
              </button>
              <button
                type="button"
                onClick={() => handleAudioModeChange('OFFLINE')}
                className={`min-h-[44px] p-2 rounded-xl border flex flex-col items-center justify-center text-center transition-colors ${
                  prefs.audioMode === 'OFFLINE'
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
                }`}
              >
                <span className="font-semibold text-[12px]">OFFLINE</span>
                <span className="text-[10px] text-[#6E7D92]">Tylko sygnały</span>
              </button>
              <button
                type="button"
                onClick={() => handleAudioModeChange('MUTED')}
                className={`min-h-[44px] p-2 rounded-xl border flex flex-col items-center justify-center text-center transition-colors ${
                  prefs.audioMode === 'MUTED'
                    ? 'bg-[#1B222C] border-[#6B9EC8] text-[#E3E8EF]'
                    : 'bg-[#141920] border-[#26303D] text-[#8896AA] hover:text-[#E3E8EF]'
                }`}
              >
                <span className="font-semibold text-[12px] flex items-center gap-1">
                  <VolumeX className="w-3.5 h-3.5 text-[#E06C6C]" aria-hidden="true" />
                  CISZA
                </span>
                <span className="text-[10px] text-[#6E7D92]">Wyciszony</span>
              </button>
            </div>
          </section>

          {/* Głos lektora */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-[#8896AA] uppercase tracking-wider">Głos syntezatora</h3>
              <span className="text-[11px] text-[#6E7D92]">
                {polishVoices.length > 0 ? `${polishVoices.length} polskie` : 'brak pl-PL'}
              </span>
            </div>

            {hasLoadedVoices && !hasPlVoice && (
              <div className="p-2.5 rounded-xl bg-[#D6983A]/10 border border-[#D6983A]/30 flex items-start gap-2 text-[#D6983A] text-[12px]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  Przeglądarka nie udostępnia polskiego głosu (pl-PL). System automatycznie użyje wbudowanych sygnałów audio.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="voice-select" className="sr-only">Wybierz głos</label>
              <select
                id="voice-select"
                value={prefs.selectedVoiceURI || ''}
                onChange={(e) => handleSelectVoice(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#141920] border border-[#313E50] text-[#E3E8EF] text-[12px]"
              >
                <option value="">Automatyczny polski głos (domyślny)</option>
                {polishVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
                {voices
                  .filter((v) => !v.lang.toLowerCase().startsWith('pl'))
                  .slice(0, 15)
                  .map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
              </select>
            </div>
          </section>

          {/* Testy audio */}
          <section className="space-y-2">
            <h3 className="text-[12px] font-semibold text-[#8896AA] uppercase tracking-wider">Testy dźwięków i głosu</h3>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => void runSoundTest('ok')}
                className="min-h-[42px] px-2 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#3BB273] text-[12px] font-semibold text-[#3BB273] flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sukces</span>
              </button>
              <button
                type="button"
                onClick={() => void runSoundTest('warn')}
                className="min-h-[42px] px-2 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#D6983A] text-[12px] font-semibold text-[#D6983A] flex items-center justify-center gap-1.5"
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Duplikat</span>
              </button>
              <button
                type="button"
                onClick={() => void runSoundTest('err')}
                className="min-h-[42px] px-2 rounded-xl bg-[#141920] border border-[#26303D] hover:border-[#E06C6C] text-[12px] font-semibold text-[#E06C6C] flex items-center justify-center gap-1.5"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Błąd</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void runVoiceTest()}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#1B222C] border border-[#313E50] hover:border-[#6B9EC8] text-[12px] font-semibold text-[#E3E8EF] flex items-center justify-center gap-2"
            >
              <Play className="w-3.5 h-3.5 text-[#6B9EC8]" aria-hidden="true" />
              <span>Odtwórz test mowy (próbka)</span>
            </button>
          </section>

          {/* Opcje komunikatów */}
          <section className="space-y-2 pt-1">
            <h3 className="text-[12px] font-semibold text-[#8896AA] uppercase tracking-wider">Elementy do odczytu</h3>
            <div className="space-y-1.5 rounded-xl bg-[#141920] border border-[#26303D] p-3">
              <label className="flex items-center justify-between cursor-pointer py-1">
                <span className="text-[#E3E8EF]">Czytaj nazwę sektora</span>
                <input
                  type="checkbox"
                  checked={prefs.speakSector}
                  onChange={() => handleTogglePref('speakSector')}
                  className="w-4 h-4 accent-[#6B9EC8]"
                />
              </label>
              <div className="border-t border-[#26303D]" />
              <label className="flex items-center justify-between cursor-pointer py-1">
                <span className="text-[#E3E8EF]">Czytaj firmę kurierską</span>
                <input
                  type="checkbox"
                  checked={prefs.speakCarrier}
                  onChange={() => handleTogglePref('speakCarrier')}
                  className="w-4 h-4 accent-[#6B9EC8]"
                />
              </label>
              <div className="border-t border-[#26303D]" />
              <label className="flex items-center justify-between cursor-pointer py-1">
                <span className="text-[#E3E8EF]">Czytaj ostrzeżenia (duplikat, termin)</span>
                <input
                  type="checkbox"
                  checked={prefs.speakWarnings}
                  onChange={() => handleTogglePref('speakWarnings')}
                  className="w-4 h-4 accent-[#6B9EC8]"
                />
              </label>
              <div className="border-t border-[#26303D]" />
              <label className="flex items-center justify-between cursor-pointer py-1">
                <span className="text-[#E3E8EF]">Przerywaj poprzednią mowę przy nowym skanie</span>
                <input
                  type="checkbox"
                  checked={tuning.interruptSpeech}
                  onChange={(e) => setTuning(saveAudioTuningPrefs({ interruptSpeech: e.target.checked }))}
                  className="w-4 h-4 accent-[#6B9EC8]"
                />
              </label>
            </div>
          </section>

          <section className="space-y-2 rounded-xl bg-[#141920] border border-[#26303D] p-3">
            <label className="block space-y-1">
              <div className="flex justify-between text-[12px]">
                <span className="text-[#E3E8EF]">Głośność tonów i lektora</span>
                <span className="font-mono text-[#6B9EC8]">{Math.round(tuning.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={20}
                max={100}
                step={5}
                value={Math.round(tuning.volume * 100)}
                onChange={(e) => setTuning(saveAudioTuningPrefs({ volume: Number(e.target.value) / 100 }))}
                className="w-full accent-[#6B9EC8]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[12px]">
                <span className="text-[#E3E8EF]">Długość sygnału dźwiękowego</span>
                <span className="font-mono text-[#6B9EC8]">{tuning.toneDurationScale.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={7}
                max={16}
                step={1}
                value={Math.round(tuning.toneDurationScale * 10)}
                onChange={(e) =>
                  setTuning(saveAudioTuningPrefs({ toneDurationScale: Number(e.target.value) / 10 }))
                }
                className="w-full accent-[#6B9EC8]"
              />
            </label>
          </section>
        </div>

        {/* Stopka */}
        <div className="p-3 bg-[#141920] border-t border-[#26303D] shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-xl bg-[#6B9EC8] hover:bg-[#82B0D6] text-[#0B0E12] font-bold text-[13px] flex items-center justify-center gap-1.5 transition-colors"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            <span>Gotowe</span>
          </button>
        </div>
      </div>
    </div>
  );
}
