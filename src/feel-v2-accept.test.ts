import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { initCameraRig, type FlightPose } from './camera-rig';
import { initCameraRigV2 } from './camera-rig-v2';
import type { FeelMode } from './feel-mode';
import { FLIGHT, createFlightState, flightForward, stepFlight } from './game';

const zeroShake = { x: 0, y: 0, z: 0 };

function runScenario(name: 'pull' | 'dive' | 'turn' | 'full', dt = 1 / 60, mode: FeelMode = 'v2') {
  const camera = new THREE.PerspectiveCamera(60, 9 / 16, 0.5, 5000);
  const rig = mode === 'v2' ? initCameraRigV2(camera) : initCameraRig(camera);
  const startY = name === 'dive' ? 120 : 80;
  const s = createFlightState(startY);
  const pose: FlightPose = {
    pos: s.pos,
    forward: { x: 0, y: 0, z: -1 },
    bank: 0,
    speed01: (s.speed - FLIGHT.MIN_SPEED) / (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED),
  };
  flightForward(s.yaw, mode === 'v2' ? s.gamma : s.pitch, pose.forward);
  rig.reset(pose);

  const scrX: number[] = [];
  const scrY: number[] = [];
  const duration = name === 'pull' ? 2.5 : 3.0;
  const steps = Math.round(duration / dt);
  const proj = new THREE.Vector3();

  for (let i = 0; i < steps; i++) {
    const t = i * dt;
    let steerX = 0;
    let steerY = 0;
    if (name === 'pull') {
      steerY = t < 1.5 ? -0.5 : 0;
    } else if (name === 'dive') {
      steerY = t < 1.5 ? 1 : 0;
    } else if (name === 'turn') {
      steerX = 1;
    } else {
      steerX = 0;
      steerY = -1;
    }

    stepFlight(s, dt, { x: steerX, y: steerY }, undefined, mode);
    pose.pos = s.pos;
    flightForward(s.yaw, mode === 'v2' ? s.gamma : s.pitch, pose.forward);
    pose.bank = s.bank;
    pose.speed01 = Math.min(Math.max((s.speed - FLIGHT.MIN_SPEED) / (FLIGHT.MAX_SPEED - FLIGHT.MIN_SPEED), 0), 1);
    pose.hover = mode === 'v2' ? s.phase === 'hover' : undefined;
    rig.update(dt, pose, zeroShake);

    proj.set(s.pos.x, s.pos.y, s.pos.z).project(camera);
    scrX.push(proj.x);
    scrY.push(proj.y);
  }

  return {
    scrX,
    scrY,
    final: { gamma: s.gamma, pitch: s.pitch, y: s.pos.y },
  };
}

function waterHits(mode: FeelMode): number {
  const s = createFlightState(40);
  const dt = 1 / 60;
  let hits = 0;
  for (let i = 0; i < 60 * 3; i++) {
    const t = i * dt;
    stepFlight(s, dt, { x: 0, y: t < 1.5 ? 1 : 0 }, undefined, mode);
    if (s.waterHit > 0) hits += 1;
  }
  return hits;
}

describe('feel-v2 end-to-end acceptance', () => {
  it('half pull-up: plane rises in frame first, then the camera catches up', () => {
    const r = runScenario('pull');
    expect(Math.max(...r.scrY.slice(0, 54))).toBeGreaterThanOrEqual(0.05);
    const steady = r.scrY.slice(72, 90);
    expect(Math.max(...steady)).toBeLessThanOrEqual(0.02);
    expect(Math.min(...steady)).toBeGreaterThanOrEqual(-0.15);
    expect(Math.max(...r.scrY.map(Math.abs))).toBeLessThanOrEqual(0.35);
  });

  it('full dive and turn never push the plane out of the portrait frame', () => {
    for (const name of ['dive', 'turn', 'full'] as const) {
      const r = runScenario(name);
      expect(Math.max(...r.scrX.map(Math.abs), ...r.scrY.map(Math.abs))).toBeLessThanOrEqual(0.35);
    }
  });

  it('flies the same pull-up at 30 and 60 fps', () => {
    const a = runScenario('pull', 1 / 60);
    const b = runScenario('pull', 1 / 30);
    expect(Math.abs(a.final.gamma - b.final.gamma)).toBeLessThan(0.02);
    expect(Math.abs(a.final.y - b.final.y)).toBeLessThan(1.0);
  });

  it('v2 dive does not hit the water more often than v1', () => {
    expect(waterHits('v2')).toBeLessThanOrEqual(waterHits('v1'));
  });
});
