/**
 * src/game.ts — the single entry point the app calls.
 *
 * `initGame` mounts plane + input + camera rig + feel + HUD + audio and returns an
 * `update(t, dt)` that advances the flight model, then (in late-update order) the
 * camera, the contrails and the HUD readouts. Nothing here may throw: a missing GLB,
 * a blocked AudioContext or a DOM-less host all degrade instead of failing boot.
 *
 * The flight model and the smoothing live in exported pure functions so they are
 * testable in node without a renderer.
 */
import * as THREE from 'three';
import { FloatContact, surfaceEffect, type FloatPair } from './surface-interaction';
import { initPlane } from './plane';
import {airframeLight} from './archipelago-light';
import { initInput, INPUT_EXPO, STEER_RADIUS_PX, STEER_RADIUS_V2_PX, DEADZONE_V2_PX } from './input';
import { initCameraRig, smoothCamera, CAM_FOV_KICK, type CameraTuning, type FlightPose, type Vec3 } from './camera-rig';
import { initCameraRigV2 } from './camera-rig-v2';
import { initFeel, seaRumble01, CONTRAIL_BANK, CONTRAIL_SPEED, SPRAY_BACK } from './feel';
import { initStreaks } from './wind-streaks';
import {DAYLIGHT,daylightWeight} from './daylight';
import { createSpiralState, stepSpiral } from './spiral';
import { createDirector, DIRECTOR } from './director';
import { HUD_BUS_DEFAULTS, defaultHudReadout, initHud, type HudHandle, type HudReadout } from './hud';
import { initAudio, type AudioHandle } from './audio';
import { STALL, stall01 } from './stall';
import { SKIM, skim01, waterHit01 } from './skim';
import { IN_CLOUD, cloudProximity01, veilTintCss, whiteout01, WHITEOUT_MAX, type CloudBlob } from './in-cloud';
import type { Comfort } from './comfort';
import { portraitAspect } from './portrait';
import type { FeelMode } from './feel-mode';
import { FLIGHT_V2, gammaFollow, noseUpAuthority, stepPitchSpring, type PitchSpring } from './flight-v2';

export { smoothCamera };

export interface GameHandles {
  update(t: number, dt: number): void;
  /** 每帧由 main 喂进来：近景云的包围体，白雾/相机/台词共用一份。 */
  setClouds(blobs: readonly CloudBlob[]): void;
  /** 抓帧摆位：把飞机直接放到给定坐标，省掉「飞过去碰运气」。 */
  setPose(x: number, y: number, z: number): void;
  /**
   * Live aircraft position, so the composition root can re-centre the far field (near-field
   * puff clouds, background cloud ring, sky dome) under the aircraft. Read-only view, no allocation.
   */
  pose(): { x: number; y: number; z: number; speed01?: number; skim?: number; dive?: number; yaw?: number; bank?: number; floats?: FloatPair };
  /**
   * Dive factor 0..1, positive when the nose is down and the aircraft is losing height.
   * The post pipeline drives its speed lines from this, so it has to be the same value the
   * flight model used this frame rather than a second reading of the camera.
   */
  dive01(): number;
  /**
   * P1-1 Q4: quality path for the feel systems (spray + mist park on low).
   * The world handles sea/puffs/bg-cumulus baked layer; feel belongs to game, so the tier
   * arrives here instead.
   */
  setQuality(high: boolean): void;
  setHudVisible(visible: boolean): void;
  setTimeControlVisible(visible: boolean): void;
  addTrauma(amount: number): void;
  applySlowdown(durationS: number): void;
  dispose(): void;
}

/** Seconds of flight before the closing "just breathe." line may appear. */
export const BREATHE_AT = 10;

/**
 * P1-1 Q4: world-space spray drift from the nose-frame forward axis.
 * fx/fz are -sy/-cy, so negating them pushes the plume backward behind the
 * plane at SPRAY_BACK m/s. Pure so the frame wiring stays a one-line call.
 */
export function sprayBackwash(fx: number, fz: number): { x: number; z: number } {
  const x = Number.isFinite(fx) ? fx : 0;
  const z = Number.isFinite(fz) ? fz : 0;
  // +0 normalises -0 away (vitest toEqual tells them apart; the GPU cannot).
  return { x: -x * SPRAY_BACK + 0, z: -z * SPRAY_BACK + 0 };
}

/**
 * P1-1 Q4: looped water-voice level — skim x speed past the 0.5 skim gate,
 * 0 below it. Pure; the 0.2 s fades live on the audio side.
 */
export function waterLevel01(skim: number, speed01: number): number {
  if (!Number.isFinite(skim) || !Number.isFinite(speed01)) return 0;
  if (skim <= 0.5) return 0;
  return Math.min(Math.max(skim, 0), 1) * Math.min(Math.max(speed01, 0), 1);
}

// Limit automation traffic while still sending exact silence on leaving a layer.
function audioLevelChanged(value: number, last: number): boolean {
  return Math.abs(value - last) > 0.01 || ((value === 0 || value === 1) && value !== last);
}

/**
 * P2-2 G 黑边（spec §3-4）：改出臂、峰值、时长三定数。
 * 0.7 只管「大动作」——巡航小起伏（dive01<0.7）连边沿都凑不上。
 */
export const G_DIVE_ARM = 0.7;
export const G_FLASH_PEAK = 0.25;
export const G_FLASH_TIME = 0.25;

/**
 * 改出边沿才开火：上帧在 0.7 上、本帧跌回 0.7（含）。
 * 进入边沿不开（那是 dive pulse 的活）；NaN 上帧按没进去过处理。
 */
export function gFlashTrigger(lastDive01: number, dive01: number): boolean {
  if (!Number.isFinite(dive01)) return false;
  if (!Number.isFinite(lastDive01)) return false;
  return lastDive01 > G_DIVE_ARM && dive01 <= G_DIVE_ARM;
}

/** 线性回零：0.25 峰 ÷ 0.25s = 每秒走 1.0，dt 再大也不超调到负数。 */
export function gFlashDecay(g: number, dt: number): number {
  if (!Number.isFinite(g) || g <= 0) return 0;
  if (!Number.isFinite(dt) || dt <= 0) return g;
  return Math.max(0, g - dt * (G_FLASH_PEAK / G_FLASH_TIME));
}

/**
 * FLT-03：失速预警/事件双态分派。stall01 > 0.5 是事件态（真失速），
 * stallWarn 先行一步是预警态（速度在掉但还没破 0.5）；两者 cue id 不同，
 * warn 先弹、event 后顶掉，单行显示不打架。其余情况 null。
 */
export function stallCueId(stall01: number, stallWarn: boolean): 'stall' | 'stall_warn' | null {
  if (stall01 > 0.5) return 'stall';
  if (stallWarn) return 'stall_warn';
  return null;
}

