import type { ReactNode } from 'react';
import { Dumbbell, Settings } from 'lucide-react';

interface ScreenHeaderProps {
  title: string;
  onOpenSettings?: () => void;
  children?: ReactNode;
}

export function ScreenHeader({ title, onOpenSettings, children }: ScreenHeaderProps) {
  return (
    <header className="screen-header">
      <div>
        <span className="screen-wordmark"><Dumbbell aria-hidden="true" /> IronForge</span>
        <h1 className="screen-title">{title}</h1>
        {children && <div className="screen-subtitle">{children}</div>}
      </div>
      {onOpenSettings && (
        <button type="button" className="screen-settings btn-ghost" aria-label="Настройки" onClick={onOpenSettings}>
          <Settings className="h-5 w-5" aria-hidden="true" />
        </button>
      )}
    </header>
  );
}
