/**
 * src/input.ts — one `steer` action for pointer + touch (Pointer Events unify mouse,
 * touch and pen, so there is exactly one code path for every device).
 *
 * Node-importable: nothing here touches `window`/`document` until `initInput()` is
 * called, so the pure `deadzone()` math is unit-testable without a DOM.
 */

/** Raw pointer travel (CSS px) that must be crossed before steering registers (v1 + tap gate). */
export const DEADZONE_PX = 4;

/** Central level-flight cushion dead zone (CSS px) for v2 feel. */
export const DEADZONE_V2_PX = 10;

/** Drag distance (CSS px) at which horizontal steer reaches full deflection (1.0). */
export const STEER_RADIUS_PX = 120;

/** Symmetric full-deflection drag radius (CSS px) for horizontal & vertical steer in v2. */
export const STEER_RADIUS_V2_PX = 150;

/** Vertical drag distance (CSS px) at which pitch reaches full deflection in v2. */
export const STEER_RADIUS_Y_V2_PX = STEER_RADIUS_V2_PX;

/** Radial expo blend for v2 feel: softens small trims without sudden outer-stick spike. */
export const INPUT_EXPO = 0.3;

export interface InputOptions {
  expo?: number;
  radiusYPx?: number;
  deadzonePx?: number;
  followAnchor?: boolean;
  onTap?: (clientX: number, clientY: number) => void;
}

/** Steer axis, values in [-1, 1]. Mutated in place — never re-allocated per frame. */
export interface Steer {
  x: number;
  y: number;
}

export interface InputHandle {
  steer: Steer;
  dispose(): void;
}

/**
 * Scalar dead-zone with rescale, so steering ramps from 0 exactly at the edge of the
 * dead zone instead of jumping. |px| <= 4 -> 0; |px| >= STEER_RADIUS_PX -> ±1.
 * Non-finite input collapses to 0 so a bad pointer sample can never poison the
 * flight model with NaN.
 */
export function deadzone(px: number): number {
  if (!Number.isFinite(px)) return 0;
  const mag = Math.abs(px);
  if (mag <= DEADZONE_PX) return 0;
  const span = STEER_RADIUS_PX - DEADZONE_PX;
  const scaled = span <= 0 ? 1 : (mag - DEADZONE_PX) / span;
  return Math.sign(px) * Math.min(scaled, 1);
}

/**
 * Odd cubic expo curve for fine stick trims near centre:
 * `sign(v) * |v| * ((1 - k) + k * v^2)`. `k = 0` is linear; non-finite reads as 0.
 */
export function expoCurve(v: number, k: number = INPUT_EXPO): number {
  if (!Number.isFinite(v) || v === 0) return 0;
  const kk = Number.isFinite(k) ? k : 0;
  const a = Math.abs(v);
  return Math.sign(v) * a * ((1 - kk) + kk * a * a);
}

/**
 * Radius (CSS px) of an ellipse `(rx, ry)` along unit direction `(ux, uy)`.
 */
export function ellipseRadiusAlong(ux: number, uy: number, rx: number, ry: number): number {
  const safeRx = Number.isFinite(rx) && rx > 0 ? rx : STEER_RADIUS_PX;
  const safeRy = Number.isFinite(ry) && ry > 0 ? ry : safeRx;
  if (!Number.isFinite(ux) || !Number.isFinite(uy)) return safeRx;
  const inv = Math.hypot(ux / safeRx, uy / safeRy);
  return inv > 1e-9 ? 1 / inv : safeRx;
}

/**
 * Radial/elliptical 2D dead zone: apply the dead zone and optional expo curve to
 * the normalised drag magnitude along the drag direction, preserving diagonals.
 */
export function applySteer(
  sx: number,
  sy: number,
  rx: number,
  ry: number,
  deadzonePx: number,
  expo: number,
  out: Steer,
): void {
  const mag = Math.hypot(sx, sy);
  const dz = Number.isFinite(deadzonePx) && deadzonePx >= 0 ? deadzonePx : DEADZONE_PX;
  if (!Number.isFinite(mag) || mag <= dz || mag <= 1e-9) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const ux = sx / mag;
  const uy = sy / mag;
  const rDir = ellipseRadiusAlong(ux, uy, rx, ry);
  const spanDir = Math.max(1, rDir - dz);
  const rawDrive = Math.min((mag - dz) / spanDir, 1);
  const drive = expo !== 0 ? expoCurve(rawDrive, expo) : rawDrive;
  out.x = ux * drive;
  out.y = uy * drive;
}

