import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('./baked-trees.ts', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>;

const peers = import.meta.glob('./{field-shading,distance-haze}.ts', {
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

  it('fades far crowns with the field haze curve, not a paler plateau of its own', () => {
    const field = peers['./field-shading.ts'];
    // 远冠按 0.32 封顶、地面按 0.57 封顶时，远树比脚下地面更饱和，天边读成深色幽灵。
    expect(src).toMatch(/const air = distanceHaze\(T\.positionWorld\.distance\(T\.cameraPosition\)\)/);
    expect(src).not.toMatch(/mul\(\.32\)/);
    expect(field).toMatch(/const air=distanceHaze\(range\);/);
    expect(field).not.toMatch(/smoothstep\(200,1550,range\)/);
  });

  it('keeps the horizon fade wide, since the haze has already taken the legibility', () => {
    // 逐棵出现来自"每棵树各有一段很窄的 alpha 斜坡"：窄到一棵 27 px 的冠在 2.5 s 内从无到有。
    // 雾化先收可辨认度之后，这条斜坡可以拉宽到约 400 m，逐棵事件就没了。
    expect(src).toMatch(/smoothstep\(limit\.mul\(\.80\),limit\.mul\(\.997\),distance\)\.oneMinus\(\)/);
  });
});
