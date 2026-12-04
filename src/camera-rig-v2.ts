/**
 * src/camera-rig-v2.ts — portrait chase camera v2:
 * spring-tracked focus (zero steady-state lag at cruise, no world-axis dead zone),
 * trajectory look-ahead, speed-scheduled boom preserving ~40 m cruise framing,
 * apex hover push-in, turn-inside look-ahead, and camera-local shake.
 */
import * as THREE from 'three';
import {
  CAM_AIM_HEIGHT,
  CAM_AIM_LAMBDA,
  CAM_DISTANCE,
  CAM_FOV_LAMBDA,
  CAM_LOOKAHEAD,
  CAM_MIN_Y,
  CAM_PITCH_DOWN_MAX,
  CAM_PITCH_UP_MAX,
  MAX_DT,
  clampTuning,
  expAlpha,
  liftBoomForGround,
  smoothCamera,
  type CameraRigHandle,
  type CameraTuning,
  type FlightPose,
  type Vec3,
} from './camera-rig';

export const CAMERA_V2 = {
  /** Horizontal chase spring natural frequency (rad/s). */
  POS_OMEGA_H: 5,
  /** Vertical chase spring natural frequency (rad/s, softer so climbs/dives frame aircraft first). */
  POS_OMEGA_V: 3.2,
  /** Minimum boom distance at low speed (m). */
  DIST_MIN: 38,
  /** Maximum boom distance at top speed (m). */
  DIST_MAX: 44,
  /** Critically damped 2nd-order natural frequency for path pitch follow (rad/s). */
  PITCH_LAMBDA: 3.0,
  /** Vertical lookahead distance during climbs (m), keeping sky open above the plane. */
  CLIMB_LOOKAHEAD: 10.9,
  /** Hover push-in distance toward the aircraft (m). */
  HOVER_PUSH: 3,
  /** Seconds to ramp hover push-in to full. */
  HOVER_PUSH_IN: 0.12,
  /** Seconds to ease hover push-in back to 0 after exit. */
  HOVER_PUSH_OUT: 0.6,
  /** Turn look-ahead gain (m per rad/s of yaw rate). */
  TURN_LOOK_K: 4.5,
  /** Maximum lateral turn look-ahead offset (m). */
  TURN_LOOK_MAX: 5,
  /** Exponential smoothing rate for yaw-rate estimation (1/s). */
  TURN_LOOK_LAMBDA: 3,
} as const;

const TRACK_SUBSTEP = 1 / 120;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep01(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Critically damped second-order tracker with velocity feed-forward.
 * Mutates `s` in place: `a = omega^2 * (target - x) + 2 * omega * (targetVel - v)`.
 * Sub-stepped at `1/120 s` so steady-state lag at constant velocity is ~0 across 30/60/120 fps.
 */
export function springTrack(
  s: { x: number; v: number },
  target: number,
  targetVel: number,
  omega: number,
  dt: number,
): void {
  if (!Number.isFinite(s.x)) s.x = Number.isFinite(target) ? target : 0;
  if (!Number.isFinite(s.v)) s.v = 0;
  if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(omega) || omega <= 0) return;

  const d = dt > MAX_DT ? MAX_DT : dt;
  const tgt = Number.isFinite(target) ? target : s.x;
  const tv = Number.isFinite(targetVel) ? targetVel : 0;

  const steps = Math.max(1, Math.ceil(d / TRACK_SUBSTEP));
  const h = d / steps;

  for (let i = 0; i < steps; i += 1) {
    const subTarget = tgt - tv * (d - i * h);
    const a = omega * omega * (subTarget - s.x) + 2 * omega * (tv - s.v);
    s.v += a * h;
    s.x += s.v * h;
  }
}

