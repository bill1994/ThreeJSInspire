import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { initCameraRigV2, springTrack } from './camera-rig-v2';
import type { FlightPose } from './camera-rig';
import { createFlightState, flightForward, stepFlight } from './game';

const makeCamera = () => new THREE.PerspectiveCamera(60, 9 / 16, 0.5, 5000);
const zeroShake = { x: 0, y: 0, z: 0 };

function projectPlane(camera: THREE.PerspectiveCamera, pos: { x: number; y: number; z: number }) {
  const v = new THREE.Vector3(pos.x, pos.y, pos.z).project(camera);
  return { x: v.x, y: v.y };
}

function flyStraight(yaw: number, secs: number) {
  const camera = makeCamera();
  const rig = initCameraRigV2(camera);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const speed = 46;
  const pose: FlightPose = {
    pos: { x: 0, y: 80, z: 0 },
    forward: { x: fx, y: 0, z: fz },
    bank: 0,
    speed01: (46 - 34) / (78 - 34),
  };
  rig.reset(pose);
  const dt = 1 / 60;
  const steps = Math.round(secs / dt);
  for (let i = 0; i < steps; i++) {
    pose.pos.x += fx * speed * dt;
    pose.pos.z += fz * speed * dt;
    rig.update(dt, pose, zeroShake);
  }
  return projectPlane(camera, pose.pos);
}

function cruiseDistance() {
  const camera = makeCamera();
  const rig = initCameraRigV2(camera);
  const pose: FlightPose = {
    pos: { x: 0, y: 80, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    bank: 0,
    speed01: (46 - 34) / (78 - 34),
  };
  rig.reset(pose);
  const dt = 1 / 60;
  for (let i = 0; i < 180; i++) {
    pose.pos.z -= 46 * dt;
    rig.update(dt, pose, zeroShake);
  }
  return camera.position.distanceTo(new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z));
}

