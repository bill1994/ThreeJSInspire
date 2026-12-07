import { describe, it, expect } from 'vitest';

import {
  POST_HIGH,
  DOF_SOURCE_SCALE,
  usePost,
  focusDistanceFor,
  clampFx,
  presetUsesDof,
  smaaTexturesReady,
} from './post';

describe('post presets', () => {
  it('ships the DOF look and keeps bloom on the single tier', () => {
    // 2026-12-07: the low tier retired, so the one shipped picture is the flagship sunset
    // frame — DOF included. `?dof=0` and the noDof/glowSoft presets remain the opt-outs.
    expect(POST_HIGH.dof).toBe(true);
    expect(POST_HIGH.bloom).toBe(true);
  });

  it('blooms only the sun disc, never the flat sky', () => {
    // The horizon (#ff9a5a) has a linear Rec709 luminance near 0.45 and the sun disc is ~2.4x.
    // The threshold has to fall between them or the whole sky glows.
    expect(POST_HIGH.bloomThreshold).toBeGreaterThan(0.5);
    expect(POST_HIGH.bloomThreshold).toBeLessThan(1.5);
  });
});

describe('presetUsesDof', () => {
  it('leaves the whole depth-of-field chain out when a preset opts out', () => {
    // bokehScale 0 collapses every tap onto one texel: the blur disappears while the CoC pass,
    // both half-res blur passes and the composite are still paid for every frame. Opting out
    // has to leave the node out of the graph, not merely zero its scale.
    expect(presetUsesDof(POST_HIGH)).toBe(true);
    expect(presetUsesDof({ ...POST_HIGH, dof: false })).toBe(false);
    expect(presetUsesDof({ ...POST_HIGH, dof: true, bokehScale: 0 })).toBe(false);
  });
});

describe('usePost', () => {
  it('is on by default and off for ?post=0', () => {
    expect(usePost('')).toBe(true);
    expect(usePost('?backend=webgl2')).toBe(true);
    expect(usePost('?post=0')).toBe(false);
  });
});

describe('focusDistanceFor', () => {
  it('focuses on the aircraft, not on the sea', () => {
    expect(focusDistanceFor({ x: 0, y: 40, z: 0 }, { x: 0, y: 40, z: -30 })).toBeCloseTo(30, 5);
  });

  it('clamps a nose-dive camera that would focus past the plane', () => {
    expect(focusDistanceFor({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -900 })).toBe(60);
  });

  it('clamps a camera sitting on top of the aircraft', () => {
    expect(focusDistanceFor({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 })).toBe(12);
  });
});

describe('clampFx', () => {
  it('keeps tuning in range and survives NaN', () => {
    const fx = clampFx({ ...POST_HIGH, bloomStrength: Number.NaN, bokehScale: 99 });
    expect(fx.bloomStrength).toBe(POST_HIGH.bloomStrength);
    expect(fx.bokehScale).toBe(3);
  });

  it('clamps every numeric field into its documented range', () => {
    const fx = clampFx({
      ...POST_HIGH,
      bloomRadius: -4,
      bloomThreshold: 9,
      focalLength: 1,
      focusDistance: 5000,
    });
    expect(fx.bloomRadius).toBe(0);
    expect(fx.bloomThreshold).toBe(1);
    expect(fx.focalLength).toBe(50);
    expect(fx.focusDistance).toBe(60);
  });
});


