import { describe, it, expect } from 'vitest';
import { stepPitchSpring, type PitchSpring } from './flight-v2';

const run = (s: PitchSpring, target: number, secs: number, dt = 1 / 60, log?: number[]) => {
  for (let t = 0; t < secs - 1e-9; t += dt) {
    stepPitchSpring(s, target, dt);
    log?.push(s.pitch);
  }
  return s;
};

describe('stepPitchSpring', () => {
  it('commands crisply: 0 -> 0.6 rad reaches 90% within 0.35 s, overshoot <= 2%', () => {
    const log: number[] = [];
    run({ pitch: 0, vel: 0 }, 0.6, 1.0, 1 / 60, log);
    expect(log[Math.round(0.35 * 60) - 1]).toBeGreaterThanOrEqual(0.54);
    expect(Math.max(...log)).toBeLessThanOrEqual(0.612);
  });

  it('releases slowly with a small overshoot: 0.6 -> 0', () => {
    const log: number[] = [];
    run({ pitch: 0.6, vel: 0 }, 0, 2.5, 1 / 60, log);
    expect(log[Math.round(0.5 * 60) - 1]).toBeGreaterThan(0.03);
    expect(Math.min(...log)).toBeGreaterThanOrEqual(-0.08);
    expect(Math.min(...log)).toBeLessThanOrEqual(-0.02);
    expect(Math.abs(log[Math.round(2.0 * 60) - 1])).toBeLessThan(0.017);
  });

  it('flies the same curve at 30 and 60 fps', () => {
    const a = run({ pitch: 0.6, vel: 0 }, 0, 1.2, 1 / 60);
    const b = run({ pitch: 0.6, vel: 0 }, 0, 1.2, 1 / 30);
    expect(Math.abs(a.pitch - b.pitch)).toBeLessThan(0.01);
  });

  it('survives a 0.1 s hitch and NaN input', () => {
    const s = run({ pitch: 0, vel: 0 }, 1.2, 1, 0.1);
    expect(Number.isFinite(s.pitch) && Math.abs(s.pitch - 1.2) < 0.05).toBe(true);
    stepPitchSpring(s, Number.NaN, 1 / 60);
    expect(Number.isFinite(s.pitch) && Number.isFinite(s.vel)).toBe(true);
  });
});
