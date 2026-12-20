import { describe, it, expect } from 'vitest';
import { SUN_POSITION, sunDirectionFor } from './palettes';
import { TUNING_RANGES, CAMERA_TUNING, clampTuning } from './camera-rig';
import { camPreset } from './visual-presets';
import { parseCamRaw, parseFov } from './qa';

describe('free-play sun helper', () => {
  it('derives the shipped SUN_DIRECTION from SUN_POSITION', () => {
    expect(sunDirectionFor(SUN_POSITION)).toEqual([
      expect.closeTo(0.20798, 4),
      expect.closeTo(0.12132, 4),
      expect.closeTo(-0.97061, 4),
    ]);
  });
});

describe('free-play camera ranges', () => {
  it('keeps shipped defaults while widening the ranges', () => {
    expect(CAMERA_TUNING).toEqual({ fovKick: 9, bankFollow: 0.28, pitchFollow: 0.42, distance: 30, height: 6.8 });
    expect(TUNING_RANGES.fovKick).toEqual([0, 15]);
    expect(TUNING_RANGES.bankFollow).toEqual([0, 1]);
    expect(TUNING_RANGES.distance).toEqual([6, 120]);
    expect(TUNING_RANGES.height).toEqual([1, 40]);
  });

  it('clamps the widened tuning without NaN poisoning', () => {
    expect(clampTuning({ distance: 500 }).distance).toBe(120);
    expect(clampTuning({ height: -5 }).height).toBe(1);
    expect(clampTuning({ bankFollow: 0.9 }).bankFollow).toBe(0.9);
  });

  it('resolves ?cam= presets and dist,height pairs', () => {
    expect(camPreset('lowChase')).toMatchObject({ distance: 18, height: 3.5 });
    expect(camPreset('18,3.5')).toMatchObject({ distance: 18, height: 3.5 });
    expect(camPreset('nonsense')).toBeNull();
  });
});

describe('free-play URL parsers', () => {
  it('validates cam/fov without throwing', () => {
    expect(parseCamRaw('lowChase')).toBe('lowChase');
    expect(parseCamRaw('')).toBeNull();
    expect(parseFov('70')).toBe(70);
    expect(parseFov('500')).toBeNull();
  });
});
