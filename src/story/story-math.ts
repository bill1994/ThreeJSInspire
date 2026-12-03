export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export const SPAWN_RANGE = {
  DIST_MIN: 600,
  DIST_MAX: 900,
  FAST_DIST_MIN: 200,
  FAST_DIST_MAX: 320,
  LATERAL_MAX: 150,
  FAST_LATERAL_MAX: 60,
  VERTICAL_MAX: 30,
  ALT_MIN: 25,
  ALT_MAX: 200,
  ISLAND_CLEARANCE: 40,
  RESPAWN_DIST: 1500,
  AUTO_COLLECT_DIST: 12,
  TAP_COLLECT_DIST: 30,
} as const;

export function distance3D(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Spawn the next memory fragment ahead of the aircraft nose (`yaw === 0` points `-Z`).
 */
export function spawnFragmentPos(
  planePos: Vec3Like,
  planeYaw: number,
  rng: () => number = Math.random,
  groundHeight?: (x: number, z: number) => number,
  fastMode = false,
): Vec3Like {
  const fx = -Math.sin(planeYaw);
  const fz = -Math.cos(planeYaw);
  const rx = Math.cos(planeYaw);
  const rz = -Math.sin(planeYaw);

  const dMin = fastMode ? SPAWN_RANGE.FAST_DIST_MIN : SPAWN_RANGE.DIST_MIN;
  const dMax = fastMode ? SPAWN_RANGE.FAST_DIST_MAX : SPAWN_RANGE.DIST_MAX;
  const latMax = fastMode ? SPAWN_RANGE.FAST_LATERAL_MAX : SPAWN_RANGE.LATERAL_MAX;

  const forwardDist = dMin + rng() * (dMax - dMin);
  const lateral = (rng() * 2 - 1) * latMax;
  const vertical = (rng() * 2 - 1) * SPAWN_RANGE.VERTICAL_MAX;

  const x = planePos.x + fx * forwardDist + rx * lateral;
  const z = planePos.z + fz * forwardDist + rz * lateral;
  const groundY = groundHeight ? groundHeight(x, z) : 0;
  const minY = groundY > 0 ? Math.max(SPAWN_RANGE.ALT_MIN, groundY + SPAWN_RANGE.ISLAND_CLEARANCE) : SPAWN_RANGE.ALT_MIN;
  const y = Math.min(Math.max(planePos.y + vertical, minY), Math.max(minY, SPAWN_RANGE.ALT_MAX));

  return { x, y, z };
}

export function shouldRespawnFragment(planePos: Vec3Like, fragPos: Vec3Like): boolean {
  return distance3D(planePos, fragPos) > SPAWN_RANGE.RESPAWN_DIST;
}

export function collectModeForDistance(dist: number, wrappedByBirds: boolean): 'auto' | 'tap' | 'none' {
  if (!Number.isFinite(dist)) return 'none';
  if (dist <= SPAWN_RANGE.AUTO_COLLECT_DIST) return 'auto';
  if (dist <= SPAWN_RANGE.TAP_COLLECT_DIST && !wrappedByBirds) return 'tap';
  return 'none';
}

export function formatDistanceMeters(dist: number): string {
  if (!Number.isFinite(dist) || dist < 0) return '10m';
  const rounded = Math.max(10, Math.round(dist / 10) * 10);
  return `${rounded}m`;
}

export interface FrameProjection {
  inFrame: boolean;
  screenX: number;
  screenY: number;
  arrowX: number;
  arrowY: number;
  arrowAngleRad: number;
}

/**
 * Project NDC (-1..1) onto the 9:16 `#frame` CSS box and clamp off-screen arrows to the inset border.
 */
export function projectToFrame(
  ndcX: number,
  ndcY: number,
  behindCamera: boolean,
  frameW: number,
  frameH: number,
  marginPx = 28,
): FrameProjection {
  const w = Math.max(frameW, 1);
  const h = Math.max(frameH, 1);
  let nx = behindCamera ? -ndcX : ndcX;
  let ny = behindCamera ? -ndcY : ndcY;

  const screenX = (nx * 0.5 + 0.5) * w;
  const screenY = (-ny * 0.5 + 0.5) * h;

  const inFrame = !behindCamera && Math.abs(nx) <= 0.95 && Math.abs(ny) <= 0.95;

  // Direction from frame center toward target
  let dx = screenX - w * 0.5;
  let dy = screenY - h * 0.5;
  if (Math.hypot(dx, dy) < 1e-4) {
    dx = 0;
    dy = -1;
  }

  const maxHalfW = Math.max(w * 0.5 - marginPx, 1);
  const maxHalfH = Math.max(h * 0.5 - marginPx, 1);
  const scale = Math.max(Math.abs(dx) / maxHalfW, Math.abs(dy) / maxHalfH, 1);

  return {
    inFrame,
    screenX,
    screenY,
    arrowX: w * 0.5 + dx / scale,
    arrowY: h * 0.5 + dy / scale,
    arrowAngleRad: Math.atan2(dy, dx),
  };
}