describe('dof far clamp (Task 8: keep DOF from blurring the cloud deck)', () => {
  // 与 world.test.ts 同款：用 vite 的 ?raw glob 读源码（项目未装 @types/node，不能 import node:fs）。
  const sources = import.meta.glob('./*.ts', {
    query: '?raw',
    eager: true,
    import: 'default',
  }) as Record<string, string>;
  const postSrc = sources['./post.ts'] as string;

  it('clamps far viewZ before dof() instead of passing raw depth through', () => {
    const src = postSrc;
    // Constant pins the far cutoff so future tuning is explicit, not a magic number inline.
    expect(src).toMatch(/DOF_FAR_VIEW_Z\s*=\s*-\d+/);
    // Clamp direction: viewZ is negative, far is more negative -> max(), never min(positive).
    expect(src).toMatch(/viewZ\.max\(/);
    expect(src).not.toMatch(/\.min\(\s*positiveClamp/i);
    // Raw viewZ must no longer reach dof() directly.
    expect(src).not.toMatch(/dof\(\s*lit\s*,\s*viewZ\s*,/);
  });
});

describe('smaaTexturesReady', () => {
  /** A stand-in for the `new Image()` an SMAANode decodes its lookup textures into. */
  function fakeImage(startReady: boolean) {
    const listeners = new Map<string, (() => void)[]>();
    const image = {
      complete: startReady,
      addEventListener(type: string, listener: () => void) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
      fire(type: string) {
        image.complete = true;
        for (const listener of listeners.get(type) ?? []) listener();
      },
    };
    return image;
  }

  it('waits for the decode of both lookup textures', async () => {
    const focusArea = fakeImage(false);
    const focusSearch = fakeImage(false);
    const node = { _areaTexture: { image: focusArea }, _searchTexture: { image: focusSearch } };

    let settled = false;
    const pending = smaaTexturesReady([node]).then(() => {
      settled = true;
    });

    await Promise.resolve();
    expect(settled).toBe(false);

    focusSearch.fire('load');
    await Promise.resolve();
    expect(settled).toBe(false);

    focusArea.fire('load');
    await pending;
    expect(settled).toBe(true);
  });

  it('resolves immediately when the images already have pixels', async () => {
    const node = { _areaTexture: { image: fakeImage(true) }, _searchTexture: undefined };
    await expect(smaaTexturesReady([node])).resolves.toBeUndefined();
  });

  it('never rejects on a failed decode', async () => {
    const image = {
      complete: false,
      addEventListener(type: string, listener: () => void) {
        if (type === 'error') setTimeout(listener, 0);
      },
      decode: () => Promise.reject(new Error('decode failed')),
    };
    await expect(smaaTexturesReady([{ _areaTexture: { image } }])).resolves.toBeUndefined();
  });

  it('tolerates nodes without lookup textures', async () => {
    await expect(smaaTexturesReady([{}, null, undefined])).resolves.toBeUndefined();
  });
});

describe('post DOF plumbing (2026-12-07 review)', () => {
  const postSources = import.meta.glob('./post.ts', {
    query: '?raw',
    eager: true,
    import: 'default',
  }) as Record<string, string>;

  it('owns the DOF input RTT so a skipped preset pays for neither pass', () => {
    const src = postSources['./post.ts'];
    // RTTNode updates on `updateBefore` even when nothing samples it (only `autoUpdate === false`
    // short-circuits), so gating the DOF node alone left a full-screen pass running every frame.
    expect(src).toMatch(/const dofSource = convertToTexture\(litDive\)/);
    expect(src).toMatch(/dof\(dofSource, viewZClamped/);
    expect(src).toMatch(/const origSourceUpdate = /);
  });

  it('keeps the dive streak visible when DOF is off', () => {
    // The streak was only wired into the DOF branch: with DOF off the dive feedback vanished.
    expect(postSources['./post.ts']).toMatch(/select\(litDive, dofNode\)/);
  });

  it('feeds the DOF chain from a full-res source by default', () => {
    // Measured 2026-12-07 (plan section 13): the whole bokeh chain is ~1 ms of render pass at
    // 675x1201 and the frame is vsync-bound, so half res bought nothing visible. A scale other
    // than 1 is a deliberate weak-GPU call, not a drive-by edit.
    expect(DOF_SOURCE_SCALE).toBe(1);
    const src = postSources['./post.ts'];
    // The capture override may move the scale; the shipped default must still be DOF_SOURCE_SCALE.
    expect(src).toMatch(/parseDofSourceScale[\s\S]{0,160}?\?\?\s*DOF_SOURCE_SCALE/);
    expect(src).toMatch(/isRTTNode\) \(dofSource as any\)\.setResolutionScale\(dofScale\)/);
  });
});

describe('post warm-up and tier lever (2026-12-07 B-class)', () => {
  const src = (import.meta.glob('./post.ts', { query: '?raw', eager: true, import: 'default' }) as Record<string, string>)['./post.ts'];

  it('clears warmingAll in a finally', () => {
    // Both DOF passes are gated on warmingAll; a throw mid warm-up used to leave it true forever.
    expect(src).toMatch(/warmingAll = true;\s*try \{\s*pipeline\.render\(\);/);
    expect(src).toMatch(/\} finally \{\s*warmingAll = false;\s*\}/);
  });

  it('keeps the tier lever from clobbering an explicit capture choice', () => {
    // setQuality used to re-apply POST_HIGH, silently wiping ?dof=/?postfx= and setFx() tweaks.
    expect(src).not.toMatch(/setQuality\(_high: boolean\): void \{[^}]*applyFx/);
  });
});
