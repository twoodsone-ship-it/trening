import React, { useEffect, useState } from 'react';
import { X, Smartphone, Share2, PlusSquare } from 'lucide-react';
import { useDialogA11y } from '../hooks/useDialogA11y';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const PWAInstallBanner: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [showIOSInstructions, setShowIOSInstructions] = useState(false);

  const { containerRef, dialogProps } = useDialogA11y({
    isOpen: showIOSInstructions,
    onClose: () => setShowIOSInstructions(false),
    titleId: 'ios-install-title'
  });

  useEffect(() => {
    const isStandaloneMode = window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsStandalone(isStandaloneMode);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isAppleDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isAppleDevice);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  }, []);

  if (isStandalone || dismissed) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setDeferredPrompt(null);
        }
      } catch {
        // User dismissed or browser blocked prompt
      }
    } else if (isIOS) {
      setShowIOSInstructions(true);
    }
  };

  return (
    <>
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-strong)] border-l-4 border-l-accent px-4 py-2.5 text-xs text-forge-text">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Smartphone className="w-4 h-4 text-accent shrink-0" strokeWidth={1.75} aria-hidden="true" />
            <span className="text-forge-secondary"><span className="sm:hidden">Офлайн в зале</span><span className="hidden sm:inline">Установите IronForge как приложение для тренировок офлайн в зале</span></span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleInstallClick}
              className="px-3 py-1.5 btn-accent text-xs min-h-[44px]"
            >
              Установить
            </button>
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="p-2 min-h-[44px] min-w-[44px] flex items-center justify-center btn-secondary text-muted hover:text-forge-text"
              aria-label="Закрыть"
            >
              <X className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {showIOSInstructions && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-forge-base/90 animate-fade-in">
          <div ref={containerRef} {...dialogProps} className="w-full max-w-sm surface-panel p-5 border-2 border-[var(--border-strong)] shadow-[var(--shadow-hard-md)] text-forge-text animate-slide-up">
            <p className="forge-eyebrow mb-1">IronForge · iOS Safari</p>
            <h3 id="ios-install-title" className="font-display uppercase font-extrabold text-lg mb-3 flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-accent" strokeWidth={1.75} aria-hidden="true" /> Установка на главный экран
            </h3>
            <ol className="space-y-3 text-sm text-muted">
              <li className="flex items-start gap-2">
                <span className="font-bold text-accent font-mono tabular-nums">1.</span>
                <span>Нажмите кнопку «Поделиться» <Share2 className="w-3.5 h-3.5 inline mx-1 text-accent" strokeWidth={1.75} /> в нижней панели Safari.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-accent font-mono tabular-nums">2.</span>
                <span>Прокрутите вниз и выберите «На экран «Домой»» <PlusSquare className="w-3.5 h-3.5 inline mx-1" strokeWidth={1.75} />.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-accent font-mono tabular-nums">3.</span>
                <span>Нажмите «Добавить» в правом верхнем углу.</span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSInstructions(false)}
              className="w-full mt-4 py-3 btn-accent text-sm min-h-[48px]"
            >
              Понятно
            </button>
          </div>
        </div>
      )}
    </>
  );
};
