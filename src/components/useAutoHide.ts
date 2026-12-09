import { useEffect } from 'react';
import { HIDE_AFTER_MS } from '@/core/constants';

/** Hides a revealed key or secret after 2 minutes, or as soon as the app goes to the background. */
export function useAutoHide(visible: boolean, hide: () => void): void {
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(hide, HIDE_AFTER_MS);
    const onChange = () => {
      if (document.hidden) hide();
    };
    document.addEventListener('visibilitychange', onChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onChange);
    };
  }, [visible, hide]);
}
