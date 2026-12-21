import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import * as T from 'three/tsl';
import type { IslandTree } from './vegetation';

const names = ['wide', 'lean', 'twin'];

export function oakVariant(tree: IslandTree) {
  const hash = Math.imul(Math.round(tree.x * 17), 73856093) ^ Math.imul(Math.round(tree.z * 17), 19349663);
  return (hash >>> 0) % names.length;
}

export async function loadOakLibrary() {
  const [model, mask, views] = await Promise.all([
    new GLTFLoader().loadAsync(new URL('../../assets/island-trees/oaks.glb', import.meta.url).href),
    new THREE.TextureLoader().loadAsync(new URL('../../assets/island-trees/oak-mask.png', import.meta.url).href),
    new THREE.TextureLoader().loadAsync(new URL('../../assets/island-trees/oak-views.png', import.meta.url).href),
  ]);
  function geometry(name: string) {
    const object = model.scene.getObjectByName(name);
    if (!(object instanceof THREE.Mesh)) throw new Error('Missing island oak ' + name);
    const geo = object.geometry as THREE.BufferGeometry;
    const p = geo.getAttribute('position');
    const weight = Float32Array.from({length:p.count}, (_, i) => Math.min(1, Math.max(0,p.getY(i)/16)) ** 2);
    geo.setAttribute('bend', new THREE.BufferAttribute(weight, 1));
    return geo;
  }
  views.colorSpace = THREE.SRGBColorSpace;
  return {mask, views, near:names.map(n => geometry(n+'_near'))};
}

function pixelThreshold(offset = 0) {
  const pixel = T.screenCoordinate.xy.floor().add(offset);
  return pixel.dot(T.vec2(.06711056,.00583715)).fract().mul(52.9829189).fract();
}

/**
 * 远景单次采样阈值（P1-2，米）。超过这个距离改用只取最近 tile 的单次采样。
 *
 * 代价口径以前写的是「只剩几个像素、装不下细节」——不对：60° 竖直 FOV 下 36 m 的冠在 900 m
 * 仍有 40–57 px，细节是装得下的。真实理由是采样账：近路每像素要 4 次 grad 采样
 * （水平两 tile × 仰角两行），远路 1 次，40 m 级的树在 900 m 上下判断不出来。
 * 阈值按**实例中心**距离判定（varying `oakViewDistance`），不逐片元——见 `oakBillboard`。
 */
const FAR_TREE_SAMPLE = 900;
/** Below this the far path is never taken; the blend band runs to `FAR_TREE_SAMPLE`. */
const FAR_TREE_BLEND_NEAR = 820;

export function oakLodMask() {
  return pixelThreshold().lessThan(T.attribute('oakNearCoverage','float'));
}

export function oakCoverage(geometry: THREE.BufferGeometry, capacity: number) {
  const attr = new THREE.InstancedBufferAttribute(new Float32Array(capacity),1);
  attr.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('oakNearCoverage',attr);
  return attr;
}

import {cloudLight} from '../archipelago-light';

