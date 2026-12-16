import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import * as T from 'three/tsl';
import type { IslandTree } from './vegetation';
import { distanceHaze } from './distance-haze';
import {cloudLight} from '../archipelago-light';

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

/**
 * Far crowns are opaque cutouts, never alpha-blended. Blending a filtered lacy mip turns
 * whole distant crowns into pale blue-green ghosts, and a screen-space dither makes them
 * crawl as the camera moves. The handover to the near mesh is a clean cut: the billboard
 * is hidden when the tree enters the near pool and the near mesh is already solid there
 * (plain .32 alpha test, no coverage ramp), so no frame ever shows two half-transparent
 * trees at once.
 */
export function oakBillboard(views: THREE.Texture, horizon: THREE.Color, sun?: THREE.Vector3) {
  const geometry = new THREE.PlaneGeometry(1,1);
  const positions = geometry.getAttribute('position');
  for (let i=0;i<positions.count;i++) positions.setXYZ(i,0,10,0);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0,10,0),26);
  const tileUV = T.varyingProperty('vec2','oakTileUV');
  const clock = T.uniform(0);
  const atlasGrid = T.vec2(8,6);
  const mat = new MeshBasicNodeMaterial({fog:false,transparent:false});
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
    // One tile per billboard: the same tile is chosen for the whole instance, so the four
    // baked views never blend into a noisy double image at the cutout threshold.
    const col = sector.add(.5).floor().mod(8);
    const row = params.z.mul(2).add(T.step(.5,dir.y));
    tileUV.assign(T.vec2(col,T.float(5).sub(row)));
    const offset = T.uv().sub(.5).mul(params.x.mul(36));
    return centre.add(right.mul(offset.x)).add(up.mul(offset.y)).sub(batchOrigin);
  })();
  const daylight = sun ? T.smoothstep(-.13,.23,T.uniform(sun).y) : T.float(1);
  const tint = T.mix(T.vec3(.1,.16,.31),T.vec3(1.04,1.02,.95),daylight)
    .mul(cloudLight(T,T.positionWorld.xz,clock,daylight));
  // 与地面/草/近冠共用一条曲线：远冠若比脚下地面更饱和，就会在天边读成深色幽灵。
  const air = distanceHaze(T.positionWorld.distance(T.cameraPosition));
  mat.fragmentNode = T.Fn(() => {
    const uv = T.uv().div(atlasGrid);
    const pixel = T.texture(views,tileUV.div(atlasGrid).add(uv));
    // .07 keeps lacy crowns whose filtered mip averages ~0.1 alive at the horizon; a .24
    // cut would let them pop out tree by tree as they recede.
    pixel.a.lessThan(.07).discard();
    return T.vec4(T.mix(pixel.rgb.mul(tint),T.uniform(horizon),air),1);
  })();
  return {geometry, material: mat, clock};
}