/** Flight model constants. Everything the tuning pass needs lives here. */
export const FLIGHT = {
  /** Longest step the integrator will take (a tab-switch hitch must not teleport). */
  DT_CLAMP: 0.1,
  MAX_BANK: 1.05,
  MAX_PITCH: 1.2,
  /** Turn rate at a 90 degree bank, rad/s. */
  TURN_RATE: 1.25,
  /** Exponential approach rates (1/s). */
  BANK_ATTACK: 6.5,
  PITCH_ATTACK: 6,
  SPEED_ATTACK: 1.6,
  /** Airspeed of a comfortable cruise — the reference the energy model balances at. */
  MIN_SPEED: 34,
  MAX_SPEED: 78,
  CRUISE_SPEED: 46,
  /** Speed gained per m/s of sink (and lost per m/s of climb). */
  DIVE_GAIN: 16,
  /**
   * Airspeed (m/s) below which the aircraft has no control authority: the apex hang
   * fires here, and free fall only hands the stick back once the dive rebuilds it.
   */
  STALL_SPEED: 22,
  /** m/s² of engine thrust, and the quadratic drag that balances it at CRUISE_SPEED. */
  THRUST: 6,
  /** THRUST / CRUISE_SPEED² — kept literal so it stays a compile-time constant. */
  DRAG_K: 6 / (46 * 46),
  /** Seconds the aircraft hangs at the apex before gravity takes over. */
  HOVER_HOLD: 0.5,
  /** Real-time hit-stop (s) on hover entry — the "top of the zoom climb" beat. */
  HOVER_FREEZE: 0.08,
  /** Nose-up attitude the apex needs before it counts as a zoom climb. */
  HOVER_PITCH: 0.25,
  /**
   * P0-5 stall warning: metres per second above STALL_SPEED where the approach
   * beat starts. Same attitude gate as the apex, speed line drawn one margin
   * early — at a typical zoom-climb bleed this buys the ~0.6 s triple.
   */
  STALL_WARN_MARGIN: 4,
  /** Seconds of real flight required before another apex may fire. */
  APEX_COOLDOWN: 1.2,
  /** Camera trauma on the apex (importance tier: medium). */
  APEX_TRAUMA: 0.3,
  /** Pitch the nose falls to in free fall, the sink cap, and the recovery floor. */
  FALL_PITCH: -1.1,
  FALL_MAX_SINK: 32,
  FALL_MIN_AIRSPEED: 6,
  /** How fast the fall rebuilds airspeed (1/s). */
  FALL_SPEED_ATTACK: 2.2,
  /**
   * Pushover recovery (flight-feel P0-1): the gentle arc that replaces the old
   * free-fall-as-recovery. hover hangs, pushover arcs back to level, and the
   * legacy fall survives only as a mechanism-failure fuse (see FALL_HARD_CAP).
   */
  /** Seconds a pushover arcs before handing back to cruise. */
  PUSHOVER_T: 1.0,
  /** Near-level pitch a pushover converges to (rad). */
  PUSHOVER_PITCH: 0.08,
  /** Extra seconds granted per extension while the stick stays pinned back. */
  PUSHOVER_EXTEND: 0.3,
  /** Max extensions per pushover; spent + slow means the fuse, not more arc. */
  PUSHOVER_EXTENSIONS: 2,
  /** Airspeed snapped on pushover entry — rebuilt flight, not rebuilt hope. */
  RECOVERY_SPEED: 18,
  /** A single fall segment never outlives this; the pushover interrupts it. */
  FALL_HARD_CAP: 0.8,
  /** Metres below ALT_MAX where the climb starts getting damped (no wall hit). */
  CEILING_CUSHION: 30,
  /** Nose-up attitude the water catch pulls to before letting go. */
  WATER_PULLUP_PITCH: 0.12,
  /** Camera trauma for a full-severity water contact (importance tier: small/medium). */
  WATER_TRAUMA: 0.35,
  ALT_MIN: 6,
  ALT_MAX: 240,
  START_Y: 60,
} as const;

/** Where the aircraft is in the zoom-climb beat (see `stepFlight`). */
export type FlightPhase = 'cruise' | 'hover' | 'pushover' | 'fall';

export interface FlightState {
  pos: Vec3;
  /** Radians. 0 = nose along -Z (toward the sun); right turns DECREASE yaw. */
  yaw: number;
  /** Radians. + = nose up. */
  pitch: number;
  /** Radians. Flight-path pitch angle (`=== pitch` in v1; lags nose in v2 cruise). */
  gamma: number;
  /** Pitch spring angular velocity (rad/s, used in v2 cruise). */
  pitchVel: number;
  /** Remaining seconds of pushover airspeed ramp (v2). */
  recoverRamp: number;
  /** Radians. + = right wing down. */
  bank: number;
  /** Metres per second along the nose. */
  speed: number;
  /** 0..1 stylised stall intensity, written by `stepFlight` every step. */
  stall: number;
  /** Cruise, hanging at the apex, or in free fall. */
  phase: FlightPhase;
  /** Extra vertical speed (m/s, + up) carried while hovering or falling. 0 in cruise. */
  vy: number;
  /** Seconds left of the apex hang. */
  hoverT: number;
  /** Seconds left of the current pushover arc. */
  pushoverT: number;
  /** Extensions still available in the current pushover. */
  pushoverExt: number;
  /** Seconds spent in the current fall segment (FALL_HARD_CAP fuse). */
  fallT: number;
  /** True once a pushover has run: re-hover then needs a seen-loose stick. */
  hadPushover: boolean;
  /**
   * True when the stick has been near centre since the last pushover exit
   * (or when no pushover has run yet). A pinned stick blocks re-hover and
   * routes straight back into the pushover instead of chaining hangs.
   */
  stickLoose: boolean;
  /** Seconds left of the hit-stop; while > 0 the airframe does not advance. */
  freeze: number;
  /** 0..1 deck-skim amount (see skim.ts), written every step. */
  skim: number;
  /** Seconds before another apex hover may fire. */
  apexCooldown: number;
  /** 0..1 severity of a water contact this step; decays to 0 on the next one. */
  waterHit: number;
  /**
   * P0-5 stall warning (level signal, recomputed every cruise step): true while
   * the attitude already qualifies for the apex and the speed is inside one
   * STALL_WARN_MARGIN above the line. The frame loop turns the rising edge
   * into the triple — shake, early line, strip flash, sting.
   */
  stallWarn: boolean;
}

export interface SteerLike {
  x: number;
  y: number;
}