function hoverPushProbe() {
  const camera = makeCamera();
  const rig = initCameraRigV2(camera);
  const pose: FlightPose = {
    pos: { x: 0, y: 120, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    bank: 0,
    speed01: 0.27,
    hover: false,
  };
  rig.reset(pose);
  const dt = 1 / 60;
  const dist = () => camera.position.distanceTo(new THREE.Vector3(pose.pos.x, pose.pos.y, pose.pos.z));

  for (let i = 0; i < 120; i++) {
    pose.pos.z -= 46 * dt;
    rig.update(dt, pose, zeroShake);
  }
  const before = dist();

  let minDuringHover = Infinity;
  pose.hover = true;
  for (let i = 0; i < 36; i++) {
    pose.pos.z -= 46 * dt;
    rig.update(dt, pose, zeroShake);
    minDuringHover = Math.min(minDuringHover, dist());
  }

  pose.hover = false;
  for (let i = 0; i < 60; i++) {
    pose.pos.z -= 46 * dt;
    rig.update(dt, pose, zeroShake);
  }
  const oneSecAfter = dist();
  return { before, minDuringHover, oneSecAfter };
}

function minCameraClearance() {
  const camera = makeCamera();
  const groundHeight = (_x: number, z: number) => (z >= 10 && z <= 45 ? 50 : 0);
  const rig = initCameraRigV2(camera, undefined, groundHeight);
  const pose: FlightPose = {
    pos: { x: 0, y: 40, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    bank: 0,
    speed01: 0.27,
  };
  rig.reset(pose);
  let minClear = Infinity;
  for (let i = 0; i < 30; i++) {
    rig.update(1 / 60, pose, zeroShake);
    minClear = Math.min(minClear, camera.position.y - groundHeight(camera.position.x, camera.position.z));
  }
  return minClear;
}

function hitchProbe() {
  const camera = makeCamera();
  const rig = initCameraRigV2(camera);
  const pose: FlightPose = {
    pos: { x: 0, y: 80, z: 0 },
    forward: { x: 0, y: 0, z: -1 },
    bank: 0,
    speed01: 0.27,
  };
  rig.reset(pose);
  rig.update(0.1, pose, zeroShake);
  rig.update(0.1, { pos: { x: NaN, y: NaN, z: NaN }, forward: { x: NaN, y: NaN, z: NaN }, bank: NaN, speed01: NaN }, { x: NaN, y: NaN, z: NaN });
  rig.update(0.1, pose, zeroShake);
  return [
    camera.position.x,
    camera.position.y,
    camera.position.z,
    camera.quaternion.x,
    camera.quaternion.y,
    camera.quaternion.z,
    camera.quaternion.w,
  ];
}

describe('camera-rig-v2', () => {
  it('springTrack has zero steady-state lag at constant velocity', () => {
    const s = { x: 0, v: 46 };
    let target = 0;
    for (let i = 0; i < 240; i++) {
      target += 46 / 60;
      springTrack(s, target, 46, 5, 1 / 60);
    }
    expect(Math.abs(s.x - target)).toBeLessThan(0.05);
  });

  it('frames the plane at the same place whatever the heading (no world-axis dead zone)', () => {
    for (const yaw of [0, Math.PI / 4, 2.0, -2.6]) {
      const scr = flyStraight(yaw, 3);
      expect(Math.abs(scr.x)).toBeLessThan(0.005);
    }
  });

  it('keeps v1 cruise framing: camera-to-plane ~40 m at cruise', () => {
    expect(cruiseDistance()).toBeGreaterThan(38.5);
    expect(cruiseDistance()).toBeLessThan(41.5);
  });

  it('pushes in on the apex hover and settles back', () => {
    const { minDuringHover, before, oneSecAfter } = hoverPushProbe();
    expect(before - minDuringHover).toBeGreaterThanOrEqual(2);
    expect(before - minDuringHover).toBeLessThanOrEqual(3.5);
    expect(Math.abs(oneSecAfter - before)).toBeLessThan(0.5);
  });

  it('keeps the camera above terrain', () => {
    expect(minCameraClearance()).toBeGreaterThanOrEqual(2);
  });

  it('survives NaN poses and 0.1 s hitches without NaN', () => {
    expect(hitchProbe().every(Number.isFinite)).toBe(true);
  });
});

function turnProbe() {
  const camera = makeCamera();
  const rig = initCameraRigV2(camera);
  const s = createFlightState(80);
  const pose: FlightPose = {
    pos: s.pos,
    forward: { x: 0, y: 0, z: -1 },
    bank: 0,
    speed01: (46 - 34) / (78 - 34),
  };
  flightForward(s.yaw, s.gamma, pose.forward);
  rig.reset(pose);

  const dt = 1 / 60;
  const xs: Array<{ t: number; x: number }> = [];
  for (let i = 0; i < 60 * 4; i++) {
    const t = (i + 1) * dt;
    stepFlight(s, dt, { x: t <= 2.0 ? 1 : 0, y: 0 }, undefined, 'v2');
    pose.pos = s.pos;
    flightForward(s.yaw, s.gamma, pose.forward);
    pose.bank = s.bank;
    pose.speed01 = Math.min(Math.max((s.speed - 34) / (78 - 34), 0), 1);
    rig.update(dt, pose, zeroShake);
    xs.push({ t, x: projectPlane(camera, s.pos).x });
  }
  return xs;
}

function wrapProbe() {
  const camera = makeCamera();
  const rig = initCameraRigV2(camera);
  const pose: FlightPose = {
    pos: { x: 0, y: 80, z: 0 },
    forward: { x: -Math.sin(Math.PI - 0.05), y: 0, z: -Math.cos(Math.PI - 0.05) },
    bank: 0,
    speed01: 0.27,
  };
  rig.reset(pose);
  rig.update(0, pose, zeroShake);
  pose.forward.x = -Math.sin(-Math.PI + 0.05);
  pose.forward.z = -Math.cos(-Math.PI + 0.05);
  rig.update(1 / 60, pose, zeroShake);
  return [
    camera.position.x,
    camera.position.y,
    camera.position.z,
    camera.quaternion.x,
    camera.quaternion.y,
    camera.quaternion.z,
    camera.quaternion.w,
  ];
}

describe('camera-rig-v2 turn look-ahead', () => {
  it('looks into a right turn consistently and recentres after it', () => {
    const xs = turnProbe();
    const onset = xs.filter((p) => p.t < 1.0);
    const held = xs.filter((p) => p.t >= 1.0 && p.t <= 2.0);
    const after = xs.filter((p) => p.t >= 3.5);
    expect(Math.max(...onset.map((p) => p.x))).toBeLessThanOrEqual(0.03);
    for (const p of held) {
      expect(p.x).toBeLessThanOrEqual(-0.08);
      expect(p.x).toBeGreaterThanOrEqual(-0.3);
    }
    for (const p of after) expect(Math.abs(p.x)).toBeLessThan(0.02);
  });

  it('yaw-rate estimate is finite on a zero dt and on a heading wrap', () => {
    expect(wrapProbe().every(Number.isFinite)).toBe(true);
  });
});

function shakeScreenDelta(yaw: number, shake: { x: number; y: number; z: number }) {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const pose: FlightPose = {
    pos: { x: 0, y: 80, z: 0 },
    forward: { x: fx, y: 0, z: fz },
    bank: 0,
    speed01: 0.27,
  };
  const runOne = (s: { x: number; y: number; z: number }) => {
    const cam = makeCamera();
    const rig = initCameraRigV2(cam);
    rig.reset(pose);
    rig.update(1 / 60, pose, s);
    return projectPlane(cam, pose.pos);
  };
  const a = runOne(zeroShake);
  const b = runOne(shake);
  return { x: b.x - a.x, y: b.y - a.y };
}

describe('camera-rig-v2 camera-local shake', () => {
  it('applies shake in camera-local axes, independent of heading', () => {
    for (const yaw of [0, Math.PI / 2, 2.4]) {
      const d = shakeScreenDelta(yaw, { x: 0.5, y: 0, z: 0 });
      expect(Math.abs(d.x)).toBeGreaterThan(0.005);
      expect(Math.abs(d.y)).toBeLessThan(Math.abs(d.x) * 0.2);
    }
  });
});
