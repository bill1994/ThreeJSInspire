import { describe, it, expect } from 'vitest';
import {
  DEADZONE_V2_PX,
  INPUT_EXPO,
  STEER_RADIUS_PX,
  STEER_RADIUS_Y_V2_PX,
  applySteer,
  deadzone,
  expoCurve,
  pullFloatingAnchor,
} from './input';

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
    expect(expoCurve(0.5)).toBeCloseTo(0.5 * (0.6 + 0.4 * 0.25), 9);
    expect(expoCurve(0.1)).toBeLessThan(0.065);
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

describe('applySteer & pullFloatingAnchor (v2 drag geometry)', () => {
  it('lengthens vertical full-deflection radius and widens the level-flight deadzone', () => {
    const out = { x: 0, y: 0 };
    applySteer(0, -16, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(out).toEqual({ x: 0, y: 0 });

    // Horizontal reaches full deflection at 120 px, while vertical is still partial there.
    applySteer(120, 0, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(out.x).toBeCloseTo(1, 9);
    applySteer(0, -120, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(out.y).toBeGreaterThan(-0.5);
    expect(out.y).toBeLessThan(0);

    applySteer(0, -220, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(out.y).toBeCloseTo(-1, 9);
  });

  it('floating anchor tracks overswipe so reversing down levels smoothly before diving', () => {
    const anchor = { x: 200, y: 500 };
    const out = { x: 0, y: 0 };
    // Swipe up 400 px past the rim -> anchor pulls up to clientY + 220 (= 320).
    let clientY = 100;
    pullFloatingAnchor(anchor, 200, clientY, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX);
    expect(anchor.y).toBeCloseTo(clientY + STEER_RADIUS_Y_V2_PX, 9);

    // Slide down just 30 px: climb immediately reduces instead of staying stuck on a dead zone.
    clientY += 30;
    pullFloatingAnchor(anchor, 200, clientY, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX);
    applySteer(0, clientY - anchor.y, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(out.y).toBeGreaterThan(-0.9);
    expect(out.y).toBeLessThan(0);

    // Sliding down ~220 px lands in the level-flight deadzone cushion without instantly diving.
    clientY = 100 + 220;
    pullFloatingAnchor(anchor, 200, clientY, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX);
    applySteer(0, clientY - anchor.y, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(out.y).toBe(0);
  });

  it('handles non-finite coordinates without producing NaN', () => {
    const anchor = { x: 100, y: 100 };
    const out = { x: 0, y: 0 };
    pullFloatingAnchor(anchor, Number.NaN, Number.POSITIVE_INFINITY, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX);
    applySteer(Number.NaN, Number.NaN, STEER_RADIUS_PX, STEER_RADIUS_Y_V2_PX, DEADZONE_V2_PX, INPUT_EXPO, out);
    expect(Number.isFinite(anchor.x) && Number.isFinite(anchor.y)).toBe(true);
    expect(out).toEqual({ x: 0, y: 0 });
  });
});
