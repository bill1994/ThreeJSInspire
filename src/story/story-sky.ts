import { skyTrackAt, srgbToLinear, type DebugTrackPatch, type Vec3 } from '../sky-track';
import { TOD_DEFAULT_H } from '../time-of-day';
import { actForCursor, type StoryState } from './story-state';

export const SKY_HOURS = {
  DUSK: TOD_DEFAULT_H, // 17.59
  EVENING: 19.2,
  DEEP_NIGHT: 23.5,
  DAWN: 6.4,
  NOON: 12.0,
} as const;

export interface SkyTarget {
  hours: number;
  dawnWeight: number; // 0..1 cool-pale dawn tint (Act 3 start = 1 -> fades to 0 by noon)
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.min(Math.max(t, 0), 1);
}

function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Compute target time-of-day hours and dawn color weight strictly from story state:
 * - Act 1 stays at dusk (17.59).
 * - Transition 1 carries dusk -> evening (17.59 -> 19.2).
 * - Act 2 moves evening -> deep night across 5 pickups (19.2 -> 23.5).
 * - Transition 2 carries deep night -> dawn across midnight (23.5 -> 6.4) & ramps dawnWeight 0 -> 1.
 * - Act 3 moves dawn -> noon across 5 pickups (6.4 -> 12.0) & fades dawnWeight 1 -> 0.
 * - Ending / Free flight sit at noon (12.0, dawnWeight 0).
 */
export function targetSkyForState(state: StoryState): SkyTarget {
  if (state.phase === 'entry' || state.phase === 'intro') {
    return { hours: SKY_HOURS.DUSK, dawnWeight: 0 };
  }
  if (state.phase === 'ending' || state.phase === 'free_flight') {
    return { hours: SKY_HOURS.NOON, dawnWeight: 0 };
  }

  if (state.phase === 'act_title') {
    if (state.actTitleAct === 1) return { hours: SKY_HOURS.DUSK, dawnWeight: 0 };
    if (state.actTitleAct === 2) return { hours: SKY_HOURS.DUSK, dawnWeight: 0 };
    return { hours: SKY_HOURS.DEEP_NIGHT, dawnWeight: 0 };
  }

  if (state.phase === 'transition') {
    const progress = 1 - Math.min(Math.max(state.transitionRemainingS / state.transitionDurationS, 0), 1);
    if (state.pendingTransitionAct === 2) {
      return {
        hours: lerp(SKY_HOURS.DUSK, SKY_HOURS.EVENING, progress),
        dawnWeight: 0,
      };
    }
    // Transition 2: 23.5 -> 24.0/0.0 -> 6.4 (span 6.9 h across midnight)
    const span = 24 - SKY_HOURS.DEEP_NIGHT + SKY_HOURS.DAWN;
    const h = (SKY_HOURS.DEEP_NIGHT + progress * span) % 24;
    const dawnWeight = Math.min(Math.max((progress - 0.35) / 0.65, 0), 1);
    return { hours: h, dawnWeight };
  }

  // Playing or Card inside an act
  const act = state.phase === 'card' ? actForCursor(Math.max(0, state.cursor - 1)) : actForCursor(state.cursor);
  if (act === 1) {
    return { hours: SKY_HOURS.DUSK, dawnWeight: 0 };
  }
  if (act === 2) {
    const step = Math.min(Math.max(state.cursor - 5, 0), 5) / 5;
    return { hours: lerp(SKY_HOURS.EVENING, SKY_HOURS.DEEP_NIGHT, step), dawnWeight: 0 };
  }
  const step = Math.min(Math.max(state.cursor - 10, 0), 5) / 5;
  return {
    hours: lerp(SKY_HOURS.DAWN, SKY_HOURS.NOON, step),
    dawnWeight: 1 - step,
  };
}

/** Smoothly advance sky hours forward (wrapping 24h) or snap during instant transitions. */
export function stepSkyClock(currentHours: number, targetHours: number, dt: number, durationS: number): number {
  if (!Number.isFinite(currentHours) || !Number.isFinite(targetHours)) return SKY_HOURS.DUSK;
  const diff = (targetHours - currentHours + 24) % 24;
  if (diff === 0 || diff > 12) return targetHours; // backward jump or already there
  if (durationS <= 0 || dt <= 0) return targetHours;
  const maxStep = (diff / durationS) * dt * 2.5;
  if (diff <= maxStep || diff < 0.002) return targetHours;
  return (currentHours + maxStep) % 24;
}

const DAWN_HORIZON = srgbToLinear('#a8bfd4');
const DAWN_MID = srgbToLinear('#7b9cc2');
const DAWN_TOP = srgbToLinear('#4b6c94');
const DAWN_CLOUDS: readonly [Vec3, Vec3, Vec3, Vec3] = [
  srgbToLinear('#556888'),
  srgbToLinear('#758aa8'),
  srgbToLinear('#9fb2c9'),
  srgbToLinear('#cbd8e6'),
];

/**
 * Cool-pale dawn palette patch (distinct from dusk's warm orange/purple),
 * keeping every linear channel well below the 0.82 bloom budget.
 */
export function buildDawnTrackPatch(elDeg: number, weight01: number): DebugTrackPatch | null {
  const w = Math.min(Math.max(weight01, 0), 1);
  if (w <= 0.001) return null;
  const base = skyTrackAt(elDeg);
  const dayStops: [Vec3, Vec3, Vec3, Vec3] = [
    lerpVec3(base.dayStops[0], DAWN_HORIZON, w),
    lerpVec3(base.dayStops[1], DAWN_MID, w),
    lerpVec3(base.dayStops[2], DAWN_TOP, w),
    lerpVec3(base.dayStops[3], DAWN_TOP, w),
  ];
  const cloudBands: [Vec3, Vec3, Vec3, Vec3] = [
    lerpVec3(base.cloudBands[0], DAWN_CLOUDS[0], w),
    lerpVec3(base.cloudBands[1], DAWN_CLOUDS[1], w),
    lerpVec3(base.cloudBands[2], DAWN_CLOUDS[2], w),
    lerpVec3(base.cloudBands[3], DAWN_CLOUDS[3], w),
  ];
  const cloudHaze = lerpVec3(base.cloudHaze, DAWN_HORIZON, w);
  return {
    dayStops,
    cloudBands,
    cloudHaze,
    hazeLinear: dayStops[0],
    awayColor: lerpVec3(base.awayColor, DAWN_MID, w),
    sunTint: lerpVec3(base.sunTint, [0.85, 0.9, 0.96], w),
    bloomThreshold: 0.82,
  };
}
