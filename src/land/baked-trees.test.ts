import { describe, expect, it } from 'vitest';

const sources = import.meta.glob('./baked-trees.ts', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>;

const peers = import.meta.glob('./{field-shading,distance-haze,archipelago}.ts', {
  query: '?raw',
  eager: true,
  import: 'default',
}) as Record<string, string>;

/**
 * 近远树交接：远冠用不透明 cutout 画，近树进池即实心（普通 .32 alpha test），billboard
 * 在进池时立刻隐藏。任何"半透明渐隐"都会把远处稀疏树冠变成浅蓝绿幽灵，或让屏幕空间
 * dither 随相机移动逐帧翻面闪烁。
 */
describe('baked tree LOD', () => {
  const src = sources['./baked-trees.ts'];

  it('cuts far crowns out opaque from a single baked tile', () => {
    expect(src).toMatch(/const pixel = T\.texture\(views,tileUV\.div\(atlasGrid\)\.add\(uv\)\)/);
    expect(src).toMatch(/pixel\.a\.lessThan\(\.07\)\.discard\(\)/);
    expect(src).toMatch(/return T\.vec4\(T\.mix\(pixel\.rgb\.mul\(tint\),T\.uniform\(horizon\),air\),1\)/);
    expect(src).toMatch(/new MeshBasicNodeMaterial\(\{fog:false,transparent:false\}\)/);
  });

  it('never dithers or alpha-blends crown coverage', () => {
    expect(src).not.toMatch(/screenCoordinate/);
    expect(src).not.toMatch(/pixelThreshold/);
    expect(src).not.toMatch(/billboardFade/);
    expect(src).not.toMatch(/oakNearCoverage/);
    expect(src).not.toMatch(/smoothstep\(\.02,\.12,pixel\.a\)/);
    expect(src).not.toMatch(/\.a\.mul\(/);
  });

  it('fades far crowns with the field haze curve, not a paler plateau of its own', () => {
    const field = peers['./field-shading.ts'];
    // 远冠按 0.32 封顶、地面按 0.57 封顶时，远树比脚下地面更饱和，天边读成深色幽灵。
    expect(src).toMatch(/const air = distanceHaze\(T\.positionWorld\.distance\(T\.cameraPosition\)\)/);
    expect(src).not.toMatch(/mul\(\.32\)/);
    expect(field).toMatch(/const air=distanceHaze\(range\);/);
    expect(field).not.toMatch(/smoothstep\(200,1550,range\)/);
  });

  it('hands the billboard to an already-solid near mesh with a clean cut', () => {
    const land = peers['./archipelago.ts'];
    expect(src).toMatch(/const col = sector\.add\(\.5\)\.floor\(\)\.mod\(8\)/);
    expect(land).not.toMatch(/maskNode/);
    expect(land).not.toMatch(/alphaTestNode/);
    expect(land).toMatch(/nearMaterial\.alphaTest = \.32/);
    expect(land).toMatch(/selected\.set\(e\.tree,e\);\s*showProxy\(e,false\);/);
    expect(land).not.toMatch(/setCoverage/);
  });
});
