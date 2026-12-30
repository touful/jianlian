import { useEffect, useRef } from 'react';
import { App } from '@capacitor/app';
import { isNative } from './platform';

/** 只在说明可见、回到前台或恢复网络时按需刷新；展开/收起无轮询。 */
export function usePlanRefresh(key: string, enabled: boolean, read: (signal: AbortSignal) => Promise<void>) {
  const latest = useRef(read);
  latest.current = read;
  const last = useRef({ key: '', at: 0 });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let running = false, disposed = false;
    const refresh = (nativeActive = false) => {
      if (disposed || !nativeActive && document.visibilityState === 'hidden' || running || navigator.onLine === false && last.current.key === key) return;
      if (last.current.key === key && Date.now() - last.current.at < 15_000) return;
      running = true;
      last.current = { key, at: Date.now() };
      void latest.current(controller.signal).catch(() => {
        if (last.current.key === key) last.current.at = 0;
      }).finally(() => { running = false; });
    };
    const visible = () => refresh();
    refresh();
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('online', visible);
    const nativeListener = isNative() ? App.addListener('appStateChange', ({ isActive }) => { if (isActive) refresh(true); }) : null;
    return () => {
      disposed = true;
      controller.abort();
      if (running && last.current.key === key) last.current.at = 0;
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('online', visible);
      void nativeListener?.then(listener => listener.remove()).catch(() => {});
    };
  }, [key, enabled]);
}
