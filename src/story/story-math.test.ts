import { describe, expect, it } from 'vitest';
import {
  collectModeForDistance,
  distance3D,
  formatDistanceMeters,
  projectToFrame,
  shouldRespawnFragment,
  spawnFragmentPos,
} from './story-math';

describe('story-math', () => {
  it('spawns 600–900m ahead of aircraft and clears island terrain by 40m', () => {
    const pos = spawnFragmentPos({ x: 0, y: 30, z: 0 }, 0, () => 0.5, () => 80);
    expect(pos.z).toBeCloseTo(-750, 3);
    expect(pos.x).toBeCloseTo(0, 3);
    expect(pos.y).toBe(120); // 80 + 40 island clearance
  });

  it('respawns beyond 1500m and enforces 12m auto vs 30m tap gates', () => {
    expect(shouldRespawnFragment({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1501 })).toBe(true);
    expect(shouldRespawnFragment({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1400 })).toBe(false);

    expect(collectModeForDistance(12, false)).toBe('auto');
    expect(collectModeForDistance(25, false)).toBe('tap');
    expect(collectModeForDistance(25, true)).toBe('none');
    expect(collectModeForDistance(31, false)).toBe('none');
    expect(distance3D({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 0 })).toBe(5);
    expect(formatDistanceMeters(143)).toBe('140m');
    expect(formatDistanceMeters(3)).toBe('10m');
  });

  it('clamps off-screen and behind-camera targets to 9:16 frame edge', () => {
    const p = projectToFrame(2.5, 0, true, 360, 640, 28);
    expect(p.inFrame).toBe(false);
    expect(p.arrowX).toBe(28); // flipped because behindCamera=true
    expect(p.arrowY).toBe(320);

    const inside = projectToFrame(0, 0, false, 360, 640, 28);
    expect(inside.inFrame).toBe(true);
    expect(inside.screenX).toBe(180);
    expect(inside.screenY).toBe(320);
  });
});
