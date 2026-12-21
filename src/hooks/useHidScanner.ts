import { useEffect } from 'react';
import {
  DEFAULT_HID_CONFIG,
  loadHidConfig,
  parseHidRawScan,
  type HidScannerConfig,
  type ParsedHidScan,
} from '../services/hidConfig';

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
  lastCompletedRaw?: string;
  lastCompletedAt?: number;
  lastTerminatorKey?: string;
  lastTerminatorAt?: number;
}

export interface HidProcessResult {
  completedCode: string | null;
  parsedScan?: ParsedHidScan;
  duplicateSuppressed?: boolean;
  activeBurst: boolean;
}

type HidScanConsumer = {
  id: number;
  priority: number;
  handler: (code: string, meta?: ParsedHidScan) => void;
};

let nextConsumerId = 1;
const consumers: HidScanConsumer[] = [];

export function registerHidConsumer(
  priority: number,
  handler: (code: string, meta?: ParsedHidScan) => void,
): () => void {
  const id = nextConsumerId++;
  consumers.push({ id, priority, handler });
  consumers.sort((a, b) => b.priority - a.priority);
  return () => {
    const idx = consumers.findIndex((c) => c.id === id);
    if (idx >= 0) consumers.splice(idx, 1);
  };
}

export function dispatchHidScanToTopConsumer(code: string, meta?: ParsedHidScan): boolean {
  if (consumers.length === 0) return false;
  const top = consumers[0];
  top.handler(code, meta);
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

function isTerminatorKey(key: string, config: HidScannerConfig): boolean {
  if (key === 'Enter' || key === '\r' || key === '\n') {
    return (
      config.suffixMode === 'ENTER' ||
      config.suffixMode === 'CR' ||
      config.suffixMode === 'LF' ||
      config.suffixMode === 'CRLF' ||
      config.suffixMode === 'CUSTOM'
    );
  }
  if (key === 'Tab') {
    return config.suffixMode === 'TAB' || config.suffixMode === 'ENTER';
  }
  return false;
}

export function finalizeHidBurst(
  state: HidBufferState,
  nowMs: number,
  config: HidScannerConfig = DEFAULT_HID_CONFIG,
): HidProcessResult {
  const len = state.chars.length;
  const maxGap = config.interCharTimeoutMs || HID_MAX_GAP_MS;
  const maxAvg = config.maxAvgMs || HID_MAX_AVG_MS;
  const minLen = config.minLength || HID_MIN_LENGTH;

  if (len >= minLen && state.timestamps.length === len) {
    const span = state.timestamps[len - 1] - state.timestamps[0];
    const avg = len > 1 ? span / (len - 1) : 0;
    const lastGap = nowMs - state.timestamps[len - 1];
    if (avg <= maxAvg && lastGap <= maxGap + 35) {
      const rawChars = state.chars;
      state.chars = '';
      state.timestamps = [];
      const parsed = parseHidRawScan(rawChars, config);
      const code = parsed.normalized;
      if (!code || code.length < minLen) {
        return { completedCode: null, activeBurst: false };
      }
      if (
        config.duplicateWindowMs > 0 &&
        state.lastCompletedRaw === code &&
        typeof state.lastCompletedAt === 'number' &&
        nowMs - state.lastCompletedAt < config.duplicateWindowMs
      ) {
        return {
          completedCode: null,
          parsedScan: parsed,
          duplicateSuppressed: true,
          activeBurst: true,
        };
      }
      state.lastCompletedRaw = code;
      state.lastCompletedAt = nowMs;
      return { completedCode: code, parsedScan: parsed, activeBurst: true };
    }
  }
  state.chars = '';
  state.timestamps = [];
  return { completedCode: null, activeBurst: false };
}

/**
 * Przetwarza pojedyncze zdarzenie klawiatury w buforze skanera HID keyboard-wedge.
 * Wywołuje preventDefault() WYŁĄCZNIE gdy bufor zawiera aktywny burst HID.
 */
export function processHidKeyEvent(
  state: HidBufferState,
  ev: HidKeyEventLike,
  nowMs: number = typeof ev.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : Date.now(),
  config: HidScannerConfig = DEFAULT_HID_CONFIG,
): HidProcessResult {
  if (ev.ctrlKey || ev.altKey || ev.metaKey) {
    state.chars = '';
    state.timestamps = [];
    return { completedCode: null, activeBurst: false };
  }

  // Ochrona przed podwojonym \n zaraz po \r w trybie CRLF
  if (
    config.suffixMode === 'CRLF' &&
    (ev.key === '\n' || ev.key === 'Enter') &&
    state.chars.length === 0 &&
    state.lastTerminatorKey === '\r' &&
    typeof state.lastTerminatorAt === 'number' &&
    nowMs - state.lastTerminatorAt < 40
  ) {
    ev.preventDefault?.();
    return { completedCode: null, activeBurst: false };
  }

  if (isTerminatorKey(ev.key, config)) {
    state.lastTerminatorKey = ev.key;
    state.lastTerminatorAt = nowMs;
    const res = finalizeHidBurst(state, nowMs, config);
    if (res.activeBurst) {
      ev.preventDefault?.();
    }
    return res;
  }

  // Ignoruj klawisze sterujące (Shift, Escape, strzałki, F1-F12 itp.)
  if (ev.key.length !== 1) {
    return { completedCode: null, activeBurst: false };
  }

  const maxGap = config.interCharTimeoutMs || HID_MAX_GAP_MS;
  const lastTs = state.timestamps.length > 0 ? state.timestamps[state.timestamps.length - 1] : null;
  if (lastTs !== null && nowMs - lastTs > maxGap) {
    state.chars = ev.key;
    state.timestamps = [nowMs];
    return { completedCode: null, activeBurst: false };
  }

  state.chars += ev.key;
  state.timestamps.push(nowMs);

  // Obsługa jawnego niestandardowego sufiksu znakowego (np. '|', '#' lub ';;')
  if (
    config.suffixMode === 'CUSTOM' &&
    config.suffixEnabled &&
    config.suffix.length > 0 &&
    state.chars.endsWith(config.suffix)
  ) {
    const res = finalizeHidBurst(state, nowMs, config);
    if (res.activeBurst) {
      ev.preventDefault?.();
    }
    return res;
  }

  const activeBurst = state.chars.length >= 2;
  if (activeBurst) {
    ev.preventDefault?.();
  }
  return { completedCode: null, activeBurst };
}

export function useHidConsumer(
  enabled: boolean,
  priority: number,
  onScan: (code: string, meta?: ParsedHidScan) => void,
): void {
  useEffect(() => {
    if (!enabled) return;
    return registerHidConsumer(priority, onScan);
  }, [enabled, priority, onScan]);
}

export function useHidScanner(
  enabled: boolean,
  onFallbackScan?: (code: string, meta?: ParsedHidScan) => void,
): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const state = createHidBuffer();
    let flushTimer: ReturnType<typeof setTimeout> | null = null;

    const clearFlushTimer = () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
    };

    const emitResult = (res: HidProcessResult) => {
      if (res.completedCode) {
        const handled = dispatchHidScanToTopConsumer(res.completedCode, res.parsedScan);
        if (!handled && onFallbackScan) {
          onFallbackScan(res.completedCode, res.parsedScan);
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isHidTargetBlocked(document)) {
        clearFlushTimer();
        state.chars = '';
        state.timestamps = [];
        return;
      }
      const cfg = loadHidConfig();
      const now = performance.now();
      const res = processHidKeyEvent(state, e, now, cfg);
      if (res.completedCode || res.duplicateSuppressed) {
        clearFlushTimer();
        emitResult(res);
        return;
      }
      if (state.chars.length >= 2) {
        clearFlushTimer();
        // Bezpieczny timeout końca burstu dla czytników skonfigurowanych bez Enter/Tab
        flushTimer = setTimeout(() => {
          if (state.chars.length >= cfg.minLength) {
            const timedOut = finalizeHidBurst(state, performance.now(), loadHidConfig());
            emitResult(timedOut);
          } else {
            state.chars = '';
            state.timestamps = [];
          }
        }, Math.max(90, cfg.interCharTimeoutMs + 35));
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearFlushTimer();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled, onFallbackScan]);
}
