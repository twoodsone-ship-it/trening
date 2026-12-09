import React, { useEffect, useState } from 'react';
import {
  computeJoints,
  sampleAnimation,
  SEGMENT_LENGTHS,
  type Pose,
  type PoseAnimation
} from '../utils/poseKinematics';
import { cn } from '../utils/cn';

interface PoseFigureProps {
  animation: PoseAnimation;
  label: string;
  mirrored?: boolean;
  className?: string;
}

export const PoseFigure: React.FC<PoseFigureProps> = ({
  animation,
  label,
  mirrored = false,
  className
}) => {
  const reducedMotion =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const staticPose: Pose =
    animation.frames[animation.frames.length - 1]?.pose ??
    sampleAnimation(animation, 0);

  const [pose, setPose] = useState<Pose>(() =>
    reducedMotion ? staticPose : sampleAnimation(animation, 0)
  );

  useEffect(() => {
    if (reducedMotion || animation.frames.length < 2) {
      setPose(staticPose);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const loop = (now: number) => {
      setPose(sampleAnimation(animation, now - start));
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [animation, reducedMotion]);

  const joints = computeJoints(pose);

  return (
    <svg
      viewBox="0 0 200 200"
      role="img"
      aria-label={label}
      className={cn(
        'rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-inset)] select-none',
        className
      )}
    >
      <g transform={mirrored ? 'translate(200 0) scale(-1 1)' : undefined}>
        {/* Floor line */}
        <line
          x1="12"
          y1="182"
          x2="188"
          y2="182"
          stroke="var(--border-strong)"
          strokeWidth="2"
          strokeLinecap="round"
        />

        {/* Props */}
        {animation.props?.map((prop, idx) => {
          if (prop.kind === 'mat') {
            return (
              <line
                key={idx}
                x1="20"
                y1="179"
                x2="180"
                y2="179"
                stroke="var(--border-strong)"
                strokeWidth="4"
                strokeLinecap="round"
              />
            );
          }
          if (prop.kind === 'wall') {
            return (
              <line
                key={idx}
                x1={prop.x}
                y1="20"
                x2={prop.x}
                y2="182"
                stroke="var(--border-strong)"
                strokeWidth="4"
                strokeLinecap="round"
              />
            );
          }
          if (prop.kind === 'bar') {
            return (
              <g key={idx}>
                <line
                  x1="36"
                  y1={prop.y}
                  x2="164"
                  y2={prop.y}
                  stroke="var(--border-strong)"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <line
                  x1="44"
                  y1="0"
                  x2="44"
                  y2={prop.y}
                  stroke="var(--border-strong)"
                  strokeWidth="2.5"
                />
                <line
                  x1="156"
                  y1="0"
                  x2="156"
                  y2={prop.y}
                  stroke="var(--border-strong)"
                  strokeWidth="2.5"
                />
              </g>
            );
          }
          if (prop.kind === 'band') {
            const p1 = joints[prop.from];
            const p2 = joints[prop.to];
            return (
              <line
                key={idx}
                x1={p1[0]}
                y1={p1[1]}
                x2={p2[0]}
                y2={p2[1]}
                stroke="var(--warning-text, #f59e0b)"
                strokeWidth="3.5"
                strokeDasharray="4 2"
                strokeLinecap="round"
              />
            );
          }
          return null;
        })}

        {/* Far limbs (depth faded) */}
        <g opacity={0.4} className="text-forge-text">
          <line
            x1={joints.root[0]}
            y1={joints.root[1]}
            x2={joints.kneeFar[0]}
            y2={joints.kneeFar[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1={joints.kneeFar[0]}
            y1={joints.kneeFar[1]}
            x2={joints.footFar[0]}
            y2={joints.footFar[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1={joints.neck[0]}
            y1={joints.neck[1]}
            x2={joints.elbowFar[0]}
            y2={joints.elbowFar[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1={joints.elbowFar[0]}
            y1={joints.elbowFar[1]}
            x2={joints.handFar[0]}
            y2={joints.handFar[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Torso & head */}
        <g className="text-forge-text">
          <line
            x1={joints.root[0]}
            y1={joints.root[1]}
            x2={joints.neck[0]}
            y2={joints.neck[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx={joints.head[0]}
            cy={joints.head[1]}
            r={SEGMENT_LENGTHS.headRadius}
            fill="currentColor"
          />
        </g>

        {/* Near limbs (accent) */}
        <g className="text-accent">
          <line
            x1={joints.root[0]}
            y1={joints.root[1]}
            x2={joints.kneeNear[0]}
            y2={joints.kneeNear[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1={joints.kneeNear[0]}
            y1={joints.kneeNear[1]}
            x2={joints.footNear[0]}
            y2={joints.footNear[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1={joints.neck[0]}
            y1={joints.neck[1]}
            x2={joints.elbowNear[0]}
            y2={joints.elbowNear[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <line
            x1={joints.elbowNear[0]}
            y1={joints.elbowNear[1]}
            x2={joints.handNear[0]}
            y2={joints.handNear[1]}
            stroke="currentColor"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </g>
    </svg>
  );
};
