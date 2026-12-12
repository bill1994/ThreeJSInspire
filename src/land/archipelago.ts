import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYER } from '../render-layers';
import { buffers, generate, GRASS_TILE, MASK_SIDE, type Job, type Packet } from './archipelago-data';
import { footprintPeak, gridCol, gridRow, islandAtCell, meshHeight, ORIGIN_Z, PITCH, shore, surface, type IslandSpec } from './archipelago-layout';
import { smooth } from './terrain';
import { attachWetSand } from '../sea/shore-wave';
import { fieldGeometry } from './field-cover';
import { coastalTreeGeometry, coastalTreePose, coastalTreeBatch } from './coastal-tree';
import {lighthouseKit} from './lighthouse';
import {boathouseGeometry, HOUSE_WIDTH, HOUSE_DEPTH} from './boathouse';
import { surfaceEffect } from '../surface-interaction';
import {atmosphere,cloudLight} from '../archipelago-light';
import { coastEffects, hazeCoastalMaterial } from '../coastal-atmosphere';
import { loadOakLibrary, oakBillboard, oakVariant, oakCoverage, oakLodMask } from './baked-trees';
import { plantIsland, type IslandTree } from './vegetation';
import type { Point } from './airflow';

const LAND_LIMIT = 40, TILE_LIMIT = 128, PRELOAD = 2350;
type IslandPacket = Extract<Packet, {kind:'island'}>;
type InstancedTreeMesh = THREE.Mesh<THREE.InstancedBufferGeometry>;
type Resident = {
  spec: IslandSpec; data: IslandPacket; root: THREE.Group; reflection: THREE.Group;
  beacon?: ReturnType<Awaited<ReturnType<typeof lighthouseKit>>['create']>;
  proxyTrees: InstancedTreeMesh; farTrees: InstancedTreeMesh;
  farTransforms: THREE.InstancedInterleavedBuffer; proxyTransforms: THREE.InstancedInterleavedBuffer;
  coverage?: THREE.InstancedBufferAttribute; bytes: number;
};
function geometry(data: IslandPacket['full']) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(data.normal, 3));
  g.setAttribute('color', new THREE.BufferAttribute(data.color, 3, true));
  g.setIndex(new THREE.BufferAttribute(data.index, 1));
  g.computeBoundingSphere();
  return g;
}

function originalTreeGeometry(painted: boolean) {
  const canopies = painted
    ? [[0,12.6,0,5.0,4.4,5.0],[-2.7,9.2,1.5,5.0,3.8,4.8],[3.2,9.6,-1.2,4.8,3.8,4.9]]
    : [[0,11,0,7,5.6,6.6]];
  const canopyParts = canopies.map(([x,y,z,w,h,d])=>{
    const lobe = new THREE.IcosahedronGeometry(1,0);
    if (painted) lobe.setAttribute('normal',lobe.getAttribute('position').clone());
    return lobe.scale(w,h,d).translate(x,y,z);
  });
  const stem = new THREE.CylinderGeometry(0.7,1.15,8,5,1,true).toNonIndexed().translate(0,4,0);
  for (const part of [...canopyParts,stem]) {
    const tint = part===stem ? '#77583d' : '#63865b';
    const colors = new Float32Array(part.attributes.position.count*3), color = new THREE.Color(tint);
    for (let i=0; i<colors.length; i+=3) color.toArray(colors,i);
    part.setAttribute('color',new THREE.BufferAttribute(colors,3));
  }
  const crown = mergeGeometries([...canopyParts,stem]);
  // The planar reflection only needs one crown mass per tree.
  const reflectionCrown = painted ? mergeGeometries([canopyParts[0],stem]) : crown;
  canopyParts.forEach(part=>part.dispose()); stem.dispose();
  return { crown, reflectionCrown };
}

