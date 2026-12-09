import React from 'react';
import { MOBILITY_CATALOG } from '../data/mobilityCatalog';
import { MOBILITY_GIFS } from '../data/mobilityVisuals';
import { MobilityVisual } from './MobilityVisual';

export const MobilityGallery: React.FC = () => {
  return (
    <div className="min-h-screen bg-forge-base text-forge-text p-4 max-w-4xl mx-auto space-y-4">
      <header className="space-y-1 border-b border-[var(--border-subtle)] pb-3">
        <p className="forge-eyebrow">Dev Gallery</p>
        <h1 className="font-display text-2xl font-bold uppercase">
          Визуалы разминки и растяжки ({MOBILITY_CATALOG.length})
        </h1>
      </header>
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
        {MOBILITY_CATALOG.map(ex => {
          const isGif = Boolean(MOBILITY_GIFS[ex.id]);
          return (
            <article
              key={ex.id}
              data-testid={`gallery-card-${ex.id}`}
              className="surface-panel p-2.5 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-mono text-muted truncate">{ex.id}</span>
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-[var(--accent-surface)] text-accent border border-accent shrink-0">
                  {isGif ? 'GIF' : 'SVG'}
                </span>
              </div>
              <MobilityVisual exercise={ex} className="w-full h-40" />
              <p className="text-xs font-semibold text-forge-text leading-snug">{ex.name}</p>
            </article>
          );
        })}
      </div>
    </div>
  );
};