const TAU = Math.PI * 2;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function finite(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

/** Frame-rate independent smoothing factor. */
function attack(dt: number, lambda: number): number {
  if (dt <= 0 || lambda <= 0) return 0;
  const a = 1 - Math.exp(-lambda * dt);
  return a > 1 ? 1 : a;
}

/** Wrap an angle into (-PI, PI]. NaN reads as 0. */
export function wrapAngle(a: number): number {
  if (!Number.isFinite(a)) return 0;
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
}

/** Unit nose direction for the current attitude. Writes into `out` (no allocation). */
export function flightForward(yaw: number, pitch: number, out: Vec3): Vec3 {
  const y = finite(yaw, 0);
  const p = finite(pitch, 0);
  const cp = Math.cos(p);
  out.x = -Math.sin(y) * cp;
  out.y = Math.sin(p);
  out.z = -Math.cos(y) * cp;
  return out;
}

/** 3t² - 2t³, ends pinned so the curve leaves 0 and 1 horizontally. */
function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * @param startY spawn altitude in metres. Defaults to `FLIGHT.START_Y`; the `?alt=` query
 *   parameter feeds it so a QA pass can drop the aircraft straight into the cloud slab
 *   (95..265 m) instead of spending a full climb cycle to get there. Clamped into the
 *   altitude band, so a nonsense value degrades to a legal spawn rather than a broken state.
 */
export function createFlightState(startY: number = FLIGHT.START_Y): FlightState {
  return {
    pos: { x: 0, y: clamp(Number.isFinite(startY) ? startY : FLIGHT.START_Y, FLIGHT.ALT_MIN, FLIGHT.ALT_MAX), z: 0 },
    yaw: 0,
    pitch: 0,
    gamma: 0,
    pitchVel: 0,
    recoverRamp: 0,
    bank: 0,
    speed: FLIGHT.CRUISE_SPEED,
    stall: 0,
    phase: 'cruise',
    vy: 0,
    hoverT: 0,
    pushoverT: 0,
    pushoverExt: FLIGHT.PUSHOVER_EXTENSIONS,
    fallT: 0,
    hadPushover: false,
    stickLoose: true,
    freeze: 0,
    skim: 0,
    apexCooldown: 0,
    waterHit: 0,
    stallWarn: false,
  };
}

const _fwd: Vec3 = { x: 0, y: 0, z: -1 };
const _pitchSpring: PitchSpring = { pitch: 0, vel: 0 };

/**
 * Advance the flight model one clamped step, in place.
 *
 * Input convention (one `steer` action for pointer and touch): x = + right, y = + drag
 * down. Drag up (y < 0) climbs, drag down (y > 0) dives, drag right banks right.
 *
 * Three phases make the zoom climb a beat rather than an instant:
 * `cruise` → `hover` (out of airspeed with the nose up: hang, hit-stop, then gravity)
 * → `pushover` (gentle arc back to near-level, airspeed snapped in) → back to
 * `cruise`. The legacy `fall` survives only as a mechanism-failure fuse.
 */
export function stepFlight(
  state: FlightState,
  dt: number,
  input: SteerLike,
  groundHeight?: (x:number,z:number)=>number,
  mode: FeelMode = 'v1',
): FlightState {
  const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, FLIGHT.DT_CLAMP) : 0;
  if (d === 0) {
    if (mode === 'v1') {
      state.gamma = state.pitch;
      state.pitchVel = 0;
    }
    return state;
  }

  // Hit-stop: a real-time pause on the airframe only (never on the game clock), so the
  // apex reads as an impact instead of a slide. Juice must return to rest by itself.
  if (state.freeze > 0) {
    state.freeze = Math.max(0, state.freeze - d);
    if (mode === 'v1') {
      state.gamma = state.pitch;
      state.pitchVel = 0;
    }
    return state;
  }

  const sx = clamp(finite(input?.x, 0), -1, 1);
  const sy = clamp(finite(input?.y, 0), -1, 1);

  state.apexCooldown = Math.max(0, finite(state.apexCooldown, 0) - d);
  state.waterHit = 0;
  const startX=state.pos.x, startZ=state.pos.z;
  // Sampled before the move: the skim floor uses the altitude the plane is already at.
  state.skim = skim01(finite(state.pos.y, FLIGHT.START_Y), state.pitch);

  if (state.phase === 'hover' && sy > 0.25) enterPushover(state, mode);
  if (state.phase === 'hover') stepHover(state, d, mode);
  else if (state.phase === 'pushover') stepPushover(state, d, sx, sy, mode);
  else if (state.phase === 'fall') stepFall(state, d, sy, mode);
  else stepCruise(state, d, sx, sy, mode);

  if (groundHeight) {
    const p=state.pos, dx=p.x-startX, dz=p.z-startZ;
    const ground=groundHeight(p.x,p.z);
    // Preview the next second of the current heading. Spend lift progressively
    // while retaining the player's pitch, bank and absolute flight ceiling.
    const fx=-Math.sin(state.yaw), fz=-Math.cos(state.yaw);
    let target=-Infinity;
    for (let i=1;i<=4;i++) {
      const ahead=state.speed*i/4;
      const h=groundHeight(p.x+fx*ahead,p.z+fz*ahead);
      if(h>0) target=Math.max(target,h+11-ahead*0.12);
    }
    if(target>p.y) p.y+=Math.min(26*d,(target-p.y)*(1-Math.exp(-3*d)));
    const swept=Math.max(ground,groundHeight(startX,startZ),groundHeight(startX+dx/2,startZ+dz/2));
    if(swept>0 && p.y<swept+8) {
      p.y=swept+8;
      state.vy=Math.max(0,state.vy);
    }
    if(ground>0) {
      state.skim=0;
      state.waterHit=0;
      if (mode === 'v1') {
        state.gamma = state.pitch;
        state.pitchVel = 0;
      }
      return state;
    }
  }
  state.skim = skim01(finite(state.pos.y, FLIGHT.START_Y), state.pitch);
  if (mode === 'v1') {
    state.gamma = state.pitch;
    state.pitchVel = 0;
  }
  return state;
}

function stepCruise(state: FlightState, d: number, sx: number, sy: number, mode: FeelMode = 'v1'): FlightState {
  // Loose-stick witness (P0-1 R2 gate): near-centre stick seen in cruise counts
  // toward allowing the NEXT hover. Pinned flight routes back to the pushover.
  if (Math.abs(sy) < 0.3) state.stickLoose = true;

  // attitude: bank from horizontal drag, pitch from vertical drag (inverted: up climbs)
  const bankTarget = FLIGHT.MAX_BANK * sx;
  // P0-2 sea cushion. The spec's "playerPitch" is the stick command (-MAX_PITCH
  // * sy); cruise holds no separate command state, so the deck-layer clamp lands
  // on the command before the attack blend — the command itself is floored, not
  // just the target. Mid layer floors the target; the deck layer floors the
  // command, doubles the bank recenter, and auto-trims toward +0.05 loose-stick.
  const inCushion = state.pos.y < SKIM.SEA_CUSHION_Y;
  const inFloor = state.pos.y < SKIM.SEA_RUMBLE_Y;
  let stickPitch = -FLIGHT.MAX_PITCH * sy;
  if (mode === 'v2' && stickPitch > 0) {
    const authPitch = stickPitch * noseUpAuthority(state.speed, FLIGHT.STALL_SPEED, FLIGHT.CRUISE_SPEED);
    // Low airspeed limits how much higher you can pull the nose, without commanding
    // the elevator to push an already-high zoom-climb nose down (STALL.NOSE_DROP owns that).
    stickPitch = Math.min(stickPitch, Math.max(state.pitch, authPitch));
  }
  const pathPitch = mode === 'v2' ? state.gamma : state.pitch;
  const clearance = Math.max(0, state.pos.y - SKIM.DECK_Y);
  const descent = Math.max(0, -Math.sin(pathPitch) * state.speed - state.vy);
  const safeLookT = mode === 'v2' ? 1.25 : 0.9;
  const safePitch = -Math.asin(Math.min(1, Math.max(0.10, clearance / Math.max(1, state.speed * safeLookT))));
  let pitchTarget = descent > 0 ? Math.max(stickPitch, safePitch) : stickPitch;
  if (inCushion) pitchTarget = Math.max(pitchTarget, SKIM.PITCH_FLOOR_DEEP);
  if (inFloor) {
    pitchTarget = Math.max(stickPitch, SKIM.PITCH_FLOOR_FLOOR);
    // The codebase's definition of a loose stick (|sy| < 0.3, same gate as the
    // hover witness): hands off at the deck and the cushion hands you +0.05.
    if (Math.abs(sy) < 0.3) pitchTarget = Math.max(pitchTarget, SKIM.PITCH_TRIM_FLOOR);
  }
  const recenterBoost = inFloor ? 2 : inCushion ? 1.5 : 1;
  const bankAttack = (mode === 'v2' ? FLIGHT.BANK_ATTACK * 0.78 : FLIGHT.BANK_ATTACK) * recenterBoost;
  state.bank += (bankTarget - state.bank) * attack(d, bankAttack);
  // Ceiling cushion (P0-1): inside CEILING_CUSHION while actually climbing, the
  // pitch increment runs at 0.4x, so ALT_MAX arrives as a slide, never a wall hit.
  // (vy is the hover/fall extra and stays 0 in cruise — the climb rate is read
  // off the trajectory vector instead.)
  const climbRate = Math.sin(pathPitch) * state.speed;
  const cushioned =
    state.pos.y > FLIGHT.ALT_MAX - FLIGHT.CEILING_CUSHION && climbRate > 0.5 && pitchTarget > state.pitch;
  if (mode === 'v2') {
    _pitchSpring.pitch = state.pitch;
    _pitchSpring.vel = state.pitchVel;
    stepPitchSpring(_pitchSpring, pitchTarget, d, cushioned ? 0.6 : 1);
    state.pitch = _pitchSpring.pitch;
    state.pitchVel = _pitchSpring.vel;
  } else {
    const pitchAttack = cushioned ? FLIGHT.PITCH_ATTACK * 0.4 : FLIGHT.PITCH_ATTACK;
    state.pitch += (pitchTarget - state.pitch) * attack(d, pitchAttack);
  }
  state.bank = clamp(state.bank, -FLIGHT.MAX_BANK, FLIGHT.MAX_BANK);
  if (state.pitch > FLIGHT.MAX_PITCH) {
    state.pitch = FLIGHT.MAX_PITCH;
    if (state.pitchVel > 0) state.pitchVel = 0;
  } else if (state.pitch < -FLIGHT.MAX_PITCH) {
    state.pitch = -FLIGHT.MAX_PITCH;
    if (state.pitchVel < 0) state.pitchVel = 0;
  }

  // yaw: positive bank = right wing down = right turn = yaw decreases
  state.yaw = wrapAngle(state.yaw - FLIGHT.TURN_RATE * Math.sin(state.bank) * d);

  // Stylised stall (see stall.ts): nose up + no airspeed presses the nose down. It must
  // not press the whole forward vector down — that flipped _fwd.y negative at stall >
  // 0.62 and flew a pinned back-stick into the ground. Lowering pitch feeds back into
  // stall01 next frame: the same self-limiting loop without betraying the control.
  const stallSpeed01 = clamp((state.speed - FLIGHT.MIN_SPEED) / (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED), 0, 1);
  const stall = stall01(state.pitch, stallSpeed01);
  state.stall = stall;
  if (stall > 0) state.pitch = Math.max(0, state.pitch - STALL.NOSE_DROP * stall * d);

  if (mode === 'v2') {
    state.gamma = gammaFollow(state.gamma, state.pitch, state.speed, d, FLIGHT.CRUISE_SPEED);
  } else {
    state.gamma = state.pitch;
  }

  // Energy: thrust, quadratic drag, the component of gravity along the flight path, and the
  // wing's own stall drag. This is what lets a zoom climb genuinely run out of
  // airspeed instead of easing toward a clamped floor.
  const v = Math.max(0, finite(state.speed, FLIGHT.CRUISE_SPEED));
  // P0-2 cushion note: -10% drag inside the cushion, so level flight at deck
  // height holds together instead of sagging back toward the water.
  const cushionDrag = state.pos.y < SKIM.SEA_CUSHION_Y ? 0.9 : 1;
  const accel =
    FLIGHT.THRUST -
    FLIGHT.DRAG_K * v * v * cushionDrag -
    STALL.G_SINK * Math.sin(mode === 'v2' ? state.gamma : state.pitch) -
    STALL.DRAG * stall;
  state.speed = clamp(v + accel * d, 0, FLIGHT.MAX_SPEED);

  // The apex: out of airspeed with the nose still up. Not tied to ALT_MAX — the energy
  // model now bleeds speed below the ceiling, so the top of a zoom climb can be anywhere.
  // Re-hover needs a witnessed loose stick (or no pushover yet); a pinned stick routes
  // straight into the pushover — never a chained hang, never a dead cruise (P0-1 R2).
  // A-1: 顶棚带内例外——那里进 fall（真下坠），见 `inCeilingBand` 的注释。
  if (state.speed < FLIGHT.STALL_SPEED && state.pitch > FLIGHT.HOVER_PITCH && state.apexCooldown <= 0) {
    if (mode === 'v2') {
      state.gamma = state.pitch;
      state.pitchVel = 0;
    }
    if (!state.hadPushover || state.stickLoose) enterHover(state, mode);
    else if (inCeilingBand(state)) enterFall(state);
    else enterPushover(state, mode);
    return state;
  }

  // P0-5 stall warning: the same attitude gate as the apex, with the speed line
  // drawn one STALL_WARN_MARGIN early. Level signal — true while approaching,
  // false the moment the speed recovers or the event fires (enter* clears it).
  state.stallWarn =
    state.phase === 'cruise' &&
    state.pitch > FLIGHT.HOVER_PITCH &&
    state.speed < FLIGHT.STALL_SPEED + FLIGHT.STALL_WARN_MARGIN;

  integrate(state, d, mode);
  return state;
}

