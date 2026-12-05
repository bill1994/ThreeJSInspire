import * as THREE from 'three';

export const OBJECT_REFLECTION = {
  highSize: 512,
  lowSize: 256,
  /** Capture ceiling, Hz. The mirror image is then blurred by the sea, so it does not need 60. */
  highHz: 20,
  lowHz: 15,
  /** Raymarch steps the clouds are allowed while painting this capture — see `setPuffReflectionSteps`. */
  mirrorSteps: 18,
} as const;

/** Future terrain opts in with root.userData.waterReflect = true. Never include
 * the water, background shell, post effects or the reflection itself. */
export function waterReflectables(scene: THREE.Scene): THREE.Object3D[] {
  const result: THREE.Object3D[] = [];
  const visit = (o: THREE.Object3D, selected: boolean) => {
    if (!o.visible || o.userData.separateLandReflection) return;
    const include = selected || o.name === 'porco_root' || o.name === 'puff-field' || o.userData.waterReflect === true;
    if ((o as THREE.Light).isLight || (include && (o as THREE.Mesh).isMesh && !o.name.startsWith('sea-r'))) result.push(o);
    for (const child of o.children) visit(child, include);
  };
  visit(scene,false);
  return result;
}

function isAttachedTo(node: THREE.Object3D, root: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = node;
  while (cur) {
    if (cur === root) return true;
    cur = cur.parent;
  }
  return false;
}

/** Reflection across y=0, with a standard projection so volume depth decoding
 * stays valid. Clipping belongs to the private capture scene instead. */
export function mirrorWaterCamera(source: THREE.PerspectiveCamera, target: THREE.PerspectiveCamera) {
  source.updateMatrixWorld();
  const position=source.getWorldPosition(new THREE.Vector3());
  const direction=source.getWorldDirection(new THREE.Vector3());
  const up=new THREE.Vector3(0,1,0).transformDirection(source.matrixWorld);
  position.y=-position.y; direction.y=-direction.y; up.y=-up.y;
  target.position.copy(position); target.up.copy(up); target.lookAt(position.clone().add(direction));
  target.near=source.near; target.far=source.far; target.coordinateSystem=source.coordinateSystem;
  target.projectionMatrix.copy(source.projectionMatrix);
  target.projectionMatrixInverse.copy(source.projectionMatrixInverse);
  target.updateMatrixWorld();
}

