import { describe, it, expect } from 'vitest';
import { FLIGHT_V2, gammaFollow, noseUpAuthority, stepPitchSpring, type PitchSpring } from './flight-v2';
import { createFlightState, stepFlight } from './game';

const run = (s: PitchSpring, target: number, secs: number, dt = 1 / 60, log?: number[]) => {
  for (let t = 0; t < secs - 1e-9; t += dt) {
    stepPitchSpring(s, target, dt);
    log?.push(s.pitch);
  }
  return s;
};

describe('stepPitchSpring', () => {
  it('commands with weight: 0 -> 0.6 rad reaches 90% within 0.5 s, overshoot <= 2%', () => {
    const log: number[] = [];
    run({ pitch: 0, vel: 0 }, 0.6, 1.4, 1 / 60, log);
    expect(log[Math.round(0.5 * 60) - 1]).toBeGreaterThanOrEqual(0.54);
    expect(Math.max(...log)).toBeLessThanOrEqual(0.612);
  });

  it('releases slowly with a small overshoot: 0.6 -> 0', () => {
    const log: number[] = [];
    run({ pitch: 0.6, vel: 0 }, 0, 3.0, 1 / 60, log);
    expect(log[Math.round(0.5 * 60) - 1]).toBeGreaterThan(0.03);
    expect(Math.min(...log)).toBeGreaterThanOrEqual(-0.08);
    expect(Math.min(...log)).toBeLessThanOrEqual(-0.02);
    expect(Math.abs(log[Math.round(2.5 * 60) - 1])).toBeLessThan(0.017);
  });

  it('flies the same curve at 30 and 60 fps', () => {
    const a = run({ pitch: 0.6, vel: 0 }, 0, 1.2, 1 / 60);
    const b = run({ pitch: 0.6, vel: 0 }, 0, 1.2, 1 / 30);
    expect(Math.abs(a.pitch - b.pitch)).toBeLessThan(0.01);
  });

  it('survives a 0.1 s hitch and NaN input', () => {
    const s = run({ pitch: 0, vel: 0 }, 1.2, 1.5, 0.1);
    expect(Number.isFinite(s.pitch) && Math.abs(s.pitch - 1.2) < 0.05).toBe(true);
    stepPitchSpring(s, Number.NaN, 1 / 60);
    expect(Number.isFinite(s.pitch) && Number.isFinite(s.vel)).toBe(true);
  });

  it('caps pitch angular velocity on climb-to-dive reversal (+0.8 -> -1.2)', () => {
    const s: PitchSpring = { pitch: 0.8, vel: 0 };
    let peakRate = 0;
    let crossZeroT = -1;
    for (let i = 0; i < 120; i++) {
      stepPitchSpring(s, -1.2, 1 / 60);
      peakRate = Math.max(peakRate, Math.abs(s.vel));
      if (crossZeroT < 0 && s.pitch <= 0) crossZeroT = (i + 1) / 60;
    }
    expect(peakRate).toBeLessThanOrEqual(FLIGHT_V2.PITCH_MAX_RATE + 1e-6);
    expect(crossZeroT).toBeGreaterThanOrEqual(0.33);
  });
});

describe('gammaFollow & noseUpAuthority & stepFlight v2', () => {
  it('path lags the nose ~0.30 s at cruise, slower when slow', () => {
    const t63 = (speed: number) => {
      let g = 0;
      let t = 0;
      while (g < 0.3 * 0.632 && t < 3) {
        g = gammaFollow(g, 0.3, speed, 1 / 60, 46);
        t += 1 / 60;
      }
      return t;
    };
    expect(t63(46)).toBeGreaterThan(0.26);
    expect(t63(46)).toBeLessThan(0.34);
    expect(t63(23)).toBeGreaterThanOrEqual(0.55);
  });

  it('caps the visible angle of attack', () => {
    expect(Math.abs(1.0 - gammaFollow(0, 1.0, 46, 1 / 60, 46))).toBeLessThanOrEqual(0.35 + 1e-9);
  });

  it('nose-up authority: full at cruise, floor at stall, monotonic', () => {
    expect(noseUpAuthority(46, 22, 46)).toBeCloseTo(1, 9);
    expect(noseUpAuthority(22, 22, 46)).toBeCloseTo(0.35, 9);
    expect(noseUpAuthority(10, 22, 46)).toBeCloseTo(0.35, 9);
    expect(noseUpAuthority(30, 22, 46)).toBeLessThan(noseUpAuthority(40, 22, 46));
    expect(noseUpAuthority(Number.NaN, 22, 46)).toBeCloseTo(0.35, 9);
  });

  it('v2 half pull-up builds climb with weight (vs v1 13.6 m/s at 0.1 s)', () => {
    const s = createFlightState(120);
    let prevY = s.pos.y;
    const climb: number[] = [];
    for (let i = 0; i < 60; i++) {
      stepFlight(s, 1 / 60, { x: 0, y: -0.5 }, undefined, 'v2');
      climb.push((s.pos.y - prevY) * 60);
      prevY = s.pos.y;
    }
    expect(climb[5]).toBeLessThanOrEqual(8);
    expect(climb[47]).toBeGreaterThanOrEqual(14);
    expect(s.pitch - s.gamma).toBeGreaterThanOrEqual(0);
  });

  it('v1 mode keeps gamma pinned to pitch', () => {
    const s = createFlightState(120);
    for (let i = 0; i < 30; i++) stepFlight(s, 1 / 60, { x: 0, y: -0.5 });
    expect(s.gamma).toBe(s.pitch);
  });
});

describe('v2 stall & pushover airspeed ramps', () => {
  it('v2 pinned stick: no single-frame airspeed jump, still reaches the apex', () => {
    const s = createFlightState(120);
    let prev = s.speed;
    let maxJump = 0;
    let sawHover = false;
    for (let i = 0; i < 60 * 8; i++) {
      stepFlight(s, 1 / 60, { x: 0, y: -1 }, undefined, 'v2');
      maxJump = Math.max(maxJump, Math.abs(s.speed - prev));
      prev = s.speed;
      if (s.phase === 'hover') sawHover = true;
    }
    expect(sawHover).toBe(true);
    expect(maxJump).toBeLessThanOrEqual(6);
  });

  it('v2 pushover does not climb back up after the hang (v1: +3 m)', () => {
    const s = createFlightState(120);
    for (let i = 0; i < 60 * 15 && s.phase !== 'pushover'; i++) {
      stepFlight(s, 1 / 60, { x: 0, y: -1 }, undefined, 'v2');
    }
    expect(s.phase).toBe('pushover');
    const y0 = s.pos.y;
    let maxY = y0;
    for (let i = 0; i < 60 * 5 && s.phase === 'pushover'; i++) {
      stepFlight(s, 1 / 60, { x: 0, y: 0 }, undefined, 'v2');
      maxY = Math.max(maxY, s.pos.y);
    }
    expect(maxY - y0).toBeLessThanOrEqual(1.0);
  });

  it('v2 re-climb after recovery is speed-gated (v1: ~60 deg at 16 m/s)', () => {
    const s = createFlightState(120);
    let cruiseAgain = false;
    let worst = 0;
    for (let i = 0; i < 60 * 10; i++) {
      stepFlight(s, 1 / 60, { x: 0, y: -1 }, undefined, 'v2');
      if (s.hadPushover && s.phase === 'cruise') cruiseAgain = true;
      if (cruiseAgain && s.phase === 'cruise' && s.speed < 30) worst = Math.max(worst, s.pitch);
    }
    expect(worst).toBeLessThanOrEqual(0.5);
  });
});