/**
 * A-1: 顶棚带（`CEILING_CUSHION` 米以内）——这里的失速不再走 pushover。
 *
 * pushover 的目标姿态 `PUSHOVER_PITCH = +0.08` 是正的，整个改出弧都在产生爬升意图；
 * 而在 `ALT_MAX` 处这份意图被 `integrate` 的 y 钳制原样吃掉，每轮只留下 0.4 m 的
 * 净掉高，于是顶部变成"机头上下点、高度不动"的静滞（实测 30 s 内 y 恒为 240.0）。
 * 顶棚带内改走 `fall`（`FALL_HARD_CAP` 0.8 s 兜底后仍回 pushover），让它真的掉下来；
 * 低空失速的手感不变。
 */
function inCeilingBand(state: FlightState): boolean {
  return state.pos.y > FLIGHT.ALT_MAX - FLIGHT.CEILING_CUSHION;
}

function enterHover(state: FlightState, mode: FeelMode = 'v1'): void {
  state.phase = 'hover';
  if (mode === 'v1') state.speed = 0;
  state.vy = 0;
  state.hoverT = FLIGHT.HOVER_HOLD;
  state.freeze = FLIGHT.HOVER_FREEZE;
  state.apexCooldown = FLIGHT.APEX_COOLDOWN;
  state.stall = 1;
  state.stallWarn = false; // the event landed; the beat is over
}

/** Hang at the apex: attitude and position hold, the stick is dead, then the arc. */
function stepHover(state: FlightState, d: number, mode: FeelMode = 'v1'): FlightState {
  if (mode === 'v2') {
    state.speed = Math.max(0, finite(state.speed, 0) - (FLIGHT.STALL_SPEED / FLIGHT_V2.HOVER_BLEED_T) * d);
    if (state.speed > 0) integrate(state, d, mode);
  } else {
    state.speed = 0;
  }
  state.vy = 0;
  state.stall = 1;
  state.hoverT = Math.max(0, finite(state.hoverT, 0) - d);
  if (state.hoverT <= 0) {
    // A-1: 顶棚处的挂顶落地成真下坠（而不是温柔改出），见 `inCeilingBand`。
    if (inCeilingBand(state)) enterFall(state);
    else enterPushover(state, mode);
  }
  if (mode === 'v2') {
    state.gamma = state.pitch;
    state.pitchVel = 0;
  }
  return state;
}

/**
 * Pushover recovery (P0-1): arc to near-level over PUSHOVER_T with airspeed
 * snapped in at entry. Push-down is honoured as it ramps in, pull-up is not —
 * a pinned back-stick spends extensions instead of falling out of the sky.
 */
function enterPushover(state: FlightState, mode: FeelMode = 'v1'): void {
  state.phase = 'pushover';
  if (mode === 'v2') {
    state.recoverRamp = FLIGHT_V2.RECOVER_RAMP_T;
  } else {
    state.speed = FLIGHT.RECOVERY_SPEED;
  }
  state.vy = -5;
  state.pushoverT = FLIGHT.PUSHOVER_T;
  state.pushoverExt = FLIGHT.PUSHOVER_EXTENSIONS;
  state.fallT = 0;
  state.stall = 1;
  state.stallWarn = false; // the event landed; the beat is over
}

