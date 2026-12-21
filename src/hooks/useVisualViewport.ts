import { useEffect, useState } from 'react';

export interface VisualViewportState {
  keyboardOffset: number;
  isKeyboardOpen: boolean;
}

/**
 * Monitoruje visualViewport przeglądarki (klawiatura Android / iOS),
 * ustawia zmienną CSS --kb-offset na :root i informuje komponenty o otwartej klawiaturze.
 */
export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>({
    keyboardOffset: 0,
    isKeyboardOpen: false,
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateOffset = () => {
      const vv = window.visualViewport;
      let offset = 0;
      if (vv) {
        // Obliczamy przestrzeń zajętą przez klawiaturę
        const occupied = window.innerHeight - (vv.height + vv.offsetTop);
        offset = Math.max(0, Math.round(occupied));
      }

      const isOpen = offset > 150;
      document.documentElement.style.setProperty('--kb-offset', `${offset}px`);
      setState({
        keyboardOffset: offset,
        isKeyboardOpen: isOpen,
      });
    };

    updateOffset();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', updateOffset);
      vv.addEventListener('scroll', updateOffset);
    }
    window.addEventListener('orientationchange', updateOffset);
    window.addEventListener('resize', updateOffset);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', updateOffset);
        vv.removeEventListener('scroll', updateOffset);
      }
      window.removeEventListener('orientationchange', updateOffset);
      window.removeEventListener('resize', updateOffset);
      document.documentElement.style.removeProperty('--kb-offset');
    };
  }, []);

  return state;
}