export async function mountArchipelago(scene: THREE.Scene, seed: number, fixed: boolean, start = {x:0,z:0}, meadow = true, fieldSun?: THREE.Vector3, treeLook: 'original' | 'coastal' | 'baked' = 'original', fadeLod = true, coastSun = fieldSun) {
  const coastal = treeLook !== 'original';
  const oaks = treeLook === 'baked' ? await loadOakLibrary() : null;
  const {MeshLambertNodeMaterial} = await import('three/webgpu');
  const T = await import('three/tsl');
  const fill = T.uniform(new THREE.Color()), haze = T.uniform(new THREE.Color());
  const seaAir = coastEffects.haze && coastSun ? {sun:coastSun, warm:new THREE.Color(), away:haze.value} : null;
  const air = T.smoothstep(100, 1600, T.positionWorld.distance(T.cameraPosition)).mul(0.32);
  const ambient = T.diffuseColor.rgb.mul(fill).add(haze.mul(air));
  const ground = new MeshLambertNodeMaterial({vertexColors:true, fog:false});
  const leaves = new MeshLambertNodeMaterial({fog:false}), bark = new MeshLambertNodeMaterial({color:'#77583d', fog:false});
  const distant = new MeshLambertNodeMaterial({vertexColors:true, fog:false});
  for (const mat of [ground, leaves, bark, distant]) Object.assign(mat, {emissiveNode:ambient});
  const reflectedGround = ground.clone(), reflectedTrees = distant.clone();
  const applyTreeInstance = T.Fn(() => {
    const transform = T.mat4(
      T.attribute('treeMatrix0', 'vec4'),
      T.attribute('treeMatrix1', 'vec4'),
      T.attribute('treeMatrix2', 'vec4'),
      T.attribute('treeMatrix3', 'vec4'),
    );
    const p = T.positionLocal;
    p.assign(transform.mul(T.vec4(p, 1)).xyz);
    T.normalLocal.assign(T.transformNormal(T.normalLocal, transform));
    return p;
  });
  reflectedTrees.positionNode = applyTreeInstance();
  const reflectOpacity = T.smoothstep(420, 625, T.positionWorld.xz.distance(T.cameraPosition.xz)).oneMinus().mul(0.43);
  for (const mat of [reflectedGround, reflectedTrees]) { mat.transparent = true; mat.opacityNode = reflectOpacity; }
  const fade = !!oaks && fadeLod;
  const billboard = oaks ? oakBillboard(oaks.views,haze.value,fieldSun,fade) : null;
  const { crown, reflectionCrown } = billboard
    ? {crown:billboard.geometry, reflectionCrown:coastalTreeGeometry('reflection')}
    : coastal
    ? {crown: coastalTreeGeometry('far'), reflectionCrown: coastalTreeGeometry('reflection')}
    : originalTreeGeometry(!!fieldSun);
  if (!crown.boundingSphere) crown.computeBoundingSphere();
  if (!reflectionCrown.boundingSphere) reflectionCrown.computeBoundingSphere();
  const group = new THREE.Group(), reflections = new THREE.Group();
  group.name = 'archipelago'; group.userData.separateLandReflection = true;
  scene.add(group);
  const fixture = [[0,0],[1,0],[-1,-1],[0,-2]].map(([i,j]) => islandAtCell(seed, i, j));
  const fixedIds = new Set(fixture.map(s => s.id));
  let cachedCol = Infinity, cachedRow = Infinity, cached: IslandSpec;
  function owner(x: number, z: number) {
    const col = gridCol(x), row = gridRow(z);
    if (col !== cachedCol || row !== cachedRow) {
      cachedCol = col; cachedRow = row; cached = islandAtCell(seed, col, row);
    }
    return !fixed || fixedIds.has(cached.id) ? cached : null;
  }
  const ocean = {height:-14, distance:-1000, normal:[0,1,0], wet:0, grass:0, woods:0, sand:0};
  function heightAt(x: number, z: number) {
    const s = owner(x, z);
    return s ? meshHeight(s, x, z) : -14;
  }
  const nearTrees: IslandTree[] = [];
  const flora = await plantIsland(group, {sample(x,z) {
    const s = owner(x, z);
    return s ? surface(s, x, z) : ocean;
  }}, nearTrees, seed, bark, leaves, ground, true, meadow, fieldSun ? {sun:fieldSun,horizon:haze.value} : undefined, distant);
  if (coastal && fieldSun) {
    const facing = T.normalWorldGeometry.dot(T.uniform(fieldSun));
    const lightBand = T.smoothstep(.05, .34, facing);
    const sunlit = T.mix(T.vec3(.57,.79,.87), T.vec3(1.12,1.03,.91), lightBand);
    const daylight = T.smoothstep(-.13,.23,T.uniform(fieldSun).y);
    const pigment = T.vertexColor().rgb.mul(sunlit).mul(T.mix(T.vec3(.1,.16,.31),T.vec3(1,1,1),daylight));
    distant.outputNode = T.vec4(T.mix(pigment,haze,air),1);
  }
  // On large islands the grid can span 27 m per cell. Evaluate the 11 m
  // footprint on the existing ground triangles so it also follows painted slopes.
  const shoreClock = attachWetSand(T, ground);
  const towers=await lighthouseKit();
  const harbourGround = ground.clone();
  Object.assign(harbourGround, {emissiveNode: ambient});
  const siteFrame = T.reference('userData.harbourFrame', 'vec4', null);
  const delta = T.positionWorld.xz.sub(siteFrame.xy);
  const local = T.varying(T.vec2(delta.x.mul(siteFrame.z).sub(delta.y.mul(siteFrame.w)),
    delta.x.mul(siteFrame.w).add(delta.y.mul(siteFrame.z))));
  const edge = local.abs().sub(T.vec2(HOUSE_WIDTH / 2, HOUSE_DEPTH / 2)).max(0).length();
  const contact = T.smoothstep(0, 2.4, edge).oneMinus()
    .mul(T.smoothstep(0, .35, T.positionWorld.y)).mul(.42);
  const soil = (ground.outputNode ?? T.output) as ReturnType<typeof T.vec4>;
  harbourGround.outputNode = T.vec4(soil.rgb.mul(contact.oneMinus()), soil.a);
  const harbourNear=boathouseGeometry(true),harbourFar=boathouseGeometry(false);
  const harbourPaint = new MeshLambertNodeMaterial({vertexColors:true});
  const shadowClock=T.uniform(0);
  const flyby=T.uniform(new THREE.Vector3());
  if (coastal && fieldSun && atmosphere.enabled) {
    const shade=cloudLight(T,T.positionWorld.xz,shadowClock,T.smoothstep(-.13,.22,T.uniform(fieldSun).y));
    if(distant.outputNode)distant.outputNode=T.vec4((distant.outputNode as ReturnType<typeof T.vec4>).rgb.mul(shade),1);
  }
  const treeCapacity = 128;
  const nearMaterial = distant.clone();
  nearMaterial.positionNode = bark.positionNode;
  distant.positionNode = applyTreeInstance();
  if (oaks) {
    if (surfaceEffect('trees') && nearMaterial.outputNode) {
      const delta=T.positionWorld.sub(flyby);
      const close=T.smoothstep(3,15,delta.xz.length()).oneMinus()
        .mul(T.smoothstep(2,11,delta.y.abs()).oneMinus());
      const leavesOnly=T.smoothstep(.16,.7,T.attribute('bend','float'));
      const underside=close.mul(leavesOnly).mul(T.smoothstep(.05,.5,T.normalWorldGeometry.y));
      const shaded=nearMaterial.outputNode as ReturnType<typeof T.vec4>;
      nearMaterial.outputNode=T.vec4(shaded.rgb.mul(underside.mul(.33).add(1)),shaded.a);
    }
    nearMaterial.alphaMap = oaks.mask;
    nearMaterial.alphaTest = .32;
    nearMaterial.side = THREE.DoubleSide;
    if (fade) nearMaterial.maskNode = oakLodMask();
  }
  if (seaAir) {
    // Finish each visible material after the paint, wet sand and LOD shaders are in place.
    // Water already applies the eye-to-surface haze to the planar reflection.
    for (const mat of [ground, harbourGround, harbourPaint, leaves, bark, distant, nearMaterial,
      billboard?.material, flora.strokes, flora.grassMaterial, towers.masonry, towers.glass]) {
      if (mat) hazeCoastalMaterial(T, mat, seaAir);
    }
  }
  const nearCoverage = fade ? oaks!.near.map(g => oakCoverage(g,treeCapacity)) : [];
  const batches = oaks ? oaks.near.map(g => coastalTreeBatch(treeCapacity, nearMaterial, g))
    : [coastal ? coastalTreeBatch(treeCapacity, nearMaterial) : flora.nearTreeBatch(treeCapacity)];
  const treePreview = new THREE.Group();
  treePreview.add(...batches.map(batch => batch.root));
  group.add(treePreview);
  const nearByVariant = batches.map(() => [] as IslandTree[]);
  const atlasSide = MASK_SIDE * 3, pixels = new Uint8Array(atlasSide ** 2 * 2);
  const texture = new THREE.DataTexture(pixels, atlasSide, atlasSide, THREE.RGFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true;
  const coast = {texture, x:0, z:0, span:3 * PITCH, origin:new THREE.Vector2(), clock:shoreClock};
  const land = new Map<string, Resident>(), tiles = new Map<string, () => void>();
  let preloading = true;
  const stats = {worker:'active', resident:0, fieldTufts:0, tiles:0, pending:0, outstanding:0, loaded:0, evicted:0, stale:0,
    failures:0, lastError:'', exhausted:0, deferred:0, retries:0, peakTransfer:0, residentPacketBytes:0,
    maxResident:0, reflectionIslands:0, reflectionTriangles:0, missingNear:0, peakMissingNear:0};
  let atlasCol = Infinity, atlasRow = Infinity, dirty = true;
  function refreshAtlas(x: number, z: number) {
    const col = gridCol(x), row = gridRow(z);
    if (!dirty && col === atlasCol && row === atlasRow) return;
    atlasCol = col; atlasRow = row; dirty = false;
    pixels.fill(0);
    coast.origin.set((col - 1.5) * PITCH, (row - 1.5) * PITCH + ORIGIN_Z);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      const cx = col + i - 1, cz = row + j - 1, spec = islandAtCell(seed, cx, cz), chunk = land.get(spec.id);
      if (!chunk) continue;
      const stride = spec.kind === 'large' ? MASK_SIDE * 2 : MASK_SIDE;
      for (let k = 0; k < MASK_SIDE; k++) {
        const start = ((cz - spec.row) * MASK_SIDE + k) * stride + (cx - spec.col) * MASK_SIDE;
        let dst=2*((j*MASK_SIDE+k)*atlasSide+i*MASK_SIDE);
        for(let n=0;n<MASK_SIDE;n++){
          pixels[dst++]=chunk.data.mask[start+n];
          pixels[dst++]=chunk.data.depth[start+n];
        }
      }
    }
    texture.needsUpdate = true;
  }
  const boundsTempMatrix = new THREE.Matrix4(), boundsTempSphere = new THREE.Sphere();
  function createInstancedTreeGeometry(base: THREE.BufferGeometry, count: number, dynamic: boolean, withParams: boolean) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setIndex(base.index);
    for (const [key, attr] of Object.entries(base.attributes)) geo.setAttribute(key, attr);
    const alloc = Math.max(1, count);
    const transforms = new THREE.InstancedInterleavedBuffer(new Float32Array(alloc * 16), 16);
    if (dynamic) transforms.setUsage(THREE.DynamicDrawUsage);
    for (let col = 0; col < 4; col++) {
      geo.setAttribute('treeMatrix' + col, new THREE.InterleavedBufferAttribute(transforms, 4, col * 4));
    }
    const params = withParams ? new THREE.InstancedBufferAttribute(new Float32Array(alloc * 3), 3) : undefined;
    if (params) geo.setAttribute('treeParams', params);
    geo.instanceCount = count;
    return { geometry: geo, transforms, params };
  }
  function instancedBounds(base: THREE.Sphere, matrices: Float32Array, count: number) {
    const bounds = new THREE.Sphere().makeEmpty();
    for (let i = 0; i < count; i++) {
      boundsTempMatrix.fromArray(matrices, i * 16);
      bounds.union(boundsTempSphere.copy(base).applyMatrix4(boundsTempMatrix));
    }
    return bounds;
  }
  function disposeInstancedTree(mesh: InstancedTreeMesh, base: THREE.BufferGeometry) {
    // Detach shared base attributes before dispose() so Three's Geometries.onDispose
    // only frees per-island instanced buffers and never deletes shared crown attributes.
    mesh.geometry.setIndex(null);
    for (const key of Object.keys(base.attributes)) mesh.geometry.deleteAttribute(key);
    mesh.geometry.dispose();
    (mesh as THREE.EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
  }
  function attach(job: Job, data: Packet) {
    const bytes = buffers(data).reduce((n,b) => n+b.byteLength, 0);
    stats.peakTransfer = Math.max(stats.peakTransfer, bytes);
    if (data.kind === 'grass') {
      const [i,j] = job.tile!;
      tiles.set(job.key, flora.addGrass((i+0.5)*GRASS_TILE, (j+0.5)*GRASS_TILE, data.matrices));
      return;
    }
    const root = new THREE.Group(), reflection = new THREE.Group();
    const count = data.trees.length;
    const farBuilt = createInstancedTreeGeometry(crown, count, true, !!billboard);
    const proxyBuilt = createInstancedTreeGeometry(reflectionCrown, count, false, false);
    const coverage = fade ? oakCoverage(farBuilt.geometry, Math.max(1, count)) : undefined;
    const farTrees: InstancedTreeMesh = new THREE.Mesh(farBuilt.geometry, billboard?.material ?? distant);
    // Billboards are a perspective-sprite layer: they belong in front of the background
    // cloud shells and behind the volume clouds. Both of those are layer facts, not depth
    // facts - see src/render-layers.ts. The volume cloud pass opts out of depth and clips
    // its integration against whatever scene depth was written *before* it drew, so this
    // slot has to draw first for that clip to see the trees. The rebasing below only
    // orders batches against each other; they all share this same slot, so it never
    // decides the tree-vs-cloud order.
    farTrees.renderOrder = LAYER.FAR_TREE;
    farTrees.visible = count > 0;
    if (fade && !preloading) farTrees.userData.oakResidentSince = billboard!.clock.value;
    const proxyTrees: InstancedTreeMesh = new THREE.Mesh(proxyBuilt.geometry, reflectedTrees);
    proxyTrees.visible = count > 0;
    const pose = new THREE.Object3D();
    const farArray = farBuilt.transforms.array as Float32Array;
    const proxyArray = proxyBuilt.transforms.array as Float32Array;
    data.trees.forEach(({x,y,z,size}, i) => {
      if (coastal) coastalTreePose(pose, data.trees[i]);
      else {
        pose.position.set(x,y,z); pose.scale.setScalar(size);
        pose.rotation.y = i*2.4; pose.updateMatrix();
      }
      if (farBuilt.params) farBuilt.params.setXYZ(i, size, pose.rotation.y, oakVariant(data.trees[i]));
      pose.matrix.toArray(farArray, i * 16);
      pose.matrix.toArray(proxyArray, i * 16);
    });
    // Rebase the batch onto the island's own crown centre. three derives a transparent
    // object's sort key from its world position; with every batch sitting at the origin
    // those keys collapse to a single value and their order against other transparent
    // bodies is arbitrary. Moving the batch and subtracting the offset from each instance
    // keeps world-space geometry identical while giving the batch a real distance.
    // `localMatrices` is kept because showProxy rewrites instances whenever a tree enters
    // or leaves the near set - it must write local matrices, never the world-space ones
    // still held by proxyTrees (those feed the planar reflection).
    if (billboard && count > 0) {
      const worldBounds = instancedBounds(crown.boundingSphere!, proxyArray, count);
      const centre = worldBounds.center.clone();
      for (let i = 0; i < count; i++) {
        farArray[i * 16 + 12] -= centre.x;
        farArray[i * 16 + 13] -= centre.y;
        farArray[i * 16 + 14] -= centre.z;
      }
      const local = new Float32Array(farArray);
      farTrees.position.copy(centre);
      farTrees.userData.localMatrices = local;
      farTrees.userData.batchCentre = centre;
      // Recompute after the rebase: the old centre was measured in the old frame, and
      // reusing it would push the world culling sphere out by 2c.
      farBuilt.geometry.boundingSphere = instancedBounds(crown.boundingSphere!, local, count);
    } else {
      farBuilt.geometry.boundingSphere = instancedBounds(crown.boundingSphere!, farArray, count);
    }
    proxyBuilt.geometry.boundingSphere = instancedBounds(reflectionCrown.boundingSphere!, proxyArray, count);
    farBuilt.transforms.needsUpdate = true;
    proxyBuilt.transforms.needsUpdate = true;
    if (farBuilt.params) farBuilt.params.needsUpdate = true;
    reflection.add(new THREE.Mesh(geometry(data.proxy), reflectedGround), proxyTrees);
    const floor = new THREE.Mesh(geometry(data.full), ground);
    root.add(floor, farTrees);
    if (data.cover && flora.strokes) root.add(new THREE.Mesh(fieldGeometry(data.cover),flora.strokes));
    const beacon=atmosphere.enabled && data.lighthouse?towers.create(data.lighthouse):undefined;
    if(beacon && data.lighthouse) {
      root.add(beacon.root);
      const mirror=new THREE.Group();
      mirror.position.copy(beacon.root.position);
      mirror.rotation.copy(beacon.root.rotation);
      mirror.add(new THREE.Mesh(towers.geometry,reflectedGround));
      reflection.add(mirror);
    }
    if(atmosphere.enabled && data.harbour){
      const site=data.harbour;
      if (surfaceEffect('harbour')) {
        floor.userData.harbourFrame = new THREE.Vector4(site.x, site.z, Math.cos(site.yaw), Math.sin(site.yaw));
        floor.material = harbourGround;
      }
      const marker=new THREE.LOD();
      marker.name='bay-boathouse';
      marker.position.set(site.x,site.y,site.z);marker.rotation.y=site.yaw;
      marker.addLevel(new THREE.Mesh(harbourNear,harbourPaint),0);
      marker.addLevel(new THREE.Mesh(harbourFar,harbourPaint),160,.15);
      root.add(marker);
      const reflected=new THREE.Group();
      reflected.position.copy(marker.position);reflected.rotation.copy(marker.rotation);
      reflected.add(new THREE.Mesh(harbourFar,reflectedGround));reflection.add(reflected);
    }
    group.add(root); reflections.add(reflection);
    land.set(job.key,{spec:job.spec,data,root,reflection,proxyTrees,farTrees,farTransforms:farBuilt.transforms,proxyTransforms:proxyBuilt.transforms,coverage,bytes,beacon});
    stats.fieldTufts += (data.cover?.anchors.length ?? 0)/3;
    stats.loaded++; stats.residentPacketBytes += bytes; dirty = true;
  }

  function evict(key: string, chunk: Resident) {
    disposeInstancedTree(chunk.farTrees, crown);
    disposeInstancedTree(chunk.proxyTrees, reflectionCrown);
    for (const root of [chunk.root, chunk.reflection]) {
      root.removeFromParent();
      for (const child of root.children) {
        if (child instanceof THREE.Mesh && child !== chunk.farTrees && child !== chunk.proxyTrees && !(child instanceof THREE.InstancedMesh)) {
          child.geometry.dispose();
        }
      }
      root.traverse(child => { if (child instanceof THREE.InstancedMesh) child.dispose(); });
    }
    stats.fieldTufts -= (chunk.data.cover?.anchors.length ?? 0)/3;
    land.delete(key); stats.evicted++; stats.residentPacketBytes -= chunk.bytes; dirty = true;
  }
  let wanted = new Map<string, Job>(), queue: Job[] = [];
  const attempts = new Map<string, number>();
  let active: Job | undefined, reply: {packet?:Packet; error?:string} | undefined;
  let worker: Worker | undefined;
  function failedWorker(message: string) {
    worker?.terminate(); worker = undefined; stats.worker = 'fallback'; stats.lastError = message;
    if (active) reply = {error:message};
  }
  try {
    worker = new Worker(new URL('./archipelago.worker.ts', import.meta.url), {type:'module'});
    worker.onmessage = e => {reply = e.data;};
    worker.onerror = e => { e.preventDefault(); failedWorker(e.message); };
    worker.onmessageerror = () => failedWorker('Invalid worker response');
  } catch(e) { failedWorker(String(e)); }
  function pump() {
    if (reply && active) {
      const {packet,error} = reply, job = active;
      active = reply = undefined;
      if (!wanted.has(job.key)) stats.stale++;
      else if (packet) attach(job, packet);
      else {
        stats.failures++; stats.lastError = error ?? 'Empty response';
        const n = (attempts.get(job.key) ?? 0) + 1; attempts.set(job.key,n);
        if (n < 2) { queue.push(job); stats.retries++; } else stats.exhausted++;
      }
    }
    if (!active && queue.length) {
      const job = active = queue.shift()!;
      if (worker) {
        try { worker.postMessage(job); } catch(e) { failedWorker(String(e)); }
      } else setTimeout(() => {
        try { reply = {packet:generate(job)}; }
        catch(e) { reply = {error:String(e)}; }
      }, 0);
    }
    stats.outstanding = active ? 1 : 0; stats.pending = queue.length + stats.outstanding;
    stats.resident = land.size; stats.tiles = tiles.size; stats.maxResident = Math.max(stats.maxResident, land.size);
  }
  const gap = (s: IslandSpec, x: number, z: number) => Math.hypot(x-s.x,z-s.z)-s.radius;
  let lastX = Infinity, lastZ = Infinity;
  function plan(x: number, z: number) {
    lastX = x; lastZ = z;
    const specs = new Map<string,IslandSpec>(), col = gridCol(x), row = gridRow(z);
    if (fixed) fixture.forEach(s => specs.set(s.id,s));
    else for (let j = row-4; j <= row+4; j++) for (let i = col-4; i <= col+4; i++) {
      const s = islandAtCell(seed,i,j);
      if (gap(s,x,z) <= PRELOAD) specs.set(s.id,s);
    }
    const ranked = [...specs.values()].sort((a,b) => gap(a,x,z)-gap(b,x,z));
    const jobs = ranked.slice(0, LAND_LIMIT).map(spec => ({key:spec.id,spec,painted:!!fieldSun,priority:gap(spec,x,z)-400} as Job & {priority:number}));
    const grassJobs: typeof jobs = [];
    const tx = Math.floor(x/GRASS_TILE), tz = Math.floor(z/GRASS_TILE);
    for (let j = tz-6; j <= tz+6; j++) for (let i = tx-6; i <= tx+6; i++) {
      const px = (i+0.5)*GRASS_TILE, pz = (j+0.5)*GRASS_TILE, dist = Math.hypot(px-x,pz-z);
      if (dist > 190) continue;
      const spec = owner(px,pz);
      if (spec && shore(spec,px,pz) > -8) grassJobs.push({key:'g'+i+','+j,spec,tile:[i,j],priority:dist});
    }
    grassJobs.sort((a,b)=>a.priority-b.priority);
    stats.deferred += Math.max(0, ranked.length-LAND_LIMIT) + Math.max(0, grassJobs.length-TILE_LIMIT);
    jobs.push(...grassJobs.slice(0,TILE_LIMIT)); jobs.sort((a,b)=>a.priority-b.priority);
    wanted = new Map(jobs.map(j=>[j.key,j]));
    for (const [key,chunk] of land) if (!wanted.has(key)) evict(key,chunk);
    for (const [key,release] of tiles) if (!wanted.has(key)) {release(); tiles.delete(key);}
    for (const key of attempts.keys()) if (!wanted.has(key)) attempts.delete(key);
    queue = jobs.filter(j=>!land.has(j.key) && !tiles.has(j.key) && active?.key !== j.key && (attempts.get(j.key) ?? 0)<2);
  }
  type Entry = {tree: IslandTree; chunk: Resident; index: number; distance: number; progress: number; leaving: boolean};
  let selected = new Map<IslandTree,Entry>(), desired: Entry[] = [];
  let treeX = Infinity, treeZ = Infinity, landVersion = -1;
  const hidden = new THREE.Matrix4().makeScale(0,0,0), original = new THREE.Matrix4();
  const hiddenLocal = new THREE.Matrix4();
  if (billboard) hidden.setPosition(0,-100000,0);
  function showProxy(entry: Entry, visible: boolean) {
    const {chunk,index} = entry;
    const local = chunk.farTrees.userData.localMatrices as Float32Array | undefined;
    if (!visible) {
      // Hide in the batch's own frame: farTrees carries a position now, so the
      // world-space parking spot has to be pulled back through the batch offset.
      // All three axes, not just y — the batch centre moves x/z too, and an
      // instance parked at (0, -100000, 0) local still sits c.x/c.z off in world.
      hiddenLocal.copy(hidden);
      const centre = chunk.farTrees.userData.batchCentre as THREE.Vector3 | undefined;
      if (centre) {
        hiddenLocal.elements[12] -= centre.x;
        hiddenLocal.elements[13] -= centre.y;
        hiddenLocal.elements[14] -= centre.z;
      }
      hiddenLocal.toArray(chunk.farTransforms.array, index * 16);
    } else {
      if (local) original.fromArray(local, index * 16);
      else original.fromArray(chunk.proxyTransforms.array as Float32Array, index * 16);
      original.toArray(chunk.farTransforms.array, index * 16);
    }
    chunk.farTransforms.addUpdateRange(index * 16, 16);
    chunk.farTransforms.needsUpdate = true;
  }
  function setCoverage(attr: THREE.InstancedBufferAttribute, slot: number, progress: number) {
    const weight = Math.fround(progress * progress * (3 - 2 * progress));
    if (attr.getX(slot) === weight) return;
    attr.setX(slot,weight);
    attr.addUpdateRange(slot,1);
    attr.needsUpdate = true;
  }
  let previousTreeTime = 0;
  function updateTrees(eye: Point, time: number) {
    const step = Math.min(.1,Math.max(0,time-previousTreeTime)) / .55;
    previousTreeTime = time;
    let changed = false;
    const version = stats.loaded + stats.evicted;
    if (version !== landVersion || Math.hypot(eye.x-treeX,eye.z-treeZ)>12) {
      treeX = eye.x; treeZ = eye.z; landVersion = version;
      const candidates: Entry[] = [];
      for (const chunk of land.values()) {
        if (gap(chunk.spec,eye.x,eye.z)>240) continue;
        chunk.data.trees.forEach((tree,index)=>{
          const distance = Math.hypot(tree.x-eye.x,tree.z-eye.z);
          // Enter far enough out that the billboard-to-mesh swap happens while the crown is
          // still small on screen; the old 215 m entry made each swap a visible pop.
          if (distance < (selected.has(tree)?360:320)) candidates.push({tree,chunk,index,distance,progress:0,leaving:false});
        });
      }
      desired = candidates.sort((a,b)=>a.distance-b.distance).slice(0,treeCapacity);
      const wanted = new Set(desired.map(e=>e.tree));
      for (const [tree,e] of selected) {
        const resident = land.get(e.chunk.spec.id) === e.chunk;
        e.leaving = !wanted.has(tree);
        if (!resident || (e.leaving && !fade)) {
          if (resident) showProxy(e,true);
          selected.delete(tree);
          changed = true;
        } else if (e.leaving && e.progress === 1) {
          showProxy(e,true);
        }
      }
    }
    let added = 0;
    // Fill the whole pool in one update: a per-frame budget turned a single handover into
    // a queue of trees swapping in one after another.
    for (const e of desired) if (!selected.has(e.tree)) {
      if (selected.size === treeCapacity) break;
      selected.set(e.tree,e);
      if (!fade) showProxy(e,false);
      added++;
    }
    let moving = false;
    if (fade) for (const [tree,e] of selected) {
      if (!e.leaving && e.progress === 1) continue;
      e.progress = THREE.MathUtils.clamp(e.progress + (e.leaving ? -step : step),0,1);
      setCoverage(e.chunk.coverage!,e.index,e.progress);
      moving = true;
      if (e.progress === 1 && !e.leaving) showProxy(e,false);
      if (e.progress === 0 && e.leaving) {
        selected.delete(tree);
        changed = true;
      }
    }
    if (changed || added) {
      nearTrees.length = 0;
      for (const list of nearByVariant) list.length = 0;
      for (const tree of selected.keys()) {
        nearTrees.push(tree);
        nearByVariant[oaks ? oakVariant(tree) : 0].push(tree);
      }
      batches.forEach((batch,i) => batch.replace(nearByVariant[i]));
    }
    if (fade && (moving || changed || added)) nearByVariant.forEach((trees,variant) => {
      trees.forEach((tree,i) => setCoverage(nearCoverage[variant],i,selected.get(tree)!.progress));
    });
  }
  let warming = false;
  let warmupBeaconChunk: Resident | undefined;
  const warmupReflChunks = new Set<Resident>();
  function update(time: number, p: Point, eye: Point, high: boolean) {
    shadowClock.value=time;
    flyby.value.set(p.x,p.y,p.z);
    if (billboard) billboard.clock.value = time;
    if (Math.hypot(eye.x-lastX,eye.z-lastZ)>24) plan(eye.x,eye.z);
    pump(); refreshAtlas(eye.x,eye.z);
    if (!warming) updateTrees(eye,time);
    stats.reflectionIslands = stats.reflectionTriangles = 0;
    for (const chunk of land.values()) {
      const d = gap(chunk.spec,eye.x,eye.z);
      if(chunk.beacon) {
        chunk.beacon.beam.visible=(warming && chunk === warmupBeaconChunk) || (towers.night.value>.002 && d<850);
        chunk.beacon.beam.rotation.y=time*Math.PI/5;
      }
      chunk.reflection.visible = (warming && warmupReflChunks.has(chunk)) || d < 650;
      if (reflections.visible && chunk.reflection.visible) {
        stats.reflectionIslands++;
        stats.reflectionTriangles += chunk.data.proxy.index.length/3 + (reflectionCrown.index?.count ?? reflectionCrown.attributes.position.count)/3*chunk.data.trees.length;
      }
    }
    stats.missingNear = 0;
    for (const j of wanted.values()) if (!j.tile && gap(j.spec,eye.x,eye.z)<700 && !land.has(j.key)) stats.missingNear++;
    stats.peakMissingNear = Math.max(stats.peakMissingNear,stats.missingNear);
    flora.update(time,p,eye,high);
  }
  plan(start.x,start.z);
  do {
    pump();
    if (stats.pending) await new Promise(resolve=>setTimeout(resolve,1));
  } while (stats.pending);
  preloading = false;
  refreshAtlas(start.x,start.z);
  function setLight(el:number, horizon:readonly number[], warm:readonly number[] = horizon) {
    const day = smooth(-8,4,el), dusk = day*(1-smooth(10,48,el));
    towers.night.value=1-smooth(-6,3,el);
    fill.value.setRGB(.035+day*.19+dusk*.24,.065+day*.18+dusk*.12,.14+day*.15);
    haze.value.setRGB(horizon[0],horizon[1],horizon[2]);
    seaAir?.warm.setRGB(warm[0],warm[1],warm[2]);
    ground.color.setRGB(.54+.46*day,.70+.30*day,1);
    harbourGround.color.copy(ground.color);
    leaves.color.copy(ground.color); reflectedGround.color.copy(ground.color);
  }
  function stageWarmup() {
    const restoreGrass = flora.stageGrassWarmup();
    const restoreDebris = flora.stageDebrisWarmup();
    warming = true;
    const restores: Array<() => void> = [];
    const forceRender = (obj: THREE.Object3D) => {
      const prevVis = obj.visible;
      const prevCulled = obj.frustumCulled;
      obj.visible = true;
      obj.frustumCulled = false;
      restores.push(() => {
        obj.visible = prevVis;
        obj.frustumCulled = prevCulled;
      });
    };
    const warmReflection = (chunk: Resident) => {
      if (warmupReflChunks.has(chunk)) return;
      warmupReflChunks.add(chunk);
      const prevReflVis = chunk.reflection.visible;
      chunk.reflection.visible = true;
      restores.push(() => { chunk.reflection.visible = prevReflVis; });
      chunk.reflection.traverse(c => {
        if ((c as THREE.Mesh).isMesh && c.visible) forceRender(c);
      });
    };
    let warmedGround = false, warmedHarbourGround = false, warmedFarTrees = false;
    let warmedProxyTrees = false, warmedReflHarbour = false, warmedReflLighthouse = false;
    let warmedStrokes = false, warmedBoathouse = false, warmedLighthouse = false;
    for (const chunk of land.values()) {
      if (!warmedFarTrees && chunk.farTrees.visible) {
        forceRender(chunk.farTrees);
        warmedFarTrees = true;
      }
      if (!warmedProxyTrees && chunk.proxyTrees.visible) {
        warmReflection(chunk);
        warmedProxyTrees = true;
      }
      if (!warmedReflHarbour && chunk.data.harbour) {
        warmReflection(chunk);
        warmedReflHarbour = true;
      }
      if (!warmedReflLighthouse && chunk.data.lighthouse) {
        warmReflection(chunk);
        warmedReflLighthouse = true;
      }
      for (const child of chunk.root.children) {
        if (!warmedGround && child instanceof THREE.Mesh && child.material === ground) {
          forceRender(child);
          warmedGround = true;
        } else if (!warmedHarbourGround && child instanceof THREE.Mesh && child.material === harbourGround) {
          forceRender(child);
          warmedHarbourGround = true;
        } else if (!warmedStrokes && flora.strokes && child instanceof THREE.Mesh && child.material === flora.strokes) {
          forceRender(child);
          warmedStrokes = true;
        } else if (!warmedBoathouse && child instanceof THREE.LOD && child.name === 'bay-boathouse') {
          const prevAuto = child.autoUpdate;
          child.autoUpdate = false;
          restores.push(() => { child.autoUpdate = prevAuto; });
          forceRender(child);
          for (const level of child.levels) forceRender(level.object);
          warmedBoathouse = true;
        }
      }
      if (!warmedLighthouse && chunk.beacon) {
        warmupBeaconChunk = chunk;
        chunk.beacon.root.traverse(c => {
          if ((c as THREE.Mesh).isMesh) forceRender(c);
        });
        warmedLighthouse = true;
      }
    }
    const warmupMatrix = new THREE.Matrix4().makeTranslation(0, -10000, 0);
    treePreview.traverse(obj => {
      if (obj instanceof THREE.InstancedMesh && obj.count === 0) {
        const prevMatrix = new THREE.Matrix4();
        obj.getMatrixAt(0, prevMatrix);
        obj.setMatrixAt(0, warmupMatrix);
        obj.count = 1;
        obj.instanceMatrix.needsUpdate = true;
        restores.push(() => {
          obj.setMatrixAt(0, prevMatrix);
          obj.count = 0;
          obj.instanceMatrix.needsUpdate = true;
        });
      }
    });
    return () => {
      warming = false;
      warmupBeaconChunk = undefined;
      warmupReflChunks.clear();
      for (let i = restores.length - 1; i >= 0; i--) restores[i]();
      restoreDebris();
      restoreGrass();
    };
  }
  const peakHeight=(x:number,z:number,w:number,d:number)=>footprintPeak(seed,x,z,w,d,fixed?fixedIds:undefined);
  return {treePreview, heightAt, peakHeight, coast, reflections, stats, flora:flora.stats, stageGrassWarmup:flora.stageGrassWarmup, stageWarmup, update, setLight,
    setReflection(on:boolean){reflections.visible = on;},
    inventory:()=>[...land.values()].map(({spec,data})=>({id:spec.id,kind:spec.kind,x:spec.x,z:spec.z,
      harbour:data.harbour,lighthouse:data.lighthouse, waterways:data.waterways, trees:data.trees.length, triangles:data.full.index.length/3, peak:data.full.position[3*((32*65)+32)+1]}))};
}
