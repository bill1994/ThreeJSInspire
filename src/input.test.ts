import { describe, it, expect } from 'vitest';
import { deadzone, expoCurve } from './input';

describe('deadzone', () => {
  it('reads pointer jitter inside the 4px dead zone as exact zero', () => {
    expect(deadzone(0)).toBe(0);
    expect(deadzone(3)).toBe(0);
    expect(deadzone(-3)).toBe(0);
    expect(deadzone(4)).toBe(0);
    expect(deadzone(-4)).toBe(0);
  });

  it('produces a positive steer magnitude as soon as drag leaves the dead zone', () => {
    expect(deadzone(5)).toBeGreaterThan(0);
    expect(deadzone(-5)).toBeLessThan(0);
  });

  it('is sign symmetric', () => {
    expect(deadzone(-5)).toBe(-deadzone(5));
    expect(deadzone(-37)).toBe(-deadzone(37));
    expect(deadzone(-999)).toBe(-deadzone(999));
  });

  it('is monotonic in magnitude and saturates at 1', () => {
    let prev = 0;
    for (let px = 0; px <= 400; px += 1) {
      const v = deadzone(px);
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      expect(v).toBeLessThanOrEqual(1);
      prev = v;
    }
    expect(deadzone(400)).toBe(1);
    expect(deadzone(1e9)).toBe(1);
  });

  it('sanitizes non-finite input to zero instead of leaking NaN into the flight model', () => {
    expect(deadzone(Number.NaN)).toBe(0);
    expect(deadzone(Number.POSITIVE_INFINITY)).toBe(0);
    expect(deadzone(Number.NEGATIVE_INFINITY)).toBe(0);
  });
});

describe('expoCurve', () => {
  it('pins the ends and the centre', () => {
    expect(expoCurve(0)).toBe(0);
    expect(expoCurve(1)).toBeCloseTo(1, 9);
    expect(expoCurve(-1)).toBeCloseTo(-1, 9);
  });

  it('softens the middle for fine altitude trims', () => {
    expect(expoCurve(0.5)).toBeCloseTo(0.5 * (0.35 + 0.65 * 0.25), 9);
    expect(expoCurve(0.1)).toBeLessThan(0.04);
  });

  it('is odd and monotonic', () => {
    for (let v = -1; v < 1; v += 0.05) {
      expect(expoCurve(-v)).toBeCloseTo(-expoCurve(v), 9);
      expect(expoCurve(v + 0.05)).toBeGreaterThan(expoCurve(v));
    }
  });

  it('k = 0 is the identity and NaN reads as 0', () => {
    expect(expoCurve(0.37, 0)).toBeCloseTo(0.37, 9);
    expect(expoCurve(Number.NaN)).toBe(0);
  });
});