export function oakBillboard(views: THREE.Texture, horizon: THREE.Color, sun?: THREE.Vector3, fade = false) {
  const geometry = new THREE.PlaneGeometry(1,1);
  const positions = geometry.getAttribute('position');
  for (let i=0;i<positions.count;i++) positions.setXYZ(i,0,10,0);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,10,0),26);
  const tileUV = T.varyingProperty('vec2','oakTileUV');
  const viewWeights = T.varyingProperty('vec2','oakViewWeights');
  const visibility = T.varyingProperty('vec2','oakVisibility');
  // Instance-centre distance to the camera. The far/near tap-count switch keys off this, not
  // off the per-fragment distance, so one crown never straddles the two paths.
  const viewDistance = T.varyingProperty('float','oakViewDistance');
  const clock = T.uniform(0);
  const residentSince = T.uniform(-2).onObjectUpdate(({object}) => object!.userData.oakResidentSince ?? -2);
  const atlasGrid = T.vec2(8,6);
  const mat = new MeshBasicNodeMaterial({fog:false,transparent:fade});
  mat.positionNode = T.Fn(() => {
    // The instance matrix places the centre; size, yaw and species travel in the instance colour.
    // positionLocal already carries the instance transform, but it is a *local* value: the
    // batch has its own position now (archipelago.ts rebases it so the transparency sort key
    // is a real distance), so the facing maths runs in world space and the result is moved
    // back into the batch's frame before returning. Subtracting the origin only reconstructs
    // a local position while the batch transform is a pure translation - keep it that way if
    // anyone ever scales or rotates the batch.
    const transform = T.mat4(
      T.attribute('treeMatrix0', 'vec4'),
      T.attribute('treeMatrix1', 'vec4'),
      T.attribute('treeMatrix2', 'vec4'),
      T.attribute('treeMatrix3', 'vec4'),
    );
    const local = transform.mul(T.vec4(T.positionLocal, 1)).xyz.toVar();
    const batchOrigin = T.modelWorldMatrix.mul(T.vec4(0,0,0,1)).xyz.toVar();
    const centre = T.modelWorldMatrix.mul(T.vec4(local.x,local.y,local.z,1)).xyz.toVar();
    const dir = T.cameraPosition.sub(centre).normalize().toVar();
    const right = T.vec3(dir.z,0,dir.x.negate()).normalize();
    const up = dir.cross(right);
    const params = T.attribute('treeParams', 'vec3');
    const yaw = T.atan(dir.x,dir.z).sub(params.y);
    const sector = yaw.div(Math.PI/4).add(16);
    if (fade) {
      // Finish fading before the far clip plane crosses a crown. At a few
      // pixels across, filtered alpha is smoother than a binary leaf mask.
      const distance = centre.distance(T.cameraPosition);
      viewDistance.assign(distance);
      const limit = T.cameraFar.min(2350);
      // 收尾贴到远裁剪面上：岛块在 PRELOAD(2350 m) 内就一直驻留、陆地在 cameraFar 才裁，
      // 树若提前 500 m 退干净，就会出现「岛在、树没有」的空窗。留 0.3% 余量给裁剪面本身。
      const horizonOpacity = T.smoothstep(limit.mul(.94),limit.mul(.997),distance).oneMinus();
      const arrival = T.smoothstep(0,.35,clock.sub(residentSince));
      visibility.assign(T.vec2(horizonOpacity.mul(arrival),T.smoothstep(360,760,distance)));
      // The baker captures each crown at elevations of 12 and 48 degrees.
      const elevation = T.smoothstep(Math.sin(12*Math.PI/180),Math.sin(48*Math.PI/180),dir.y);
      const upperOnly = T.step(1,elevation);
      tileUV.assign(T.vec2(sector.floor().mod(8),T.float(5).sub(params.z.mul(2)).sub(upperOnly)));
      viewWeights.assign(T.vec2(T.smoothstep(0,1,sector.fract()),elevation.sub(upperOnly)));
    } else {
      const col = sector.add(.5).floor().mod(8);
      const row = params.z.mul(2).add(T.step(.5,dir.y));
      tileUV.assign(T.vec2(col,T.float(5).sub(row)));
    }
    const offset = T.uv().sub(.5).mul(params.x.mul(36));
    return centre.add(right.mul(offset.x)).add(up.mul(offset.y)).sub(batchOrigin);
  })();
  const daylight = sun ? T.smoothstep(-.13,.23,T.uniform(sun).y) : T.float(1);
  const tint = T.mix(T.vec3(.1,.16,.31),T.vec3(1.04,1.02,.95),daylight)
    .mul(cloudLight(T,T.positionWorld.xz,clock,daylight));
  const mist = T.smoothstep(100,1600,T.positionWorld.distance(T.cameraPosition)).mul(.32);
  mat.fragmentNode = T.Fn(() => {
    const uv = T.uv().div(atlasGrid);
    const dx = T.dFdx(uv).toVar(), dy = T.dFdy(uv).toVar();
    if (fade) oakLodMask().discard();
    const uv0 = tileUV.div(atlasGrid).add(uv);
    if (!fade) {
      const pixel = T.texture(views,uv0);
      pixel.a.lessThan(.24).discard();
      return T.vec4(T.mix(pixel.rgb.mul(tint),T.uniform(horizon),mist),1);
    }
    const uv1 = T.vec2(tileUV.x.add(1).mod(8),tileUV.y).div(atlasGrid).add(uv);
    function sampleView(coords: typeof uv0) {
      const pixel = T.texture(views,coords).grad(dx,dy).toVar();
      // Far crowns are a handful of pixels across, so the filtered alpha lands anywhere in
      // 0.05-0.3 depending on the tile. A hard .18 cutoff then deleted whole trees, and each
      // one crossed it at its own distance - they seemed to appear one at a time. Keep a
      // faint footprint instead of a cliff, and let the dither mask sharpen it.
      const coverage = T.mix(T.smoothstep(.05,.22,pixel.a),pixel.a,visibility.y);
      return T.vec4(pixel.rgb.mul(coverage),coverage);
    }
    const crown = T.vec4(0).toVar();
    // Sample the nearest tile before the branch. In the WebGPU backend a
    // texture.grad() read inside the final Else of this T.If chain evaluates to
    // zero coverage, so every crown past FAR_TREE_SAMPLE silently vanished.
    // Keeping the read outside the branch also lets the near path reuse it.
    const farCrown = sampleView(uv0).toVar();
    // Near crowns keep the four-view blend, far ones get a single tile (see FAR_TREE_SAMPLE).
    const nearCrown = () => {
      const near = T.mix(farCrown,sampleView(uv1),viewWeights.x).toVar();
      // At shallow and steep angles only one row is needed.
      T.If(viewWeights.y.greaterThan(0), () => {
        const row = T.vec2(0,1/6);
        const upper = T.mix(sampleView(uv0.sub(row)),sampleView(uv1.sub(row)),viewWeights.x);
        near.assign(T.mix(near,upper,viewWeights.y));
      });
      return near;
    };
    T.If(viewDistance.lessThan(FAR_TREE_BLEND_NEAR), () => {
      crown.assign(nearCrown());
    }).ElseIf(viewDistance.lessThan(FAR_TREE_SAMPLE), () => {
      // Taper the tap count across the band instead of switching it in one step.
      crown.assign(T.mix(nearCrown(),sampleView(uv0),T.smoothstep(FAR_TREE_BLEND_NEAR,FAR_TREE_SAMPLE,viewDistance)));
    }).Else(() => {
      crown.assign(farCrown);
    });
    const cutout = T.float(crown.a.greaterThan(pixelThreshold(17)));
    const opacity = T.mix(cutout,crown.a,visibility.y).mul(visibility.x);
    opacity.lessThanEqual(1/255).discard();
    const pigment = crown.rgb.div(crown.a.max(.0001));
    return T.vec4(T.mix(pigment.mul(tint),T.uniform(horizon),mist),opacity);
  })();
  return {geometry,material:mat,clock};
}