export async function initObjectReflection(renderer: any) {
  const { ClippingGroup }=await import('three/webgpu');
  const T=await import('three/tsl');
  const { uniform }=T;
  const target=new THREE.RenderTarget(1,1,{type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
  target.texture.name='sea_object_reflection';
  const capture=new THREE.Scene(), group=new ClippingGroup();
  group.clippingPlanes=[new THREE.Plane(new THREE.Vector3(0,1,0),0)];
  capture.add(group);
  const camera=new THREE.PerspectiveCamera(), matrix=uniform(new THREE.Matrix4()), enabled=uniform(0), strength=uniform(1), puffSoftness=uniform(1);
  const pairs=new Map<THREE.Object3D,THREE.Object3D>(), size=new THREE.Vector2(), clear=new THREE.Color();
  const puffMaterials=new Map<THREE.Object3D,THREE.Material>();
  let high=true, previous=-Infinity, captures=0;
  const previousEye=new THREE.Vector3(Infinity,0,0);
  /** Cloud raymarch cap owned by the puff factory; null until `setPuffReflectionSteps` wires it. */
  let mirrorSteps: { value: number } | null = null;
  return {
    texture:target.texture,matrix,enabled,strength,puffSoftness,
    attach(root: THREE.Group){group.add(root);previous=-Infinity;},
    get captures(){return captures;},
    get resolution(){return [target.width,target.height];},
    setQuality(value:boolean){if(high!==value)previous=-Infinity;high=value;},
    setEnabled(value:boolean){strength.value=value?1:0;if(value)previous=-Infinity;else enabled.value=0;},
    setPuffSoftness(value:boolean){puffSoftness.value=value?1:0;previous=-Infinity;},
    /**
     * The mirror re-marches every puff cloud into a 288x512 target that the sea then blurs and
     * tints, so it does not need the full integration the main view pays for. The uniform lives
     * in the puff graph (`createPuffVolumeFactory`), because the reflection material wraps a
     * clone of that graph's fragment node — a second graph here would be a second pipeline.
     * 64 means "no cap"; this drops it for the duration of the capture and restores it after.
     */
    setPuffReflectionSteps(cap: { value: number } | null){mirrorSteps=cap;},
    update(scene:THREE.Scene,view:THREE.PerspectiveCamera,time:number,force=false) {
      if(!renderer || strength.value===0 || view.position.y<=0.1){enabled.value=0;return;}
      const hz=high?OBJECT_REFLECTION.highHz:OBJECT_REFLECTION.lowHz;
      // Time only. The old `angleTo < .06` escape hatch was a positive feedback loop: a frame that
      // overran the interval also rotated further, so it always forced a capture, which cost the
      // next frame its interval too — the mirror redrew at 60 Hz exactly when the GPU could least
      // afford it (stage-1: 64/64 long frames carried dObjRefl=1). A camera teleport still
      // refreshes immediately; a dropped frame now simply waits for the next slot.
      if(!force && enabled.value && time>=previous && time-previous<1/hz-1e-6 && previousEye.distanceTo(view.position)<60) return;
      mirrorWaterCamera(view,camera);
      renderer.getDrawingBufferSize(size);
      const scale=Math.min(.5,(high?OBJECT_REFLECTION.highSize:OBJECT_REFLECTION.lowSize)/Math.max(size.x,size.y));
      target.setSize(Math.max(1,Math.round(size.x*scale)),Math.max(1,Math.round(size.y*scale)));
      scene.updateMatrixWorld();
      const objects=new Set(waterReflectables(scene));
      for(const [source,clone] of pairs){
        if(objects.has(source)) continue;
        if(isAttachedTo(source,scene)){
          clone.visible=false;
        }else{
          group.remove(clone);pairs.delete(source);puffMaterials.get(source)?.dispose();puffMaterials.delete(source);
        }
      }
      for(const source of objects) {
        let clone=pairs.get(source);
        if(!clone){clone=source.clone(false);clone.matrixAutoUpdate=false;clone.castShadow=false;group.add(clone);pairs.set(source,clone);}
        clone.visible=true;
        clone.matrix.copy(source.matrixWorld);clone.matrixWorldNeedsUpdate=true;clone.renderOrder=source.renderOrder;
        clone.frustumCulled=source.frustumCulled;
        if((source as THREE.Mesh).isMesh){
          const mesh=source as THREE.Mesh;
          (clone as THREE.Mesh).geometry=mesh.geometry;
          if(/^puff-\d+$/.test(source.name) && (mesh.material as any).fragmentNode){
            let material=puffMaterials.get(source);
            if(!material){
              const original=(mesh.material as any).fragmentNode;
              material=(mesh.material as THREE.Material).clone();
              // Separate material graph, shared density textures/uniforms. The
              // sky cloud remains opaque; only its water image is attenuated.
              (material as any).fragmentNode=T.Fn(()=>{
                const result=original.toVar();
                const range=T.length(T.positionWorld.sub(T.cameraPosition));
                const visibility=T.smoothstep(1000,1750,range).oneMinus().mul(0.38);
                return T.vec4(result.rgb,result.a.mul(T.mix(1,visibility,puffSoftness)));
              })();
              puffMaterials.set(source,material);
            }
            (clone as THREE.Mesh).material=material;
          }else (clone as THREE.Mesh).material=mesh.material;
        }
        if((source as THREE.Light).isLight){
          const light=source as THREE.Light, copy=clone as THREE.Light;
          copy.color.copy(light.color);copy.intensity=light.intensity;
          if((source as THREE.HemisphereLight).isHemisphereLight)(copy as THREE.HemisphereLight).groundColor.copy((source as THREE.HemisphereLight).groundColor);
          if((source as THREE.DirectionalLight).isDirectionalLight){
            (copy as THREE.DirectionalLight).target.position.copy((source as THREE.DirectionalLight).target.getWorldPosition(new THREE.Vector3()));
            (copy as THREE.DirectionalLight).target.updateMatrixWorld();
          }
        }
      }
      const oldTarget=renderer.getRenderTarget(), face=renderer.getActiveCubeFace(), mip=renderer.getActiveMipmapLevel();
      const mrt=renderer.getMRT(), auto=renderer.autoClear, alpha=renderer.getClearAlpha(), xr=renderer.xr.enabled;
      renderer.getClearColor(clear);
      const cap=mirrorSteps, capBefore=cap?cap.value:0;
      try {
        renderer.xr.enabled=false;renderer.autoClear=true;renderer.setMRT(null);renderer.setClearColor(0,0);renderer.setRenderTarget(target);
        // Cheap clouds for the mirror only: the uniform is read at submit time, so the value is
        // back to the full budget before the main view renders this frame.
        if(cap)cap.value=OBJECT_REFLECTION.mirrorSteps;
        renderer.render(capture,camera);
        matrix.value.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
        enabled.value=1;previous=time;captures++;previousEye.copy(view.position);
      } finally {
        if(cap)cap.value=capBefore;
        renderer.setRenderTarget(oldTarget,face,mip);renderer.setMRT(mrt);renderer.setClearColor(clear,alpha);renderer.autoClear=auto;renderer.xr.enabled=xr;
      }
    },
    dispose(){target.dispose();capture.clear();pairs.clear();for(const material of puffMaterials.values())material.dispose();puffMaterials.clear();},
  };
}
