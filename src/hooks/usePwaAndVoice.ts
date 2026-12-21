import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { hasPolishVoice, isTtsMuted, setTtsMuted } from '../utils/feedback';
import { ensurePersistentStorageOnBoot } from '../utils/storageQuota';

export function usePwaAndVoice(onNotify: (kind: 'info', text: string) => void) {
  const [ttsMuted, setTtsMutedState] = useState<boolean>(() => isTtsMuted());
  const [plVoiceOk, setPlVoiceOk] = useState<boolean>(true);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const swUpdateRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    void ensurePersistentStorageOnBoot();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setUpdateAvailable(true);
      },
    });
    swUpdateRef.current = () => updateSW(true);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setPlVoiceOk(false);
      return;
    }
    const check = () => setPlVoiceOk(hasPolishVoice());
    check();
    window.speechSynthesis.addEventListener?.('voiceschanged', check);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', check);
  }, []);

  const toggleTts = () => {
    const next = !ttsMuted;
    setTtsMutedState(next);
    setTtsMuted(next);
    onNotify('info', next ? 'Wyciszono komunikaty głosowe.' : 'Włączono komunikaty głosowe (PL).');
  };

  const applyOrCheckUpdate = () => {
    if (swUpdateRef.current && updateAvailable) {
      void swUpdateRef.current();
    } else {
      onNotify('info', 'Sprawdzono dostępność aktualizacji PWA.');
    }
  };

  return { ttsMuted, plVoiceOk, updateAvailable, toggleTts, applyOrCheckUpdate };
}