export function initCameraRigV2(
  camera: THREE.PerspectiveCamera,
  tuning?: Partial<CameraTuning>,
  groundHeight?: (x: number, z: number) => number,
): CameraRigHandle {
  const baseFov = camera.fov;
  let tuningNow = clampTuning(tuning ?? {});

  // Scratch objects allocated once per rig (zero per-frame allocation).
  const trackX = { x: 0, v: 0 };
  const trackY = { x: 0, v: 0 };
  const trackZ = { x: 0, v: 0 };
  const pathPitchState = { x: 0, v: 0 };
  const camPos = new THREE.Vector3();
  const aim = new THREE.Vector3();
  const aimSmooth = new THREE.Vector3();
  const shakeVec = new THREE.Vector3();

  let primed = false;
  let prevPx = 0;
  let prevPy = 0;
  let prevPz = 0;
  let prevFx = 0;
  let prevFz = -1;
  let yawRateSmooth = 0;
  let pushT = 0;
  let fov = baseFov;
  let roll = 0;

  const applyPose = (pose: FlightPose, shake: Vec3, dt: number): void => {
    const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, MAX_DT) : 0;
    const speed01 = Number.isFinite(pose.speed01) ? clamp(pose.speed01, 0, 1) : 0;
    const px = Number.isFinite(pose.pos.x) ? pose.pos.x : prevPx;
    const py = Number.isFinite(pose.pos.y) ? pose.pos.y : prevPy;
    const pz = Number.isFinite(pose.pos.z) ? pose.pos.z : prevPz;
    const bank = Number.isFinite(pose.bank) ? pose.bank : 0;

    const rawFx = Number.isFinite(pose.forward.x) ? pose.forward.x : 0;
    const rawFy = Number.isFinite(pose.forward.y) ? pose.forward.y : 0;
    const rawFz = Number.isFinite(pose.forward.z) ? pose.forward.z : -1;
    const hLenRaw = Math.hypot(rawFx, rawFz);
    const hLen = hLenRaw > 1e-4 ? hLenRaw : 1;
    const fx = hLenRaw > 1e-4 ? rawFx / hLenRaw : 0;
    const fz = hLenRaw > 1e-4 ? rawFz / hLenRaw : -1;
    const targetPathPitch = Math.atan2(rawFy, hLen);

    if (!primed) {
      primed = true;
      trackX.x = px;
      trackX.v = 0;
      trackY.x = py;
      trackY.v = 0;
      trackZ.x = pz;
      trackZ.v = 0;
      prevPx = px;
      prevPy = py;
      prevPz = pz;
      prevFx = fx;
      prevFz = fz;
      yawRateSmooth = 0;
      pathPitchState.x = targetPathPitch;
      pathPitchState.v = 0;
      pushT = 0;
      roll = -bank * tuningNow.bankFollow;
      fov = baseFov + tuningNow.fovKick * speed01;
    } else {
      const vx = d > 1e-6 ? (px - prevPx) / d : 0;
      const vy = d > 1e-6 ? (py - prevPy) / d : 0;
      const vz = d > 1e-6 ? (pz - prevPz) / d : 0;
      prevPx = px;
      prevPy = py;
      prevPz = pz;

      springTrack(trackX, px, vx, CAMERA_V2.POS_OMEGA_H, d);
      springTrack(trackY, py, vy, CAMERA_V2.POS_OMEGA_V, d);
      springTrack(trackZ, pz, vz, CAMERA_V2.POS_OMEGA_H, d);

      // Right-turn signed horizontal angular rate (rad/s, + = turning right).
      let rawYawRate = 0;
      if (d > 1e-6) {
        const cross = prevFx * fz - prevFz * fx;
        const dot = prevFx * fx + prevFz * fz;
        const deltaRight = Math.atan2(cross, dot);
        if (Number.isFinite(deltaRight)) rawYawRate = deltaRight / d;
      }
      prevFx = fx;
      prevFz = fz;
      yawRateSmooth += (rawYawRate - yawRateSmooth) * expAlpha(d, CAMERA_V2.TURN_LOOK_LAMBDA);

      springTrack(pathPitchState, targetPathPitch, 0, CAMERA_V2.PITCH_LAMBDA, d);

      if (pose.hover) {
        pushT = clamp(pushT + d / CAMERA_V2.HOVER_PUSH_IN, 0, 1);
      } else {
        pushT = clamp(pushT - d / CAMERA_V2.HOVER_PUSH_OUT, 0, 1);
      }

      const aRoll = expAlpha(d, CAM_AIM_LAMBDA * 0.7);
      roll += (-bank * tuningNow.bankFollow - roll) * aRoll;
      const targetFov = baseFov + tuningNow.fovKick * speed01;
      fov += (targetFov - fov) * expAlpha(d, CAM_FOV_LAMBDA);
    }

    const push01 = smoothstep01(pushT);
    const distScale = tuningNow.distance / CAM_DISTANCE;
    const boomBase = CAMERA_V2.DIST_MIN + (CAMERA_V2.DIST_MAX - CAMERA_V2.DIST_MIN) * speed01;
    const boom = Math.max(4, boomBase * distScale - CAMERA_V2.HOVER_PUSH * push01);

    const pathPitch = pathPitchState.x;
    const orbitPitch = clamp(pathPitch * tuningNow.pitchFollow, -CAM_PITCH_DOWN_MAX, CAM_PITCH_UP_MAX);
    const cp = Math.cos(orbitPitch);
    const sp = Math.sin(orbitPitch);
    const height = tuningNow.height - CAM_AIM_HEIGHT;
    const back = boom * cp + height * sp;

    camPos.set(
      trackX.x - fx * back,
      trackY.x + CAM_AIM_HEIGHT + height * cp - boom * sp,
      trackZ.x - fz * back,
    );
    if (camPos.y < CAM_MIN_Y) camPos.y = CAM_MIN_Y;
    if (groundHeight) {
      liftBoomForGround(px, py, pz, camPos, groundHeight);
      const camFloor = groundHeight(camPos.x, camPos.z) + 2;
      if (camPos.y < camFloor) camPos.y = camFloor;
    }

    const lead = CAM_LOOKAHEAD * (0.35 + 0.65 * speed01);
    const leadY = pathPitch > 0 ? CAMERA_V2.CLIMB_LOOKAHEAD : lead;
    const cPath = Math.cos(pathPitch);
    const sPath = Math.sin(pathPitch);
    const turnOffset = clamp(
      yawRateSmooth * CAMERA_V2.TURN_LOOK_K,
      -CAMERA_V2.TURN_LOOK_MAX,
      CAMERA_V2.TURN_LOOK_MAX,
    );
    // Horizontal right vector for forward (fx, fz): (-fz, fx).
    const rightX = -fz;
    const rightZ = fx;
    aim.set(
      trackX.x + fx * cPath * lead + rightX * turnOffset,
      trackY.x + CAM_AIM_HEIGHT + sPath * leadY,
      trackZ.x + fz * cPath * lead + rightZ * turnOffset,
    );
    if (d === 0) {
      aimSmooth.copy(aim);
    } else {
      smoothCamera(aimSmooth, aim, d, CAM_AIM_LAMBDA);
    }

    shakeVec.set(
      Number.isFinite(shake.x) ? shake.x : 0,
      Number.isFinite(shake.y) ? shake.y : 0,
      Number.isFinite(shake.z) ? shake.z : 0,
    );

    camera.position.copy(camPos);
    camera.up.set(0, 1, 0);
    camera.lookAt(aimSmooth);
    camera.rotateZ(-roll);

    // Camera-local shake (x = right, y = up, z = back) rotated into world space.
    shakeVec.applyQuaternion(camera.quaternion);
    camera.position.add(shakeVec);
    camera.position.y = Math.max(CAM_MIN_Y, camera.position.y);
    if (groundHeight) {
      const floor = groundHeight(camera.position.x, camera.position.z) + 2;
      camera.position.y = Math.max(camera.position.y, floor);
    }
    camera.updateMatrixWorld();

    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  };

  return {
    update(dt: number, pose: FlightPose, shake: Vec3): void {
      applyPose(pose, shake, dt);
    },
    reset(pose: FlightPose): void {
      primed = false;
      applyPose(pose, { x: 0, y: 0, z: 0 }, 0);
    },
    setTuning(t: Partial<CameraTuning>): void {
      tuningNow = clampTuning({ ...tuningNow, ...t });
    },
    dispose(): void {
      primed = false;
    },
  };
}
