import { loadDevicePrefs, saveDevicePrefs } from '../config/devicePrefs';
import { loadAudioTuningPrefs } from './feedbackPrefs';

export type FeedbackKind = 'ok' | 'warn' | 'err';

const TTS_MUTE_STORAGE_KEY = 'kapi_tts_muted';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  return audioCtx;
}

export async function resumeAudioContext(): Promise<void> {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    await ctx.resume().catch(() => undefined);
  }
}

export function isTtsMuted(): boolean {
  try {
    if (loadDevicePrefs().audioMode === 'MUTED') return true;
    return localStorage.getItem(TTS_MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTtsMuted(muted: boolean): void {
  try {
    localStorage.setItem(TTS_MUTE_STORAGE_KEY, muted ? '1' : '0');
    saveDevicePrefs({ audioMode: muted ? 'MUTED' : 'AUTO' });
  } catch {
    // ignore storage errors
  }
  if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function hasPolishVoice(): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return true; // głosy mogą jeszcze ładować się asynchronicznie
  return voices.some((v) => v.lang.toLowerCase().startsWith('pl'));
}

export interface ScanToneStep {
  freq: number;
  startOffset: number;
  duration: number;
  wave: OscillatorType;
}

export type TonePreset = FeedbackKind | 'complete';

export function getScanFeedbackSpec(kind: TonePreset): {
  tones: readonly ScanToneStep[];
  pulseClass: string;
} {
  if (kind === 'complete') {
    return {
      tones: [
        { freq: 660, startOffset: 0, duration: 0.075, wave: 'triangle' },
        { freq: 990, startOffset: 0.075, duration: 0.075, wave: 'triangle' },
        { freq: 1320, startOffset: 0.15, duration: 0.09, wave: 'sine' },
        { freq: 1760, startOffset: 0.24, duration: 0.16, wave: 'sine' },
      ],
      pulseClass: 'pulse-ok',
    };
  }
  if (kind === 'ok') {
    return {
      tones: [
        { freq: 880, startOffset: 0, duration: 0.075, wave: 'sine' },
        { freq: 1320, startOffset: 0.08, duration: 0.115, wave: 'sine' },
      ],
      pulseClass: 'pulse-ok',
    };
  }
  if (kind === 'warn') {
    return {
      tones: [
        { freq: 580, startOffset: 0, duration: 0.09, wave: 'triangle' },
        { freq: 460, startOffset: 0.105, duration: 0.12, wave: 'triangle' },
      ],
      pulseClass: 'pulse-warn',
    };
  }
  return {
    tones: [
      { freq: 260, startOffset: 0, duration: 0.11, wave: 'sawtooth' },
      { freq: 195, startOffset: 0.135, duration: 0.15, wave: 'sawtooth' },
    ],
    pulseClass: 'pulse-err',
  };
}

export function playTone(kind: TonePreset): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const tuning = loadAudioTuningPrefs();
    const peakGain = Math.max(0.02, Math.min(0.28, 0.12 * tuning.volume));
    const durScale = tuning.toneDurationScale;
    const now = ctx.currentTime;
    const spec = getScanFeedbackSpec(kind);

    for (const step of spec.tones) {
      const scaledStart = step.startOffset * durScale;
      const scaledDur = step.duration * durScale;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = step.wave;
      osc.frequency.setValueAtTime(step.freq, now + scaledStart);
      gain.gain.setValueAtTime(0.001, now + scaledStart);
      gain.gain.linearRampToValueAtTime(peakGain, now + scaledStart + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + scaledStart + scaledDur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + scaledStart);
      osc.stop(now + scaledStart + scaledDur);
    }
  } catch {
    // brak wsparcia audio nie blokuje pracy
  }
}

export function triggerVibration(kind: TonePreset): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'complete') {
      navigator.vibrate([50, 45, 90]);
    } else if (kind === 'ok') {
      navigator.vibrate(55);
    } else if (kind === 'warn') {
      navigator.vibrate(90);
    } else {
      navigator.vibrate([70, 50, 90]);
    }
  } catch {
    // ignore
  }
}

export function speakPolish(text: string, forceMute?: boolean): void {
  const prefs = loadDevicePrefs();
  const mode = prefs.audioMode;
  if (forceMute ?? (isTtsMuted() || mode === 'OFFLINE' || mode === 'MUTED')) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    const tuning = loadAudioTuningPrefs();
    if (tuning.interruptSpeech) {
      window.speechSynthesis.cancel();
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'pl-PL';
    utterance.rate = 1.05;
    utterance.volume = tuning.volume;
    const voices = window.speechSynthesis.getVoices();
    const customVoice = prefs.selectedVoiceURI ? voices.find((v) => v.voiceURI === prefs.selectedVoiceURI) : undefined;
    const plVoice = customVoice || voices.find((v) => v.lang.toLowerCase().startsWith('pl'));
    if (plVoice) {
      utterance.voice = plVoice;
    }
    window.speechSynthesis.speak(utterance);
  } catch {
    // ignore
  }
}

export function triggerScanFeedback(
  kind: FeedbackKind,
  speechText?: string,
  opts?: { multiComplete?: boolean },
): void {
  const tonePreset: TonePreset = kind === 'ok' && opts?.multiComplete ? 'complete' : kind;
  const mode = loadDevicePrefs().audioMode;
  if (mode !== 'MUTED') {
    playTone(tonePreset);
  }
  triggerVibration(tonePreset);
  if (speechText) {
    speakPolish(speechText);
  }
}
