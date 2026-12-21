import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('./baked-trees.ts', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>;

/**
 * P1-2 远景单次采样。之前的实现逐片元比距离：一棵 36 m 冠的包围球半径 26 m，冠内片元到相机的
 * 距离差 ±26 m，于是同一条 900 m 壳线上的相邻像素落到近/远两条采样路径，冠上出现一条硬缝。
 * 现在判定搬到顶点、按实例中心距离一次定生死，并在 820–900 m 之间渐变 tap 数。
 */
describe('baked tree LOD', () => {
  const src = sources['./baked-trees.ts'];

  it('switches tap count on the instance-centre distance, not per fragment', () => {
    expect(src).toMatch(/varyingProperty\('float','oakViewDistance'\)/);
    expect(src).toMatch(/viewDistance\.assign\(distance\)/);
    expect(src).not.toMatch(
      /T\.If\(T\.positionWorld\.distance\(T\.cameraPosition\)\.lessThan\(FAR_TREE_SAMPLE\)/,
    );
  });

  it('tapers the tap count across a band instead of stepping it', () => {
    expect(src).toMatch(/\.ElseIf\(viewDistance\.lessThan\(FAR_TREE_SAMPLE\)/);
    expect(src).toMatch(/smoothstep\(FAR_TREE_BLEND_NEAR,FAR_TREE_SAMPLE,viewDistance\)/);
    expect(src).toMatch(/const FAR_TREE_BLEND_NEAR = 820;/);
  });

  it('samples the far tile before the LOD branch (WebGPU drops the read inside Else)', () => {
    // Regression: far trees (>= 900 m) use the nearest tile in the final Else.
    // On WebGPU a texture.grad() read inside that Else came back with zero
    // coverage, so islands looked bare until each tree crossed below 900 m.
    const sample = src.indexOf('const farCrown = sampleView(uv0).toVar();');
    const branch = src.indexOf('T.If(viewDistance.lessThan(FAR_TREE_BLEND_NEAR)');
    expect(sample).toBeGreaterThan(-1);
    expect(branch).toBeGreaterThan(sample);
    expect(src).toMatch(/\.Else\(\(\) => \{\s*crown\.assign\(farCrown\);/);
    expect(src).not.toMatch(/\.Else\(\(\) => \{\s*crown\.assign\(sampleView/);
  });
});
