import React, { useLayoutEffect, useRef } from 'react';
import { Dumbbell, ChartNoAxesCombined, History, ArrowUpRight } from 'lucide-react';
import { cn } from '../utils/cn';
import type { AppTab } from '../hooks/useWorkoutSession';

const tabs = [
  { id: 'history', label: 'История', Icon: History },
  { id: 'home', label: 'Сегодня', Icon: Dumbbell },
  { id: 'analytics', label: 'Прогресс', Icon: ChartNoAxesCombined }
] satisfies { id: AppTab; label: string; Icon: typeof Dumbbell }[];

interface NavigationProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  hasActiveWorkout: boolean;
  onReturnToActiveWorkout: () => void;
}

export const Navigation: React.FC<NavigationProps> = ({
  activeTab,
  onSelectTab,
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
      className="app-navigation"
    >
      {hasActiveWorkout && (
        <div className="max-w-md mx-auto pt-2 pb-1.5">
          <button
            type="button"
            onClick={onReturnToActiveWorkout}
            className="w-full flex items-center justify-between gap-2 btn-accent px-3.5 py-2.5 text-sm min-h-[48px]"
          >
            <span className="flex items-center gap-2 font-bold">
              <span className="inline-block h-2 w-2 bg-accent-ink rounded-sm" aria-hidden="true" />
              <span>Активная тренировка · Вернуться</span>
            </span>
            <ArrowUpRight className="w-4 h-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="max-w-md mx-auto grid grid-cols-3 gap-1">
        {tabs.map(({ id, label, Icon }) => (
          <button type="button" className={cn('app-nav-tab', activeTab === id && 'app-nav-current')}
            onClick={() => onSelectTab(id)} aria-current={activeTab === id ? 'page' : undefined} key={id}>
            <span className="app-nav-icon"><Icon className="h-5 w-5" strokeWidth={activeTab === id ? 2.2 : 1.75} aria-hidden="true" /></span>
            <span>{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
};
