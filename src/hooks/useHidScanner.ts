import { useEffect } from 'react';

export const HID_MAX_GAP_MS = 65;
export const HID_MAX_AVG_MS = 50;
export const HID_MIN_LENGTH = 6;

export interface HidKeyEventLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  timeStamp?: number;
  preventDefault?: () => void;
}

export interface HidBufferState {
  chars: string;
  timestamps: number[];
}

type HidScanConsumer = {
  id: number;
  priority: number;
  handler: (code: string) => void;
};

let nextConsumerId = 1;
const consumers: HidScanConsumer[] = [];

export function registerHidConsumer(priority: number, handler: (code: string) => void): () => void {
  const id = nextConsumerId++;
  consumers.push({ id, priority, handler });
  consumers.sort((a, b) => b.priority - a.priority);
  return () => {
    const idx = consumers.findIndex((c) => c.id === id);
    if (idx >= 0) consumers.splice(idx, 1);
  };
}

export function dispatchHidScanToTopConsumer(code: string): boolean {
  if (consumers.length === 0) return false;
  const top = consumers[0];
  top.handler(code);
  return true;
}

export function isHidTargetBlocked(doc: Document | undefined): boolean {
  if (!doc) return true;
  if (doc.querySelector('[data-hid-block="true"]')) return true;

  const active = doc.activeElement as HTMLElement | null;
  if (!active) return false;
  if (active.dataset?.hidTarget === 'true') return false;
  if (active.dataset?.rawZplEditor === 'true') return true;

  const tag = active.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
    return true;
  }
  return false;
}

export function createHidBuffer(): HidBufferState {
  return { chars: '', timestamps: [] };
}

/**
 * Przetwarza pojedyncze zdarzenie klawiatury w buforze skanera HID keyboard-wedge.
 * Wywoluje preventDefault() WYLACZNIE gdy bufor zawiera aktywny burst HID.
 */
export function processHidKeyEvent(
  state: HidBufferState,
  ev: HidKeyEventLike,
  nowMs: number = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : Date.now(),
): { completedCode: string | null; activeBurst: boolean } {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) {
    state.chars = '';
    state.timestamps = [];
    return { completedCode: null, activeBurst: false };
  }

  if (ev.key === 'Enter' || ev.key === 'Tab') {
    const len = state.chars.length;
    if (len >= HID_MIN_LENGTH && state.timestamps.length === len) {
      const span = state.timestamps[len - 1] - state.timestamps[0];
      const avg = len > 1 ? span / (len - 1) : 0;
      const lastGap = nowMs - state.timestamps[len - 1];
      if (avg <= HID_MAX_AVG_MS && lastGap <= HID_MAX_GAP_MS) {
        const code = state.chars.trim();
        state.chars = '';
        state.timestamps = [];
        ev.preventDefault?.();
        return { completedCode: code, activeBurst: true };
      }
    }
    state.chars = '';
    state.timestamps = [];
    return { completedCode: null, activeBurst: false };
  }

  // Ignoruj klawisze sterujace (Shift, Escape, strzalki, F1-F12 itp.)
  if (ev.key.length !== 1) {
    return { completedCode: null, activeBurst: false };
  }

  const lastTs = state.timestamps.length > 0 ? state.timestamps[state.timestamps.length - 1] : null;
  if (lastTs !== null && nowMs - lastTs > HID_MAX_GAP_MS) {
    state.chars = ev.key;
    state.timestamps = [nowMs];
    return { completedCode: null, activeBurst: false };
  }

  state.chars += ev.key;
  state.timestamps.push(nowMs);
  const activeBurst = state.chars.length >= 2;
  if (activeBurst) {
    ev.preventDefault?.();
  }
  return { completedCode: null, activeBurst };
}

export function useHidConsumer(enabled: boolean, priority: number, onScan: (code: string) => void): void {
  useEffect(() => {
    if (!enabled) return;
    return registerHidConsumer(priority, onScan);
  }, [enabled, priority, onScan]);
}

export function useHidScanner(enabled: boolean, onFallbackScan?: (code: string) => void): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const state = createHidBuffer();

    const onKeyDown = (e: KeyboardEvent) => {
      if (isHidTargetBlocked(document)) {
        state.chars = '';
        state.timestamps = [];
        return;
      }
      const res = processHidKeyEvent(state, e, performance.now());
      if (res.completedCode) {
        const handled = dispatchHidScanToTopConsumer(res.completedCode);
        if (!handled && onFallbackScan) {
          onFallbackScan(res.completedCode);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled, onFallbackScan]);
}
