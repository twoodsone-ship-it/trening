import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MOBILITY_CATALOG } from '../src/data/mobilityCatalog';
import { MOBILITY_GIFS } from '../src/data/mobilityVisuals';
import { MOBILITY_POSE_ANIMATIONS } from '../src/data/mobilityPoses';
import { EXERCISE_CATALOG, EXERCISE_GIF_MAP } from '../src/data/exerciseCatalog';
import { computeJoints } from '../src/utils/poseKinematics';
import { MobilityVisual } from '../src/components/MobilityVisual';
import { MobilityPlayerModal } from '../src/components/MobilityPlayerModal';
import { generateMobilityPlan } from '../src/services/mobilityGenerator';

const nodeProcess = (globalThis as unknown as {
  process?: {
    cwd: () => string;
    getBuiltinModule?: (id: string) => unknown;
  };
}).process;

const fsMod = nodeProcess?.getBuiltinModule?.('node:fs') as {
  existsSync: (p: string) => boolean;
  statSync: (p: string) => { size: number };
};
const pathMod = nodeProcess?.getBuiltinModule?.('node:path') as {
  resolve: (...parts: string[]) => string;
  join: (...parts: string[]) => string;
};

describe('mobility visuals coverage and safety', () => {
  const catalogIds = new Set(MOBILITY_CATALOG.map(e => e.id));

  it('covers every exercise in MOBILITY_CATALOG with either a GIF or an SVG pose animation', () => {
    for (const ex of MOBILITY_CATALOG) {
      const hasGif = Boolean(MOBILITY_GIFS[ex.id]);
      const hasPose = Boolean(MOBILITY_POSE_ANIMATIONS[ex.id]);
      expect(hasGif || hasPose, `Missing visual for ${ex.id}`).toBe(true);
    }
  });

  it('has no stray keys outside MOBILITY_CATALOG', () => {
    for (const id of Object.keys(MOBILITY_GIFS)) {
      expect(catalogIds.has(id), `Unknown GIF key: ${id}`).toBe(true);
    }
    for (const id of Object.keys(MOBILITY_POSE_ANIMATIONS)) {
      expect(catalogIds.has(id), `Unknown Pose key: ${id}`).toBe(true);
    }
  });

  it('stores every referenced GIF file locally in public/mobility (> 5000 bytes)', () => {
    expect(fsMod).toBeTruthy();
    expect(pathMod).toBeTruthy();
    const mobilityDir = pathMod.resolve(nodeProcess!.cwd(), 'public', 'mobility');
    for (const [id, file] of Object.entries(MOBILITY_GIFS)) {
      const fullPath = pathMod.join(mobilityDir, file);
      expect(fsMod.existsSync(fullPath), `Missing GIF file for ${id}: ${fullPath}`).toBe(true);
      const size = fsMod.statSync(fullPath).size;
      expect(size, `GIF too small for ${id}: ${file}`).toBeGreaterThan(5000);
    }
  });

  it('validates all SVG pose frames: >= 2 frames, finite values, and joints within [0,200] x [0,186]', () => {
    for (const [id, anim] of Object.entries(MOBILITY_POSE_ANIMATIONS)) {
      expect(anim.frames.length, `Animation ${id} needs >= 2 frames`).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < anim.frames.length; i++) {
        const frame = anim.frames[i];
        const joints = computeJoints(frame.pose);
        for (const [jointName, [x, y]] of Object.entries(joints)) {
          expect(Number.isFinite(x), `${id}[${i}].${jointName}.x not finite`).toBe(true);
          expect(Number.isFinite(y), `${id}[${i}].${jointName}.y not finite`).toBe(true);
          expect(x, `${id}[${i}].${jointName}.x=${x} out of [0,200]`).toBeGreaterThanOrEqual(0);
          expect(x, `${id}[${i}].${jointName}.x=${x} out of [0,200]`).toBeLessThanOrEqual(200);
          expect(y, `${id}[${i}].${jointName}.y=${y} out of [0,186]`).toBeGreaterThanOrEqual(0);
          expect(y, `${id}[${i}].${jointName}.y=${y} out of [0,186]`).toBeLessThanOrEqual(186);
        }
      }
    }
  });

  it('reports strength catalog GIF coverage', () => {
    const missing = Object.values(EXERCISE_CATALOG)
      .filter(ex => !ex.gifUrl && !EXERCISE_GIF_MAP[ex.id])
      .map(ex => ex.id);
    expect(missing).toEqual([]);
  });

  it('renders static canvas instead of animated GIF when prefers-reduced-motion matches', () => {
    const prevWindow = (globalThis as { window?: unknown }).window;
    const gifEx = MOBILITY_CATALOG.find(ex => Boolean(MOBILITY_GIFS[ex.id]));
    expect(gifEx).toBeTruthy();

    Object.defineProperty(globalThis, 'window', {
      value: { matchMedia: () => ({ matches: true }) },
      configurable: true,
      writable: true
    });
    try {
      const reducedHtml = renderToString(React.createElement(MobilityVisual, { exercise: gifEx! }));
      expect(reducedHtml).toContain('<canvas');
      expect(reducedHtml).not.toContain('<img');
    } finally {
      Object.defineProperty(globalThis, 'window', {
        value: prevWindow,
        configurable: true,
        writable: true
      });
    }

    const normalHtml = renderToString(React.createElement(MobilityVisual, { exercise: gifEx! }));
    expect(normalHtml).toContain('<img');
  });

  it('renders MobilityPlayerModal safely in SSR with audioDuckingEnabled prop', () => {
    const plan = generateMobilityPlan({
      mode: 'warmup',
      exercises: [{ id: 'bench-press', name: 'Жим лёжа', category: 'Chest' }]
    });
    const html = renderToString(
      React.createElement(MobilityPlayerModal, {
        isOpen: true,
        plan,
        audioDuckingEnabled: true,
        onClose: () => {},
        onComplete: () => {}
      })
    );
    expect(html).toContain('mobility-player-title');
    expect(html).toContain(plan.exercises[0].name);
  });
});
