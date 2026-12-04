/**
 * src/flight-v2.ts — pure flight-feel v2 kinematics: asymmetric pitch spring,
 * nose/flight-path lag (`gammaFollow`), and speed-gated nose-up authority.
 */

export const FLIGHT_V2 = {
  /** Pitch spring natural frequency when actively commanding nose deflection (rad/s). */
  PITCH_OMEGA_CMD: 5.2,
  /** Pitch spring damping ratio when commanding (near-critical, <= 2% overshoot). */
  PITCH_ZETA_CMD: 0.9,
  /** Pitch spring natural frequency when releasing stick toward level (rad/s, slower linger). */
  PITCH_OMEGA_REL: 3.2,
  /** Pitch spring damping ratio when releasing (~10% visible settle overshoot). */
  PITCH_ZETA_REL: 0.6,
  /** Maximum pitch angular rate (rad/s, ~83 deg/s) to prevent instantaneous nose snaps. */
  PITCH_MAX_RATE: 1.45,
  /** Fixed substep (s) for spring integration stability up to DT_CLAMP. */
  SPRING_SUBSTEP: 1 / 120,
  /** Base exponential convergence rate (1/s) of flight path gamma toward nose pitch. */
  GAMMA_RATE: 2.8,
  /** Lower speed multiplier clamp for gamma follow at low airspeed. */
  GAMMA_SPEED_MIN: 0.35,
  /** Upper speed multiplier clamp for gamma follow at high airspeed. */
  GAMMA_SPEED_MAX: 1.4,
  /** Maximum visible angle of attack |pitch - gamma| (rad). */
  AOA_MAX: 0.35,
  /** Minimum nose-up pitch authority at/below stall speed (fraction of MAX_PITCH). */
  NOSE_UP_FLOOR: 0.35,
  /** Seconds over which airspeed bleeds linearly to 0 during apex hover. */
  HOVER_BLEED_T: 0.15,
  /** Seconds over which airspeed ramps up to RECOVERY_SPEED on pushover entry. */
  RECOVER_RAMP_T: 0.25,
} as const;

export interface PitchSpring {
  pitch: number;
  vel: number;
}

const MAX_SPRING_DT = 0.1;

/**
 * Step an asymmetric second-order pitch spring in place.
 * Releasing toward neutral (`|target| < |s.pitch|`) uses softer frequency and
 * damping for a weighted settle with ~10% overshoot; commanding uses crisp response.
 */
export function stepPitchSpring(
  s: PitchSpring,
  target: number,
  dt: number,
  omegaScale: number = 1,
): PitchSpring {
  if (!Number.isFinite(s.pitch)) s.pitch = 0;
  if (!Number.isFinite(s.vel)) s.vel = 0;
  if (!Number.isFinite(dt) || dt <= 0) return s;

  const d = dt > MAX_SPRING_DT ? MAX_SPRING_DT : dt;
  const tgt = Number.isFinite(target) ? target : s.pitch;
  const scale = Number.isFinite(omegaScale) && omegaScale > 0 ? omegaScale : 1;

  const steps = Math.max(1, Math.ceil(d / FLIGHT_V2.SPRING_SUBSTEP));
  const h = d / steps;
  const maxRate = FLIGHT_V2.PITCH_MAX_RATE * scale;

  for (let i = 0; i < steps; i += 1) {
    const releasing = Math.abs(tgt) < Math.abs(s.pitch);
    const omega = (releasing ? FLIGHT_V2.PITCH_OMEGA_REL : FLIGHT_V2.PITCH_OMEGA_CMD) * scale;
    const zeta = releasing ? FLIGHT_V2.PITCH_ZETA_REL : FLIGHT_V2.PITCH_ZETA_CMD;
    s.vel += (omega * omega * (tgt - s.pitch) - 2 * zeta * omega * s.vel) * h;
    if (s.vel > maxRate) s.vel = maxRate;
    else if (s.vel < -maxRate) s.vel = -maxRate;
    s.pitch += s.vel * h;
  }

  return s;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Exponentially converge flight-path angle `gamma` toward nose `pitch`, scaled by
 * airspeed ratio and capped at `AOA_MAX` so the visible angle of attack stays bounded.
 */
export function gammaFollow(
  gamma: number,
  pitch: number,
  speed: number,
  dt: number,
  cruiseSpeed: number,
): number {
  const p = Number.isFinite(pitch) ? pitch : 0;
  const g = Number.isFinite(gamma) ? gamma : p;
  if (!Number.isFinite(dt) || dt <= 0) return clamp(g, p - FLIGHT_V2.AOA_MAX, p + FLIGHT_V2.AOA_MAX);

  const d = dt > MAX_SPRING_DT ? MAX_SPRING_DT : dt;
  const spd = Number.isFinite(speed) ? speed : cruiseSpeed;
  const ref = Number.isFinite(cruiseSpeed) && cruiseSpeed > 0 ? cruiseSpeed : 1;
  const speedMul = clamp(spd / ref, FLIGHT_V2.GAMMA_SPEED_MIN, FLIGHT_V2.GAMMA_SPEED_MAX);
  const rate = FLIGHT_V2.GAMMA_RATE * speedMul;
  const alpha = 1 - Math.exp(-rate * d);
  const next = g + (p - g) * (alpha > 1 ? 1 : alpha);
  return clamp(next, p - FLIGHT_V2.AOA_MAX, p + FLIGHT_V2.AOA_MAX);
}

/**
 * Smooth nose-up pitch authority multiplier gated by airspeed: full authority at
 * cruise, dropping smoothly to `NOSE_UP_FLOOR` at and below stall speed.
 */
export function noseUpAuthority(
  speed: number,
  stallSpeed: number,
  cruiseSpeed: number,
): number {
  if (!Number.isFinite(speed) || !Number.isFinite(stallSpeed) || !Number.isFinite(cruiseSpeed)) {
    return FLIGHT_V2.NOSE_UP_FLOOR;
  }
  const span = cruiseSpeed - stallSpeed;
  if (span <= 0) return FLIGHT_V2.NOSE_UP_FLOOR;
  const t = smoothstep01((speed - stallSpeed) / span);
  return FLIGHT_V2.NOSE_UP_FLOOR + (1 - FLIGHT_V2.NOSE_UP_FLOOR) * t;
}
