export interface AudioTuningPrefs {
  volume: number;
  toneDurationScale: number;
  interruptSpeech: boolean;
}

const AUDIO_TUNING_KEY = 'kapi_audio_tuning_v1';

export const DEFAULT_AUDIO_TUNING: AudioTuningPrefs = {
  volume: 0.85,
  toneDurationScale: 1.0,
  interruptSpeech: true,
};

export function sanitizeAudioTuningPrefs(raw: unknown): AudioTuningPrefs {
  const src = raw && typeof raw === 'object' ? (raw as Partial<AudioTuningPrefs>) : {};
  const volNum = Number(src.volume);
  const scaleNum = Number(src.toneDurationScale);
  return {
    volume: Number.isFinite(volNum) ? Math.min(1, Math.max(0.2, Math.round(volNum * 20) / 20)) : 0.85,
    toneDurationScale: Number.isFinite(scaleNum)
      ? Math.min(1.6, Math.max(0.7, Math.round(scaleNum * 10) / 10))
      : 1.0,
    interruptSpeech: typeof src.interruptSpeech === 'boolean' ? src.interruptSpeech : true,
  };
}

export function loadAudioTuningPrefs(): AudioTuningPrefs {
  try {
    if (typeof window === 'undefined') return DEFAULT_AUDIO_TUNING;
    const raw = window.localStorage.getItem(AUDIO_TUNING_KEY);
    if (!raw) return DEFAULT_AUDIO_TUNING;
    return sanitizeAudioTuningPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_AUDIO_TUNING;
  }
}

export function saveAudioTuningPrefs(patch: Partial<AudioTuningPrefs>): AudioTuningPrefs {
  const next = sanitizeAudioTuningPrefs({ ...loadAudioTuningPrefs(), ...patch });
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(AUDIO_TUNING_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
  return next;
}
