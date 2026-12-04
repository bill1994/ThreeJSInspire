/**
 * src/input.ts — one `steer` action for pointer + touch (Pointer Events unify mouse,
 * touch and pen, so there is exactly one code path for every device).
 *
 * Node-importable: nothing here touches `window`/`document` until `initInput()` is
 * called, so the pure `deadzone()` math is unit-testable without a DOM.
 */

/** Raw pointer travel (CSS px) that must be crossed before steering registers. */
export const DEADZONE_PX = 4;

/** Drag distance (CSS px) at which steer reaches full deflection (1.0). */
export const STEER_RADIUS_PX = 120;

/** Radial expo blend for v2 feel: softens small trims without sudden outer-stick spike. */
export const INPUT_EXPO = 0.4;

export interface InputOptions {
  expo?: number;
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
 * Radial 2D dead zone: apply the dead zone to the drag *magnitude* and keep the
 * direction, so diagonals are not clipped into the axes (a per-axis dead zone
 * would carve a square hole and snap input to the axes).
 */
function applyRadial(sx: number, sy: number, span: number, expo: number, out: Steer): void {
  const mag = Math.hypot(sx, sy);
  if (!Number.isFinite(mag) || mag <= DEADZONE_PX) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const rawDrive = Math.min((mag - DEADZONE_PX) / (span <= 0 ? 1 : span), 1);
  const drive = expo !== 0 ? expoCurve(rawDrive, expo) : rawDrive;
  const inv = drive / mag;
  out.x = sx * inv;
  out.y = sy * inv;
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
  const onTap = typeof onTapOrOpts === 'function' ? onTapOrOpts : onTapOrOpts?.onTap;
  const expo =
    typeof onTapOrOpts === 'object' && onTapOrOpts !== null
      ? (onTapOrOpts.expo ?? 0)
      : (opts?.expo ?? 0);
  const steer: Steer = { x: 0, y: 0 };
  const span = radiusPx - DEADZONE_PX;

  let activeId: number | null = null;
  let anchorX = 0;
  let anchorY = 0;
  let maxTravel = 0;

  const onPointerDown = (e: PointerEvent): void => {
    if (activeId !== null) return;
    activeId = e.pointerId;
    anchorX = e.clientX;
    anchorY = e.clientY;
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
    const dx = e.clientX - anchorX;
    const dy = e.clientY - anchorY;
    maxTravel = Math.max(maxTravel, Math.hypot(dx, dy));
    applyRadial(dx, dy, span, expo, steer);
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
