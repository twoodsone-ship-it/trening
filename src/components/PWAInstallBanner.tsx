import React, { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  useEffect(() => {
    setIsStandalone(window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
    setIsIOS(/iphone|ipad|ipod/i.test(window.navigator.userAgent));

    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', capturePrompt);
    return () => window.removeEventListener('beforeinstallprompt', capturePrompt);
  }, []);

  const install = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      if ((await deferredPrompt.userChoice).outcome === 'accepted') setIsStandalone(true);
    } finally {
      // The browser gives each install prompt one use.
      setDeferredPrompt(null);
    }
  };

  return { isAvailable: !isStandalone && (isIOS || Boolean(deferredPrompt)), isIOS, install };
}

export const PWAInstallOption: React.FC<ReturnType<typeof usePWAInstall>> = ({ isAvailable, isIOS, install }) => {
  const [showInstructions, setShowInstructions] = useState(false);
  if (!isAvailable) return null;

  return (
    <section className="surface-panel p-3 space-y-3" aria-labelledby="pwa-install-title">
      <div className="flex items-center justify-between gap-2">
        <h4 id="pwa-install-title" className="min-w-0 flex items-center gap-2 font-semibold text-sm">
          <Smartphone className="w-5 h-5 text-accent shrink-0" aria-hidden="true" /> Установка приложения
        </h4>
        <button type="button" className="btn-secondary min-h-[48px] px-3 text-xs shrink-0"
          aria-expanded={isIOS ? showInstructions : undefined}
          onClick={() => isIOS ? setShowInstructions(value => !value) : void install().catch(() => undefined)}>
          {isIOS ? 'Как установить' : 'Установить'}
        </button>
      </div>
      {isIOS && showInstructions && (
        <ol className="list-decimal space-y-2 pl-5 text-sm text-forge-secondary">
          <li>В Safari откройте меню «Поделиться».</li>
          <li>Выберите «На экран „Домой“».</li>
          <li>Нажмите «Добавить».</li>
        </ol>
      )}
    </section>
  );
};
