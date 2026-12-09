export type Angles2 = [number, number];

export interface Pose {
  root: [number, number];
  torso: number;
  head?: number;
  armNear: Angles2;
  armFar: Angles2;
  legNear: Angles2;
  legFar: Angles2;
}

export type JointName =
  | 'root'
  | 'neck'
  | 'head'
  | 'elbowNear'
  | 'handNear'
  | 'elbowFar'
  | 'handFar'
  | 'kneeNear'
  | 'footNear'
  | 'kneeFar'
  | 'footFar';

export type PoseProp =
  | { kind: 'wall'; x: number }
  | { kind: 'bar'; y: number }
  | { kind: 'band'; from: JointName; to: JointName }
  | { kind: 'mat' };

export interface PoseFrame {
  pose: Pose;
  ms?: number;
  hold?: number;
}

export interface PoseAnimation {
  props?: PoseProp[];
  frames: PoseFrame[];
}

export const SEGMENT_LENGTHS = {
  torso: 50,
  headOffset: 13,
  headRadius: 10,
  upperArm: 28,
  forearm: 26,
  thigh: 38,
  shin: 36
} as const;

const DEG_TO_RAD = Math.PI / 180;

function dir(deg: number): [number, number] {
  const rad = deg * DEG_TO_RAD;
  return [Math.sin(rad), Math.cos(rad)];
}

function stepFrom(origin: [number, number], deg: number, length: number): [number, number] {
  const [dx, dy] = dir(deg);
  return [origin[0] + dx * length, origin[1] + dy * length];
}

export function computeJoints(pose: Pose): Record<JointName, [number, number]> {
  const root: [number, number] = [pose.root[0], pose.root[1]];
  const neck = stepFrom(root, pose.torso, SEGMENT_LENGTHS.torso);
  const head = stepFrom(neck, pose.torso + (pose.head ?? 0), SEGMENT_LENGTHS.headOffset);

  const elbowNear = stepFrom(neck, pose.armNear[0], SEGMENT_LENGTHS.upperArm);
  const handNear = stepFrom(elbowNear, pose.armNear[1], SEGMENT_LENGTHS.forearm);

  const elbowFar = stepFrom(neck, pose.armFar[0], SEGMENT_LENGTHS.upperArm);
  const handFar = stepFrom(elbowFar, pose.armFar[1], SEGMENT_LENGTHS.forearm);

  const kneeNear = stepFrom(root, pose.legNear[0], SEGMENT_LENGTHS.thigh);
  const footNear = stepFrom(kneeNear, pose.legNear[1], SEGMENT_LENGTHS.shin);

  const kneeFar = stepFrom(root, pose.legFar[0], SEGMENT_LENGTHS.thigh);
  const footFar = stepFrom(kneeFar, pose.legFar[1], SEGMENT_LENGTHS.shin);

  return {
    root,
    neck,
    head,
    elbowNear,
    handNear,
    elbowFar,
    handFar,
    kneeNear,
    footNear,
    kneeFar,
    footFar
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngles(a: Angles2, b: Angles2, t: number): Angles2 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  return {
    root: [lerp(a.root[0], b.root[0], t), lerp(a.root[1], b.root[1], t)],
    torso: lerp(a.torso, b.torso, t),
    head: lerp(a.head ?? 0, b.head ?? 0, t),
    armNear: lerpAngles(a.armNear, b.armNear, t),
    armFar: lerpAngles(a.armFar, b.armFar, t),
    legNear: lerpAngles(a.legNear, b.legNear, t),
    legFar: lerpAngles(a.legFar, b.legFar, t)
  };
}

export function easeInOut(t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  return clamped < 0.5
    ? 2 * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 2) / 2;
}

const DEFAULT_TRANSITION_MS = 900;
const DEFAULT_HOLD_MS = 250;

export function sampleAnimation(anim: PoseAnimation, timeMs: number): Pose {
  const frames = anim.frames;
  if (frames.length === 0) {
    return {
      root: [100, 106],
      torso: 180,
      head: 0,
      armNear: [0, 0],
      armFar: [0, 0],
      legNear: [0, 0],
      legFar: [0, 0]
    };
  }
  if (frames.length === 1) {
    return frames[0].pose;
  }

  // Build segments: for each frame i, hold at frame i, then transition to (i+1) % n
  let totalCycle = 0;
  const segments: { from: Pose; to: Pose; holdMs: number; transMs: number }[] = [];

  for (let i = 0; i < frames.length; i++) {
    const curr = frames[i];
    const next = frames[(i + 1) % frames.length];
    const holdMs = curr.hold ?? DEFAULT_HOLD_MS;
    const transMs = next.ms ?? DEFAULT_TRANSITION_MS;
    segments.push({ from: curr.pose, to: next.pose, holdMs, transMs });
    totalCycle += holdMs + transMs;
  }

  if (totalCycle <= 0) return frames[0].pose;

  let t = ((timeMs % totalCycle) + totalCycle) % totalCycle;

  for (const seg of segments) {
    if (t < seg.holdMs) {
      return seg.from;
    }
    t -= seg.holdMs;
    if (t < seg.transMs) {
      const progress = seg.transMs > 0 ? easeInOut(t / seg.transMs) : 1;
      return lerpPose(seg.from, seg.to, progress);
    }
    t -= seg.transMs;
  }

  return frames[0].pose;
}