/**
 * Pull a floating anchor in place when pointer travel exceeds the `(rx, ry)` ellipse,
 * keeping the pointer on the outer rim so reversal immediately starts levelling off.
 */
export function pullFloatingAnchor(
  anchor: { x: number; y: number },
  clientX: number,
  clientY: number,
  rx: number,
  ry: number,
): void {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
  if (!Number.isFinite(anchor.x)) anchor.x = clientX;
  if (!Number.isFinite(anchor.y)) anchor.y = clientY;
  const dx = clientX - anchor.x;
  const dy = clientY - anchor.y;
  const mag = Math.hypot(dx, dy);
  if (!Number.isFinite(mag) || mag <= 1e-9) return;
  const rDir = ellipseRadiusAlong(dx / mag, dy / mag, rx, ry);
  if (mag > rDir) {
    const shift = (mag - rDir) / mag;
    anchor.x += dx * shift;
    anchor.y += dy * shift;
  }
}

/**
 * Mount the single `steer` action on a canvas.
 *
 * Drag-relative steering: `pointerdown` captures an anchor, each `pointermove`
 * measures travel from that anchor, so the stick self-centres on release and a
 * tap (no travel) is a no-op instead of a jump.
 */
export function initInput(
  canvas: HTMLCanvasElement,
  radiusPx: number = STEER_RADIUS_PX,
  onTapOrOpts?: ((clientX: number, clientY: number) => void) | InputOptions,
  opts?: { expo?: number },
): InputHandle {
  const optsObj = typeof onTapOrOpts === 'object' && onTapOrOpts !== null ? onTapOrOpts : undefined;
  const onTap = typeof onTapOrOpts === 'function' ? onTapOrOpts : optsObj?.onTap;
  const expo = optsObj ? (optsObj.expo ?? 0) : (opts?.expo ?? 0);
  const rx = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : STEER_RADIUS_PX;
  const ry = optsObj?.radiusYPx ?? rx;
  const dz = optsObj?.deadzonePx ?? DEADZONE_PX;
  const followAnchor = optsObj?.followAnchor ?? false;
  const steer: Steer = { x: 0, y: 0 };

  let activeId: number | null = null;
  const anchor = { x: 0, y: 0 };
  let maxTravel = 0;

  const onPointerDown = (e: PointerEvent): void => {
    if (activeId !== null) return;
    activeId = e.pointerId;
    anchor.x = e.clientX;
    anchor.y = e.clientY;
    maxTravel = 0;
    steer.x = 0;
    steer.y = 0;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* capture is best-effort; steering still works without it */
    }
    if (e.cancelable) e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (activeId === null || e.pointerId !== activeId) return;
    maxTravel = Math.max(maxTravel, Math.hypot(e.clientX - anchor.x, e.clientY - anchor.y));
    if (followAnchor) pullFloatingAnchor(anchor, e.clientX, e.clientY, rx, ry);
    applySteer(e.clientX - anchor.x, e.clientY - anchor.y, rx, ry, dz, expo, steer);
    if (e.cancelable) e.preventDefault();
  };

  const release = (e: PointerEvent): void => {
    if (activeId === null || e.pointerId !== activeId) return;
    const isTap = e.type === 'pointerup' && maxTravel <= DEADZONE_PX;
    activeId = null;
    steer.x = 0;
    steer.y = 0;
    try {
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    if (isTap) onTap?.(e.clientX, e.clientY);
  };

  const onContextMenu = (e: Event): void => e.preventDefault();

  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('lostpointercapture', release);
  canvas.addEventListener('contextmenu', onContextMenu);

  return {
    steer,
    dispose(): void {
      activeId = null;
      steer.x = 0;
      steer.y = 0;
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointercancel', release);
      canvas.removeEventListener('lostpointercapture', release);
      canvas.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
