import React, { useLayoutEffect, useRef } from 'react';
import { Home, BarChart2, Settings, ArrowUpRight } from 'lucide-react';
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
  const navRef = useRef<HTMLElement>(null);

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
    <nav
      ref={navRef}
      aria-label="Основная навигация"
      className="fixed bottom-0 inset-x-0 lg:left-1/2 lg:right-auto lg:-translate-x-1/2 lg:w-[720px] z-40 bg-forge-base border-t-2 border-[var(--border-strong)] px-3 pt-0 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      {hasActiveWorkout && (
        <div className="max-w-md mx-auto pt-2 pb-1.5">
          <button
            type="button"
            onClick={onReturnToActiveWorkout}
            className="w-full flex items-center justify-between gap-2 btn-accent px-3.5 py-2.5 text-xs uppercase tracking-wider min-h-[44px]"
          >
            <span className="flex items-center gap-2 font-mono font-bold">
              <span className="inline-block h-2 w-2 bg-accent-ink rounded-sm" aria-hidden="true" />
              <span>Активная тренировка · Вернуться</span>
            </span>
            <ArrowUpRight className="w-4 h-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="max-w-md mx-auto grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={() => onSelectTab('home')}
          aria-current={activeTab === 'home' ? 'page' : undefined}
          className={cn(
            'flex flex-col items-center justify-center gap-1 pt-2.5 pb-1.5 px-2 min-h-[50px] border-t-2 transition-colors',
            activeTab === 'home'
              ? 'text-accent border-t-accent border-x border-x-[var(--border-subtle)] bg-[var(--bg-surface)] font-bold'
              : 'text-muted border-t-transparent hover:text-forge-text'
          )}
        >
          <Home className="w-5 h-5" strokeWidth={activeTab === 'home' ? 2.1 : 1.75} aria-hidden="true" />
          <span className="font-mono text-[11px] uppercase tracking-[0.12em]">Главная</span>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('analytics')}
          aria-current={activeTab === 'analytics' ? 'page' : undefined}
          className={cn(
            'flex flex-col items-center justify-center gap-1 pt-2.5 pb-1.5 px-2 min-h-[50px] border-t-2 transition-colors',
            activeTab === 'analytics'
              ? 'text-accent border-t-accent border-x border-x-[var(--border-subtle)] bg-[var(--bg-surface)] font-bold'
              : 'text-muted border-t-transparent hover:text-forge-text'
          )}
        >
          <BarChart2 className="w-5 h-5" strokeWidth={activeTab === 'analytics' ? 2.1 : 1.75} aria-hidden="true" />
          <span className="font-mono text-[11px] uppercase tracking-[0.12em]">Аналитика</span>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className="flex flex-col items-center justify-center gap-1 pt-2.5 pb-1.5 px-2 text-muted hover:text-forge-text border-t-2 border-t-transparent min-h-[50px] transition-colors"
        >
          <Settings className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
          <span className="font-mono text-[11px] uppercase tracking-[0.12em]">Ещё</span>
        </button>
      </div>
    </nav>
  );
};
