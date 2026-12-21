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

export function playTone(kind: FeedbackKind): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const tuning = loadAudioTuningPrefs();
    const peakGain = Math.max(0.02, Math.min(0.25, 0.1 * tuning.volume));
    const durScale = tuning.toneDurationScale;
    const now = ctx.currentTime;

    const beep = (freq: number, startOffset: number, duration: number) => {
      const scaledStart = startOffset * durScale;
      const scaledDur = duration * durScale;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'err' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(freq, now + scaledStart);
      gain.gain.setValueAtTime(peakGain, now + scaledStart);
      gain.gain.exponentialRampToValueAtTime(0.001, now + scaledStart + scaledDur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + scaledStart);
      osc.stop(now + scaledStart + scaledDur);
    };

    if (kind === 'ok') {
      beep(880, 0, 0.09);
    } else if (kind === 'warn') {
      beep(520, 0, 0.14);
    } else {
      beep(260, 0, 0.11);
      beep(210, 0.14, 0.14);
    }
  } catch {
    // brak wsparcia audio nie blokuje pracy
  }
}

export function triggerVibration(kind: FeedbackKind): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'ok') {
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

export function triggerScanFeedback(kind: FeedbackKind, speechText?: string): void {
  const mode = loadDevicePrefs().audioMode;
  if (mode !== 'MUTED') {
    playTone(kind);
  }
  triggerVibration(kind);
  if (speechText) {
    speakPolish(speechText);
  }
}