function stepPushover(state: FlightState, d: number, sx: number, sy: number, mode: FeelMode = 'v1'): FlightState {
  // Authority ramps 0 → 1 across the arc: early the arc owns the nose, late the
  // pilot does — but only push-down. Pull-up stays clamped out (R2).
  const authority = clamp(1 - state.pushoverT / FLIGHT.PUSHOVER_T, 0, 1);
  const pushDown = Math.max(sy, 0);
  let pitchTarget = FLIGHT.PUSHOVER_PITCH + (-FLIGHT.MAX_PITCH * pushDown - FLIGHT.PUSHOVER_PITCH) * authority;
  // Extension laps fly slightly nose-down so a pinned stick holds level, not climbs.
  if (state.pushoverExt < FLIGHT.PUSHOVER_EXTENSIONS) pitchTarget = Math.min(pitchTarget, -0.05);
  state.pitch += (pitchTarget - state.pitch) * attack(d, 3.6);
  state.pitch = clamp(state.pitch, -FLIGHT.MAX_PITCH, FLIGHT.MAX_PITCH);
  state.bank += (0 - state.bank) * attack(d, FLIGHT.BANK_ATTACK);
  state.yaw = wrapAngle(state.yaw - FLIGHT.TURN_RATE * Math.sin(state.bank) * d);

  // The entry sink washes out across the arc; the wing carries the rest.
  state.vy += (0 - state.vy) * attack(d, 2.0);

  if (mode === 'v2' && state.recoverRamp > 0) {
    state.recoverRamp = Math.max(0, state.recoverRamp - d);
    if (state.speed < FLIGHT.RECOVERY_SPEED) {
      state.speed = Math.min(
        FLIGHT.RECOVERY_SPEED,
        state.speed + (FLIGHT.RECOVERY_SPEED / FLIGHT_V2.RECOVER_RAMP_T) * d,
      );
    }
  }

  // Same energy balance as cruise: thrust, quadratic drag, gravity along the
  // nose. The snap put 18 m/s in; level flight keeps building from there.
  const v = Math.max(0, finite(state.speed, FLIGHT.RECOVERY_SPEED));
  const accel = FLIGHT.THRUST - FLIGHT.DRAG_K * v * v - STALL.G_SINK * Math.sin(state.pitch);
  state.speed = clamp(v + accel * d, 0, FLIGHT.MAX_SPEED);

  const stallSpeed01 = clamp((state.speed - FLIGHT.MIN_SPEED) / (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED), 0, 1);
  state.stall = stall01(state.pitch, stallSpeed01);

  state.pushoverT = finite(state.pushoverT, 0) - d;
  if (state.pushoverT > 0) {
    integrate(state, d, mode);
    if (mode === 'v2') {
      state.gamma = state.pitch;
      state.pitchVel = 0;
    }
    return state;
  }

  // Arc spent. Pinned back-stick with extensions left buys one more lap;
  // otherwise the arc ends: healthy energy cruises, a broken model falls.
  if (sy < -0.5 && state.pushoverExt > 0) {
    state.pushoverExt -= 1;
    state.pushoverT = FLIGHT.PUSHOVER_EXTEND;
    integrate(state, d, mode);
    if (mode === 'v2') {
      state.gamma = state.pitch;
      state.pitchVel = 0;
    }
    return state;
  }
  if (state.speed < FLIGHT.STALL_SPEED * 0.6) {
    enterFall(state);
  } else {
    state.phase = 'cruise';
    state.vy = 0;
    state.apexCooldown = FLIGHT.APEX_COOLDOWN;
    state.hadPushover = true;
    state.stickLoose = false;
  }
  integrate(state, d, mode);
  if (mode === 'v2') {
    state.gamma = state.pitch;
    state.pitchVel = 0;
  }
  return state;
}

/** Legacy free fall: kept as the mechanism-failure fuse, capped by FALL_HARD_CAP. */
function enterFall(state: FlightState): void {
  state.phase = 'fall';
  state.fallT = 0;
  state.stallWarn = false; // the event landed; the beat is over
}

/** Free fall: the nose drops on its own, the sink accelerates, the dive rebuilds speed. */
function stepFall(state: FlightState, d: number, sy: number, mode: FeelMode = 'v1'): FlightState {
  state.fallT = finite(state.fallT, 0) + d;
  // The fuse (P0-1): no single fall segment outlives FALL_HARD_CAP — the
  // pushover interrupts and arcs out, the ground never gets a vote.
  if (state.fallT > FLIGHT.FALL_HARD_CAP) {
    enterPushover(state, mode);
    integrate(state, d, mode);
    if (mode === 'v2') {
      state.gamma = state.pitch;
      state.pitchVel = 0;
    }
    return state;
  }

  state.vy = Math.max(finite(state.vy, 0) - STALL.G_SINK * d, -FLIGHT.FALL_MAX_SINK);

  // Control authority is gated on airspeed, not blended in from zero: while the wing
  // is dead the player's back-stick must not be able to hold the nose up.
  // A loose stick seen here counts too — the witness covers cruise and fall.
  if (Math.abs(sy) < 0.3) state.stickLoose = true;
  const authority = smoothstep01(
    (state.speed - FLIGHT.STALL_SPEED * 0.6) / (FLIGHT.STALL_SPEED * 0.4),
  );
  const playerPitch = -FLIGHT.MAX_PITCH * sy;
  const pitchTarget = FLIGHT.FALL_PITCH + (playerPitch - FLIGHT.FALL_PITCH) * authority;
  state.pitch += clamp((pitchTarget - state.pitch) * attack(d, FLIGHT.PITCH_ATTACK * 0.6), -1.9*d, 1.9*d);
  state.pitch = clamp(state.pitch, -FLIGHT.MAX_PITCH, FLIGHT.MAX_PITCH);
  state.bank += (0 - state.bank) * attack(d, FLIGHT.BANK_ATTACK * 0.5);
  state.yaw = wrapAngle(state.yaw - FLIGHT.TURN_RATE * Math.sin(state.bank) * d);

  // The developing dive is what rebuilds airspeed — you have to fall to fly again.
  const dive = -state.vy * Math.max(0, -Math.sin(state.pitch));
  const speedTarget = Math.min(FLIGHT.MAX_SPEED, dive + FLIGHT.FALL_MIN_AIRSPEED);
  state.speed += (speedTarget - state.speed) * attack(d, FLIGHT.FALL_SPEED_ATTACK);
  state.speed = clamp(finite(state.speed, 0), 0, FLIGHT.MAX_SPEED);

  const stallSpeed01 = clamp((state.speed - FLIGHT.MIN_SPEED) / (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED), 0, 1);
  state.stall = stall01(state.pitch, stallSpeed01);

  if (state.speed >= FLIGHT.STALL_SPEED) {
    state.phase = 'cruise';
    state.vy = 0;
    // Real flight before the next apex, or a pinned back-stick would chain hangs.
    state.apexCooldown = FLIGHT.APEX_COOLDOWN;
  }

  integrate(state, d, mode);
  if (mode === 'v2') {
    state.gamma = state.pitch;
    state.pitchVel = 0;
  }
  return state;
}

/**
 * Move the aircraft, then resolve the two altitude boundaries.
 *
 * Ceiling: soft. The plane slides along ALT_MAX and its climb is simply spent — the
 * attitude is left alone so the stick is never fought. Deck: the skim floor rises as
 * the plane settles onto the water; a steep or fast contact is a hit, and even a hit
 * only pulls the nose up gently (no penalty, no respawn).
 */
function integrate(state: FlightState, d: number, mode: FeelMode = 'v1'): void {
  flightForward(state.yaw, mode === 'v2' ? state.gamma : state.pitch, _fwd);
  const adv = state.speed * d;
  const sink = -(_fwd.y * state.speed + state.vy);
  state.pos.x = finite(state.pos.x, 0) + _fwd.x * adv;
  state.pos.z = finite(state.pos.z, 0) + _fwd.z * adv;
  state.pos.y = finite(state.pos.y, FLIGHT.START_Y) + _fwd.y * adv + state.vy * d;

  if (state.pos.y > FLIGHT.ALT_MAX) {
    state.pos.y = FLIGHT.ALT_MAX;
    if (state.vy > 0) state.vy = 0;
  }

  const floorY = FLIGHT.ALT_MIN + state.skim;
  if (state.pos.y <= floorY) {
    state.pos.y = floorY;
    state.vy = 0;
    const impact = waterHit01(state.pos.y, state.pitch, sink);
    if (impact > 0) {
      state.waterHit = impact;
      state.pitch = Math.max(state.pitch, FLIGHT.WATER_PULLUP_PITCH);
      if (mode === 'v2') {
        state.gamma = Math.max(state.gamma, FLIGHT.WATER_PULLUP_PITCH);
        state.pitchVel = Math.max(0, state.pitchVel);
      }
      state.speed = Math.max(state.speed, FLIGHT.STALL_SPEED);
      state.phase = 'cruise';
      state.apexCooldown = FLIGHT.APEX_COOLDOWN;
    } else if (state.phase === 'fall') {
      state.phase = 'cruise';
      state.speed = Math.max(state.speed, FLIGHT.STALL_SPEED);
      state.apexCooldown = FLIGHT.APEX_COOLDOWN;
    }
  }
}

