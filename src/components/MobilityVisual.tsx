import React, { useEffect, useState } from 'react';
import type { MobilityExercise } from '../data/mobilityCatalog';
import { getMobilityGifUrl } from '../data/mobilityVisuals';
import { MOBILITY_POSE_ANIMATIONS } from '../data/mobilityPoses';
import { PoseFigure } from './PoseFigure';
import { cn } from '../utils/cn';

interface MobilityVisualProps {
  exercise: MobilityExercise;
  mirrored?: boolean;
  className?: string;
}

export const MobilityVisual: React.FC<MobilityVisualProps> = ({
  exercise,
  mirrored = false,
  className
}) => {
  const gifUrl = getMobilityGifUrl(exercise.id);
  const anim = MOBILITY_POSE_ANIMATIONS[exercise.id];
  const [gifError, setGifError] = useState(false);

  useEffect(() => {
    setGifError(false);
  }, [exercise.id]);

  if (gifUrl && !gifError) {
    return (
      <div
        className={cn(
          'bg-white rounded flex items-center justify-center overflow-hidden p-1.5 border border-[var(--border-subtle)]',
          className
        )}
      >
        <img
          src={gifUrl}
          alt={exercise.name}
          loading="eager"
          onError={() => setGifError(true)}
          className={cn(
            'h-full w-full object-contain',
            mirrored && '-scale-x-100'
          )}
        />
      </div>
    );
  }

  if (anim) {
    return (
      <PoseFigure
        animation={anim}
        label={exercise.name}
        mirrored={mirrored}
        className={className}
      />
    );
  }

  return null;
};
