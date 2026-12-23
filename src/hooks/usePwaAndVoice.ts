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
      return;
    }
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      onNotify('info', 'Ta przeglądarka nie obsługuje aktualizacji PWA.');
      return;
    }
    if (!navigator.onLine) {
      onNotify('info', 'Brak sieci — sprawdzę aktualizację po powrocie połączenia.');
      return;
    }
    void navigator.serviceWorker
      .getRegistration()
      .then(async (reg) => {
        if (!reg) {
          onNotify('info', 'Service Worker nie jest aktywny w tym trybie podglądu.');
          return;
        }
        await reg.update();
        if (reg.waiting) {
          setUpdateAvailable(true);
          onNotify('info', 'Znaleziono nową wersję aplikacji — kliknij „Odśwież”.');
        } else {
          onNotify('info', 'Masz aktualną wersję aplikacji.');
        }
      })
      .catch(() => {
        onNotify('info', 'Nie udało się teraz sprawdzić aktualizacji PWA.');
      });
  };

  return { ttsMuted, plVoiceOk, updateAvailable, toggleTts, applyOrCheckUpdate };
}
