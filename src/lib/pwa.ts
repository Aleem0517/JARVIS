import { useCallback, useEffect, useState } from 'react';

/**
 * PWA support for JARVIS.
 *
 * Registration is idempotent: the notification layer (Stage 5) also registers
 * `/sw.js` when it needs a worker, and both calls resolve to the same
 * registration. Nothing here changes app data or screens.
 */

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function serviceWorkerSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator;
}

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (registrationPromise) return registrationPromise;

  if (!serviceWorkerSupported()) {
    registrationPromise = Promise.resolve(null);
    return registrationPromise;
  }

  registrationPromise = (async () => {
    try {
      const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });

      const watch = (worker: ServiceWorker | null) => {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          // A newer worker finished installing while this page is controlled:
          // activate it so the next load uses the fresh shell instead of the
          // stale cached one. Hashed assets make this safe to do immediately.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            worker.postMessage({ type: 'SKIP_WAITING' });
          }
        });
      };

      watch(registration.installing);
      registration.addEventListener('updatefound', () => watch(registration.installing));

      return registration;
    } catch {
      return null;
    }
  })();

  return registrationPromise;
}

export type ShellCacheState = 'cached' | 'pending' | 'unsupported';

/** Reports whether the app shell is really in the cache — never assumed. */
export async function shellCacheState(): Promise<ShellCacheState> {
  if (!serviceWorkerSupported() || typeof caches === 'undefined') return 'unsupported';
  try {
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => window.setTimeout(resolve, 4000)),
    ]);
    const keys = await caches.keys();
    return keys.some((key) => key.startsWith('jarvis-shell-')) ? 'cached' : 'pending';
  } catch {
    return 'unsupported';
  }
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standalone || iosStandalone;
}

export interface InstallPromptState {
  /** True only when the browser actually offered an install prompt. */
  canInstall: boolean;
  /** True when JARVIS is already running as an installed app. */
  installed: boolean;
  install: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export function useInstallPrompt(): InstallPromptState {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => isStandaloneDisplay());

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    const query = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayChange = () => setInstalled(isStandaloneDisplay());
    query?.addEventListener?.('change', onDisplayChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      query?.removeEventListener?.('change', onDisplayChange);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      setPromptEvent(null);
      if (choice.outcome === 'accepted') setInstalled(true);
      return choice.outcome;
    } catch {
      setPromptEvent(null);
      return 'unavailable';
    }
  }, [promptEvent]);

  return { canInstall: Boolean(promptEvent), installed, install };
}