function noopHandles(): GameHandles {
  return {
    pose(): { x: number; y: number; z: number; speed01?: number; skim?: number; dive?: number; yaw?: number; bank?: number; floats?: FloatPair } {
      return { x: 0, y: FLIGHT.START_Y, z: 0 };
    },
    dive01(): number {
      return 0;
    },
    update(): void {},
    setClouds(): void {},
    setPose(): void {},
    setQuality(): void {},
    setHudVisible(): void {},
    setTimeControlVisible(): void {},
    addTrauma(): void {},
    applySlowdown(): void {},
    dispose(): void {},
  };
}

export async function initGame(opts: {
  groundHeight?: (x:number,z:number)=>number;
  mistSeed?: number;
  motionRefined?: boolean;
  timeOfDay?: import('./hud').TimeOfDayControl;
  headlight?: import('./hud').HeadlightControl;
  onTap?: (clientX: number, clientY: number) => void;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  canvas: HTMLCanvasElement;
  /** Spawn altitude in metres (QA aid, see `createFlightState`). */
  startY?: number;
  /** Free-play chase framing (`?cam=` — distance/height only; fovKick/bankFollow stay director-driven). */
  camTuning?: Partial<CameraTuning>;
  /** 活太阳方向（单位向量即可，内部归一化）：白纱兜底色随视线-太阳夹角着色。 */
  sunDir?: { x: number; y: number; z: number };
  /**
   * P1-3 comfort (`comfortFromQuery` 的输出，原样透传)：shakeScale 缩抖动，
   * whiteoutMax 压白纱。缺席 = 基线（全抖 + 全纱）。
   */
  comfort?: Comfort;
  /** Density clouds integrate their own fog; avoid adding the legacy full-screen veil. */
  volumeClouds?: boolean;
  /** 每帧上报进云度与相机位：main 用它驱动兜底瓣（world.setInterior）。 */
  onInCloud?: (inCloud01: number, cam: { x: number; y: number; z: number }) => void;
  /** Flight & camera feel version (`'v2'` default, `'v1'` legacy). */
  feelMode?: FeelMode;
}): Promise<GameHandles> {
  const { scene, camera, canvas } = opts;
  const feelMode: FeelMode = opts.feelMode ?? 'v2';
  // 活太阳归一化一次；白纱着色只需要方向。
  let sunDirUnit: { x: number; y: number; z: number } | null = null;
  if (opts.sunDir) {
    const len = Math.hypot(opts.sunDir.x, opts.sunDir.y, opts.sunDir.z);
    if (len > 1e-9) {
      sunDirUnit = { x: opts.sunDir.x / len, y: opts.sunDir.y / len, z: opts.sunDir.z / len };
    }
  }
  let plane: Awaited<ReturnType<typeof initPlane>> | null = null;
  let input: ReturnType<typeof initInput> | null = null;
  let rig: ReturnType<typeof initCameraRig> | null = null;
  let feel: ReturnType<typeof initFeel> | null = null;
  let streaks: ReturnType<typeof initStreaks> | null = null;
  let mistDrops: ReturnType<typeof import('./sea/mist-drops').initMistDrops> | undefined;
  let hud: HudHandle | null = null;
  let audio: AudioHandle | null = null;
  let disposed = false;

  // P1-3 comfort, resolved once: shake feeds feel at boot, whiteout caps
  // every whiteout call below. Absent opts = baseline (spec §3.3 两档全关).
  const comfortShake = opts.comfort?.shakeScale ?? 1;
  const comfortWhite = opts.comfort?.whiteoutMax ?? WHITEOUT_MAX;

  try {
    plane = await initPlane(scene);
    input = initInput(
      canvas,
      feelMode === 'v2' ? STEER_RADIUS_V2_PX : STEER_RADIUS_PX,
      feelMode === 'v2'
        ? {
            onTap: opts.onTap,
            expo: INPUT_EXPO,
            radiusYPx: STEER_RADIUS_V2_PX,
            deadzonePx: DEADZONE_V2_PX,
            followAnchor: true,
          }
        : { onTap: opts.onTap, expo: 0 },
    );
    rig =
      feelMode === 'v2'
        ? initCameraRigV2(camera, opts.camTuning, opts.groundHeight)
        : initCameraRig(camera, opts.camTuning, opts.groundHeight);
    feel = initFeel(scene, opts.motionRefined, feelMode);
    feel.setShakeScale(comfortShake);
    streaks = initStreaks(scene,opts.motionRefined);
    if (opts.mistSeed !== undefined) {
      try {
        const {initMistDrops} = await import('./sea/mist-drops');
        mistDrops = initMistDrops(scene, opts.mistSeed, opts.groundHeight);
      } catch (error) {
        console.warn('[porco] coastal mist unavailable', error);
      }
    }
    try {
      audio = initAudio();
      for (const bus of ['master', 'music', 'sfx', 'ambience', 'ui'] as const) {
        audio.setBus(bus, HUD_BUS_DEFAULTS[bus]);
      }
    } catch (err) {
      console.warn('[porco] audio unavailable, running silent');
      void err;
      audio = null;
    }
    try {
      hud = initHud({
        timeOfDay: opts.timeOfDay,
        headlight: opts.headlight,
        onBusChange: (bus, v) => {
          audio?.setBus(bus, v);
        },
      });
    } catch (err) {
      console.warn('[porco] HUD unavailable');
      void err;
      hud = null;
    }
  } catch (err) {
    console.error('[porco] initGame failed to mount', err);
    return noopHandles();
  }

  const state = createFlightState(opts.startY);
  const director = createDirector();
  const pose: FlightPose = { pos: state.pos, forward: { x: 0, y: 0, z: -1 }, bank: 0, speed01: 0 };
  const readout: HudReadout = defaultHudReadout();
  const floats: FloatPair = [new FloatContact(), new FloatContact()];
  // The model points +Z before its half turn, so model +X is aircraft left.
  const floatNodes = ['float_r', 'float_l'].map(name => plane!.group.getObjectByName(name));
  const useFloats = opts.motionRefined && surfaceEffect('water') && floatNodes.every(Boolean);
  const leftTip = { x: 0, y: 0, z: 0 };
  const rightTip = { x: 0, y: 0, z: 0 };

  let fps = 60;
  let lastIntensity = -1;
  let lastSeaRumble = -1;
  let lastWater = -1;
  let lastPropHum = -1;
  let lastCloudLevel = -1;
  let wasWaterHit = false;
  let contrailActive = false;
  const streakForward=new THREE.Vector3(),streakRight=new THREE.Vector3(),streakUp=new THREE.Vector3();
  let clock = 0;
  let lastStall01 = 0;
  let lastStallWarn = false;
  let lastDive01 = 0;
  let motionDrive = 0;
  let lastCloud01 = 0;
  // P2-2 G 黑边：当前暗角值 + 上帧已推送值（0.01 门 + hud 内部 1/200 防抖双保险）。
  let gFlash = 0;
  let lastG = -1;
  let lastPhase: FlightPhase = 'cruise';
  let slowdownRemaining = 0;
  let cloudBlobs: readonly CloudBlob[] = [];
  let whiteoutHold = false;
  const spiral = createSpiralState();

  // ---- aspect: mirror the drawing buffer, never the CSS box -------------------
  // The buffer is what the renderer actually rasterises, so deriving the aspect from
  // it can never stretch the image, whatever the CSS does. NaN/0 sizes are ignored,
  // and an extreme (landscape) window is clamped so the portrait framing survives a
  // rotation instead of producing a degenerate projection.
  const syncAspect = (): void => {
    const bw = canvas.width;
    const bh = canvas.height;
    let w = Number.isFinite(bw) && bw > 0 ? bw : canvas.clientWidth;
    let h = Number.isFinite(bh) && bh > 0 ? bh : canvas.clientHeight;
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
      w = 9;
      h = 16;
    }
    // The #frame box in index.html keeps the buffer at (or narrower than) 9:16, so
    // portraitAspect only fires as a degenerate-frustum safety net: a hostile buffer
    // wider than the story frame clamps instead of stretching the image. NaN/0 sizes
    // fall back to 9:16.
    const aspect = portraitAspect(w, h);
    if (Math.abs(aspect - camera.aspect) > 1e-4) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
  };
  syncAspect();
  window.addEventListener('resize', syncAspect);
  window.addEventListener('orientationchange', syncAspect);

  const unlisten = (): void => {
    window.removeEventListener('resize', syncAspect);
    window.removeEventListener('orientationchange', syncAspect);
  };

  return {
    pose(): { x: number; y: number; z: number; speed01?: number; skim?: number; dive?: number; yaw?: number; bank?: number; floats?: FloatPair } {
      // P2-3: speed01 透给 main → world → sea（太阳 road 高光 +15%）。
      // pose.speed01 恒有值（pose 对象每帧重建，line 893 写入）。
      return { x: state.pos.x, y: state.pos.y, z: state.pos.z, speed01: pose.speed01, skim: state.skim, floats: useFloats ? floats : undefined, yaw: state.yaw, bank: state.bank, dive: motionDrive };
    },
    dive01(): number {
      return lastDive01;
    },
    setClouds(blobs: readonly CloudBlob[]): void {
      cloudBlobs = Array.isArray(blobs) ? blobs : [];
    },
    setPose(x: number, y: number, z: number): void {
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      state.pos.x = x;
      const ground=opts.groundHeight?.(x,z) ?? 0;
      state.pos.y = clamp(y, ground>0 ? ground+8 : FLIGHT.ALT_MIN, FLIGHT.ALT_MAX);
      state.pos.z = z;
    },
    setQuality(high: boolean): void {
      feel?.setQuality(high);
      // P2-4: streaks 是 feel 之外第二路画质扇出（low 只画 100/200）。
      streaks?.setQuality(high);
      mistDrops?.setQuality(high);
    },
    setHudVisible(visible: boolean): void {
      hud?.setVisible(visible);
    },
    setTimeControlVisible(visible: boolean): void {
      hud?.setTimeControlVisible(visible);
    },
    addTrauma(amount: number): void {
      feel?.addTrauma(amount);
    },
    applySlowdown(durationS: number): void {
      if (!Number.isFinite(durationS) || durationS <= 0) return;
      slowdownRemaining = Math.max(slowdownRemaining, durationS);
      state.speed = Math.min(state.speed, FLIGHT.MIN_SPEED);
    },
    update(t: number, dt: number): void {
      if (disposed || !plane || !input || !rig || !feel) return;
      syncAspect(); // cheap guard against a renderer resize landing mid-frame
      const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, FLIGHT.DT_CLAMP) : 0;
      if (d === 0) {
        void t;
        // still refresh the readouts once so a paused frame shows real numbers
        fps = 0;
      } else {
        clock += d;
        fps += (1 / d - fps) * 0.08;
      }

      // 1. flight model
      stepFlight(state, d, input.steer, opts.groundHeight, feelMode);
      if (slowdownRemaining > 0) {
        slowdownRemaining = Math.max(0, slowdownRemaining - d);
        state.speed = Math.min(state.speed, FLIGHT.MIN_SPEED);
      }

      // 2. visual attitude
      plane.group.position.set(state.pos.x, state.pos.y, state.pos.z);
      plane.setCloudLight?.(airframeLight(state.pos.x,state.pos.z,clock,daylightWeight(opts.sunDir?.y??1,DAYLIGHT.water)));
      plane.setYaw(state.yaw);
      plane.setPitch(state.pitch);
      // P0-3: the cloud sway is last frame's (feel.update runs later this frame);
      // a 0.7 Hz sway lags one frame invisibly, and the sim state stays clean.
      plane.setBank(state.bank + feel.bankSway);

      // 3. wingtips for the contrails (analytic: no matrix update, no allocation)
      const speed01 = clamp((state.speed - FLIGHT.MIN_SPEED) / (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED), 0, 1);
      const cy = Math.cos(state.yaw);
      const sy = Math.sin(state.yaw);
      const fx = -sy;
      const fz = -cy;
      const rx = cy;
      const rz = -sy;
      const spanHalf = 4.9;
      leftTip.x = state.pos.x - rx * spanHalf + fx * -0.1;
      leftTip.y = state.pos.y - 0.25;
      leftTip.z = state.pos.z - rz * spanHalf + fz * -0.1;
      rightTip.x = state.pos.x + rx * spanHalf + fx * -0.1;
      rightTip.y = state.pos.y - 0.25;
      rightTip.z = state.pos.z + rz * spanHalf + fz * -0.1;

      // P1-2: throttle IS speed01 (arcade sim — readout.throttle pins the
      // identity). d is DT_CLAMP-clamped above; setProp no-ops on a GLB swap.
      plane.setProp(speed01, d);

      // 3.5 director: camera tuning deltas + edge-triggered trauma, ahead of
      // feel.update so a hit lands on this frame's shake instead of the next one.
      const dive01 = clamp(-_fwd.y * 2, 0, 1);
      const descent = Math.max(0, -Math.sin(state.gamma) * state.speed - state.vy);
      const drive = speed01 * smoothstep01(descent / 45) * smoothstep01((state.pos.y - 10) / 24);
      motionDrive += (drive - motionDrive) * attack(d, drive > motionDrive ? 4 : 9);
      plane.setBank(state.bank + feel.bankSway + comfortShake * motionDrive * 0.009 * Math.sin(clock * 31));
      // 白雾的滞回：进用 ENTER、出用 EXIT，贴着云边飞才不会一闪一闪。
      const prox = cloudProximity01(camera.position, cloudBlobs);
      whiteoutHold = prox > IN_CLOUD.ENTER ? true : prox < IN_CLOUD.EXIT ? false : whiteoutHold;
      const cloudProx = whiteoutHold ? Math.max(prox, IN_CLOUD.EXIT) : prox;
      const directed = director.update(d, {
        speed01,
        bank: state.bank,
        stall01: state.stall,
        // last frame's rig output (the rig runs later in the update) — one frame
        // of lag is invisible on an edge detector
        inCloud01: cloudProx,
        dive01,
        pullingUp: opts.motionRefined && input.steer.y < -.25,
      });
      rig.setTuning({
        fovKick: Math.min(CAM_FOV_KICK, DIRECTOR.FOV_BASE + directed.fovExtra),
        bankFollow: directed.bankFollow,
      });
      feel.addTrauma(directed.traumaHit);
      // Batch A beats. The apex is a *beat*, not a crash, so it gets the medium tier;
      // a water contact scales with how hard it actually was. Both ride the camera
      // offset, never the simulated transform.
      if (state.phase === 'hover' && lastPhase !== 'hover') feel.addTrauma(FLIGHT.APEX_TRAUMA);
      if (state.waterHit > 0) feel.addTrauma(state.waterHit * FLIGHT.WATER_TRAUMA);
      lastPhase = state.phase;

      // 4. feel (contrails + skim wake + shake) with the plane already moved.
      // cloudProx is the whiteout-hysteresis output, never the raw prox — the
      // rumble must not strobe on the cloud edge (spec Q5 防闪).
      // P0-5: the warn edge lands here, ahead of feel.update, so the 0.2
      // pre-shake rides this frame instead of arriving a frame late.
      const warnEdge = state.stallWarn && !lastStallWarn;
      if (warnEdge) feel.addTrauma(0.2);
      if (useFloats) {
        for (let i = 0; i < 2; i++) {
          floatNodes[i]!.getWorldPosition(floats[i]);
          floats[i].sampleWater(clock, state.skim, opts.groundHeight);
        }
      }
      feel.update(d, {
        floats: useFloats ? floats : undefined,
        daylight01:daylightWeight(opts.sunDir?.y??1,DAYLIGHT.water),
        speed01,
        bank: state.bank,
        stall01: state.stall,
        skim01: state.skim,
        cloud01: cloudProx,
        leftTip,
        rightTip,
        // P1-1 Q4: the slipstream pushes the spray backward behind the plane
        // (fx/fz are -sy/-cy, the nose-frame x/z of the forward axis).
        backwash: sprayBackwash(fx, fz),
      });

      // 5. camera last: it must follow the finished pose, not a stale one
      pose.pos = state.pos;
      flightForward(state.yaw, feelMode === 'v2' ? state.gamma : state.pitch, pose.forward);
      pose.bank = state.bank;
      pose.speed01 = speed01;
      pose.hover = feelMode === 'v2' ? state.phase === 'hover' : undefined;
      rig.update(d, pose, feel.shake);

      // 5.1 wind streaks (P0-4): camera-locked, so they read the camera AFTER
      // the rig has moved it — never the pre-shake pose. pose.forward is the
      // nose direction, which is what the streaks stream past.
      camera.getWorldDirection(streakForward);
      streakRight.setFromMatrixColumn(camera.matrixWorld,0);streakUp.setFromMatrixColumn(camera.matrixWorld,1);
      streaks?.update(d, {
        origin: camera.position, dive:motionDrive,
        forward: opts.motionRefined?streakForward:pose.forward,
        right:streakRight,up:streakUp,
        halfHeight:Math.tan(camera.fov*Math.PI/360),aspect:camera.aspect,
        daylight01:daylightWeight(opts.sunDir?.y??1,DAYLIGHT.water),cloud01:cloudProx,
        speed: state.speed,
        speed01,
      });

      if (opts.sunDir) mistDrops?.update(t, camera, state.pos.y, opts.sunDir, cloudProx);

      // 5.5 whiteout: the camera's own altitude, read after the rig has moved it.
      // Lives here rather than main.ts because the HUD handle is game-internal and
      // the camera is what the rig actually placed this frame.
      const camCloud01 = cloudProx;
      // 白纱兜底色：视线（机头方向）与太阳的夹角决定逆光金 / 背光灰紫。
      let fwdDotSun = 0;
      if (sunDirUnit) {
        fwdDotSun =
          pose.forward.x * sunDirUnit.x + pose.forward.y * sunDirUnit.y + pose.forward.z * sunDirUnit.z;
      }
      hud?.setWhiteout(opts.volumeClouds ? 0 : whiteout01(camCloud01, comfortWhite), veilTintCss(fwdDotSun));
      opts.onInCloud?.(cloudProx, { x: camera.position.x, y: camera.position.y, z: camera.position.z });
      // Instantaneous sink, positive downward — the same expression integrate() uses, but read
      // from the state after the move so the spiral gate sees the dive the camera is showing.
      const sinkNow = -(Math.sin(state.gamma) * state.speed + state.vy);
      stepSpiral(spiral, state.bank, sinkNow, d);

      // 6. audio + HUD readouts
      if (audio) {
        const intensity = clamp(
          0.2 + speed01 * 0.62 + (Math.abs(state.bank) / FLIGHT.MAX_BANK) * 0.18 + state.skim * 0.12,
          0,
          1,
        );
        if (audioLevelChanged(intensity, lastIntensity)) {
          lastIntensity = intensity;
          audio.setIntensity(intensity);
        }
        // P0-2: the deck chop rides the wind hiss. Same 0.01 gate style as
        // intensity — setTargetAtTime every frame would spam the audio thread.
        const rumble = seaRumble01(state.skim, clock);
        if (audioLevelChanged(rumble, lastSeaRumble)) {
          lastSeaRumble = rumble;
          audio.setSeaRumble(rumble);
        }
        // P1-1 Q4: the looped water voice follows skim x speed past the 0.5
        // gate. Set inside the same 0.01 gate; the 0.2 s audio-side fades
        // absorb the edge either way.
        const water = waterLevel01(state.skim, speed01);
        if (audioLevelChanged(water, lastWater)) {
          lastWater = water;
          audio.setWaterLevel(water);
        }
        // P1-2: the blade-tip whine tracks the throttle (== speed01, same
        // value the prop disc breathes with two sections up).
        if (audioLevelChanged(speed01, lastPropHum)) {
          lastPropHum = speed01;
          audio.setPropHum(speed01);
        }
        if (audioLevelChanged(camCloud01, lastCloudLevel)) {
          lastCloudLevel = camCloud01;
          audio.setCloudLevel(camCloud01);
        }
        // P0-4: same trigger the ribbons use — the literal 0.72 died with the
        // CONTRAIL_SPEED 0.55 retune; a second copy here would drift again.
        const nowActive = Math.abs(state.bank) > CONTRAIL_BANK || speed01 > CONTRAIL_SPEED;
        if (nowActive && !contrailActive) audio.playSfx('whoosh');
        contrailActive = nowActive;
        // gameplay pulses: one shot per threshold crossing, only while live
        if (audio.state() === 'live') {
          if (state.stall > 0.5 && lastStall01 <= 0.5) {
            audio.pulse('stall');
          } else if (warnEdge) audio.pulse('stallWarn');
          if (dive01 > 0.6 && lastDive01 <= 0.6) audio.pulse('dive');
          if (camCloud01 > 0.5 && lastCloud01 <= 0.5) audio.pulse('cloud');
          if (state.waterHit > 0 && !wasWaterHit) audio.pulse('water', state.waterHit);
        }
        wasWaterHit = state.waterHit > 0;
        // P2-2 G 黑边：改出边沿开火 0.25，之后每帧线性走 0.25s 回零。
        // FOV 回弹不另写：rig 的 fovKick 跟 speed01，改出掉速它自己 eases back（Q2-4 冻结令）。
        if (gFlashTrigger(lastDive01, dive01)) gFlash = G_FLASH_PEAK;
        gFlash = gFlashDecay(gFlash, d);
        if (hud && Math.abs(gFlash - lastG) > 0.01) {
          lastG = gFlash;
          hud.setG(gFlash);
        }
        lastStall01 = state.stall;
        lastStallWarn = state.stallWarn;
        lastDive01 = dive01;
        lastCloud01 = camCloud01;
      }

      if (hud) {
        const climb = Math.sin(state.pitch) * state.speed;
        readout.speed = state.speed;
        readout.speed01 = speed01;
        readout.throttle = speed01;
        readout.bank = state.bank;
        readout.climb = climb;
        readout.stall01 = state.stall;
        readout.stallWarn = state.stallWarn;
        readout.mode =
          state.phase === 'hover'
            ? 'HOVER'
            : state.phase === 'fall'
              ? 'FALL'
              : state.skim > 0.5
                ? 'SKIM'
                : state.pitch > 0.28
                  ? 'CLIMB'
                  : state.pitch < -0.28
                    ? 'DIVE'
                    : state.bank > 0.4
                      ? 'TURN R'
                      : state.bank < -0.4
                        ? 'TURN L'
                        : 'CRUISE';
        readout.fps = fps;
        const st = audio ? audio.state() : 'off';
        readout.audioState = st === 'live' ? 'AUDIO : LIVE' : st === 'blocked' ? 'AUDIO : TAP TO ENABLE' : 'AUDIO : UNAVAILABLE';
        hud.update(readout);
      }
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unlisten();
      input?.dispose();
      rig?.dispose();
      feel?.dispose();
      streaks?.dispose();
      mistDrops?.dispose();
      hud?.dispose();
      audio?.dispose();
      plane?.dispose();
      input = null;
      rig = null;
      feel = null;
      streaks = null;
      hud = null;
      audio = null;
      plane = null;
    },
  };
}
