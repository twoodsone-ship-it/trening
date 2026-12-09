import React, { useEffect, useRef, useState } from 'react';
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

const StaticGifFrame: React.FC<{
  src: string;
  alt: string;
  mirrored: boolean;
  onError: () => void;
}> = ({ src, alt, mirrored, onError }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        onError();
        return;
      }
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0);
    };
    img.onerror = () => {
      if (!cancelled) onError();
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
  }, [src, onError]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={alt}
      className={cn(
        'h-full w-full object-contain',
        mirrored && '-scale-x-100'
      )}
    />
  );
};

export const MobilityVisual: React.FC<MobilityVisualProps> = ({
  exercise,
  mirrored = false,
  className
}) => {
  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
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
        {reducedMotion ? (
          <StaticGifFrame
            src={gifUrl}
            alt={exercise.name}
            mirrored={mirrored}
            onError={() => setGifError(true)}
          />
        ) : (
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
        )}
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
