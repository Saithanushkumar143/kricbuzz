import { useCallback, useEffect, useState } from 'react';

const PREF_KEY = 'krikbuzz_wicket_alerts';

export function usePushAlerts() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [enabled, setEnabled] = useState(() => {
    try {
      return localStorage.getItem(PREF_KEY) === 'true' && supported && Notification.permission === 'granted';
    } catch {
      return false;
    }
  });
  const [permission, setPermission] = useState(() => (supported ? Notification.permission : 'denied'));

  useEffect(() => {
    if (supported) setPermission(Notification.permission);
  }, [supported]);

  const toggle = useCallback(async () => {
    if (!supported) return false;
    if (enabled) {
      setEnabled(false);
      localStorage.setItem(PREF_KEY, 'false');
      return false;
    }

    let perm = Notification.permission;
    if (perm === 'default') {
      perm = await Notification.requestPermission();
      setPermission(perm);
    }
    if (perm === 'granted') {
      setEnabled(true);
      localStorage.setItem(PREF_KEY, 'true');
      return true;
    }
    return false;
  }, [enabled, supported]);

  const notifyWicket = useCallback(
    async (ball) => {
      if (!supported || !enabled || Notification.permission !== 'granted') return;
      const title = `WICKET! ${ball.scoreRuns}/${ball.scoreWickets} (${ball.oversDisplay})`;
      const body = `${ball.dismissedBatter || ball.batter} out! ${ball.description}`;
      try {
        if ('serviceWorker' in navigator) {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.showNotification(title, {
              body,
              icon: '/icon.svg',
              tag: `wicket-${ball.seq}`,
              renotify: true
            });
            return;
          }
        }
        new Notification(title, { body, icon: '/icon.svg', tag: `wicket-${ball.seq}` });
      } catch {
        // ignore notification errors
      }
    },
    [enabled, supported]
  );

  return { supported, enabled, permission, toggle, notifyWicket };
}
