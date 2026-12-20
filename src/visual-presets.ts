/**
 * src/visual-presets.ts — free-play camera framing presets.
 *
 * Palette and post-processing presets retired: the shipped look is the only
 * one exposed, while `?cam=<preset|dist,height>` stays as a framing diagnostic.
 * Presets stay inside the widened TUNING_RANGES.
 */
import { clampTuning, type CameraTuning } from './camera-rig';

/**
 * Free-play chase presets. `sunset` is the shipped CAM_DISTANCE/HEIGHT.
 * `lowChase` / `highWide` / `acro` stay inside TUNING_RANGES and only touch
 * distance/height — fovKick/bankFollow remain director-driven per frame.
 */
export const CAM_PRESETS = {
  sunset: { distance: 30, height: 6.8 },
  lowChase: { distance: 18, height: 3.5 },
  highWide: { distance: 55, height: 14 },
  acro: { distance: 12, height: 4 },
} as const satisfies Record<string, Partial<CameraTuning>>;

export type CamPresetName = keyof typeof CAM_PRESETS;

/** Resolve `?cam=<preset|dist,height>` — preset name or `dist,height` numbers. */
export function camPreset(
  raw: string | null | undefined,
): Partial<CameraTuning> | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  if (raw in CAM_PRESETS) return { ...(CAM_PRESETS as Record<string, Partial<CameraTuning>>)[raw] };
  const parts = raw.split(',').map((s) => s.trim());
  if (parts.length > 2) return null;
  const nums = parts.map((p) => (p === '' ? Number.NaN : Number(p)));
  const out: Partial<CameraTuning> = {};
  if (parts[0] !== undefined && parts[0] !== '' && Number.isFinite(nums[0])) out.distance = nums[0];
  if (parts.length === 2 && parts[1] !== '' && Number.isFinite(nums[1])) out.height = nums[1];
  if (Object.keys(out).length === 0) return null;
  return clampTuning(out);
}
