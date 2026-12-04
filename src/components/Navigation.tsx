import React, { useLayoutEffect, useRef } from 'react';
import { Home, BarChart2, Settings } from 'lucide-react';
import { cn } from '../utils/cn';

interface NavigationProps {
  activeTab: 'home' | 'analytics';
  onSelectTab: (tab: 'home' | 'analytics') => void;
  onOpenSettings: () => void;
  hasActiveWorkout: boolean;
  onReturnToActiveWorkout: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onSelectTab,
  onOpenSettings,
  hasActiveWorkout,
  onReturnToActiveWorkout
}) => {
  const navRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = navRef.current;
    if (!element) return;
    const updateHeight = () => {
      document.documentElement.style.setProperty('--bottom-nav-height', `${Math.ceil(element.getBoundingClientRect().height)}px`);
    };
    updateHeight();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateHeight) : null;
    observer?.observe(element);
    window.addEventListener('resize', updateHeight);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateHeight);
      document.documentElement.style.removeProperty('--bottom-nav-height');
    };
  }, [hasActiveWorkout]);

  return (
    <div ref={navRef} className="fixed bottom-0 inset-x-0 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:w-[720px] z-40 bg-forge-base border-t-2 border-[var(--border-subtle)] px-3 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))]">
      {hasActiveWorkout && (
        <div className="max-w-md mx-auto mb-2 px-1">
          <button
            type="button"
            onClick={onReturnToActiveWorkout}
            className="w-full flex items-center justify-center gap-2 btn-accent px-4 py-2.5 text-xs uppercase tracking-wider min-h-[44px]"
          >
            <span className="inline-block h-2 w-2 bg-accent-ink rounded-sm" />
            <span>Вернуться к тренировке</span>
          </button>
        </div>
      )}

      <div className="max-w-md mx-auto flex items-center justify-around">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          className={cn(
            'flex flex-col items-center justify-center gap-1 py-1.5 px-3 rounded min-w-[64px] min-h-[48px] border transition-colors',
            activeTab === 'home'
              ? 'text-accent border-accent bg-[var(--accent-surface)] font-bold'
              : 'text-muted border-transparent hover:text-forge-text'
          )}
        >
          <Home className="w-5 h-5" strokeWidth={1.75} />
          <span className="text-xs tracking-wide font-medium">Главная</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('analytics')}
          className={cn(
            'flex flex-col items-center justify-center gap-1 py-1.5 px-3 rounded min-w-[64px] min-h-[48px] border transition-colors',
            activeTab === 'analytics'
              ? 'text-accent border-accent bg-[var(--accent-surface)] font-bold'
              : 'text-muted border-transparent hover:text-forge-text'
          )}
        >
          <BarChart2 className="w-5 h-5" strokeWidth={1.75} />
          <span className="text-xs tracking-wide font-medium">Аналитика</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="flex flex-col items-center justify-center gap-1 py-1.5 px-3 text-muted hover:text-forge-text rounded border border-transparent min-w-[64px] min-h-[48px] transition-colors"
        >
          <Settings className="w-5 h-5" strokeWidth={1.75} />
          <span className="text-xs tracking-wide font-medium">Ещё</span>
        </button>
      </div>
    </div>
  );
};
