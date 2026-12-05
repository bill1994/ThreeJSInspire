import * as THREE from 'three';
import { LAYER } from '../render-layers';
import type { Vec3Like } from './story-math';

export interface FragmentMarkerHandle {
  setPosition(pos: Vec3Like): void;
  setVisible(visible: boolean): void;
  setNightFactor(night01: number): void;
  stageWarmup(): () => void;
  update(dt: number, planePos: Vec3Like, planeYaw: number): 'idle' | 'absorbing' | 'absorbed';
  startAbsorb(distanceM: number): void;
  dispose(): void;
}

/**
 * Stage 1 memory fragment marker: glowing core orb + warm vertical light beam.
 * Uses standard Three.js meshes (zero static WebGPU/TSL imports) and obeys LAYER rules.
 */
export function initFragmentMarker(scene: THREE.Scene): FragmentMarkerHandle {
  const group = new THREE.Group();
  group.name = 'story-fragment-marker';
  group.visible = false;

  const orbGeo = new THREE.OctahedronGeometry(2.2, 1);
  const orbMat = new THREE.MeshBasicMaterial({
    color: 0xffe4b8,
  });
  const orb = new THREE.Mesh(orbGeo, orbMat);
  orb.renderOrder = LAYER.SCENE;

  const haloGeo = new THREE.SphereGeometry(3.8, 12, 10);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffc978,
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.renderOrder = LAYER.OVERLAY;

  const beamGeo = new THREE.CylinderGeometry(0.9, 1.8, 180, 12, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffd796,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.renderOrder = LAYER.OVERLAY;

  group.add(orb, halo, beam);
  scene.add(group);

  let clock = 0;
  let nightFactor = 0;
  let logicalVisible = false;
  let warming = false;
  let absorbing = false;
  let absorbElapsed = 0;
  let absorbDuration = 0.25;
  let burstElapsed = -1;
  const absorbStartPos = new THREE.Vector3();
  const targetPos = new THREE.Vector3();

  return {
    setPosition(pos: Vec3Like): void {
      group.position.set(pos.x, pos.y, pos.z);
    },

    setVisible(visible: boolean): void {
      logicalVisible = visible;
      group.visible = warming || visible;
      if (!visible) {
        absorbing = false;
        burstElapsed = -1;
        group.scale.setScalar(1);
      }
    },

    stageWarmup(): () => void {
      const prevPos = group.position.clone();
      const prevCulled = [orb.frustumCulled, halo.frustumCulled, beam.frustumCulled] as const;
      warming = true;
      group.position.set(0, -10000, 0);
      group.visible = true;
      orb.frustumCulled = false;
      halo.frustumCulled = false;
      beam.frustumCulled = false;
      return () => {
        warming = false;
        group.position.copy(prevPos);
        orb.frustumCulled = prevCulled[0];
        halo.frustumCulled = prevCulled[1];
        beam.frustumCulled = prevCulled[2];
        group.visible = logicalVisible;
      };
    },

    setNightFactor(night01: number): void {
      nightFactor = Math.min(Math.max(night01, 0), 1);
      beamMat.opacity = 0.24 + nightFactor * 0.28;
      haloMat.opacity = 0.22 + nightFactor * 0.2;
    },

    startAbsorb(distanceM: number): void {
      if (absorbing || burstElapsed >= 0) return;
      absorbing = true;
      absorbElapsed = 0;
      absorbDuration = Math.min(0.3, Math.max(0.12, (distanceM / 30) * 0.3));
      absorbStartPos.copy(group.position);
      logicalVisible = true;
      group.visible = true;
    },

    update(dt: number, planePos: Vec3Like, planeYaw: number): 'idle' | 'absorbing' | 'absorbed' {
      clock += dt;
      orb.rotation.y = clock * 1.4;
      orb.rotation.x = Math.sin(clock * 1.1) * 0.25;
      halo.scale.setScalar(1 + Math.sin(clock * 3) * 0.08);

      if (burstElapsed >= 0) {
        burstElapsed += dt;
        const p = Math.min(burstElapsed / 0.1, 1);
        group.scale.setScalar(1 + p * 1.8);
        haloMat.opacity = (1 - p) * 0.7;
        if (burstElapsed >= 0.1) {
          burstElapsed = -1;
          logicalVisible = false;
          group.visible = warming;
          group.scale.setScalar(1);
          return 'absorbed';
        }
        return 'absorbing';
      }

      if (absorbing) {
        absorbElapsed += dt;
        const u = Math.min(absorbElapsed / absorbDuration, 1);
        const eased = u * u * (3 - 2 * u);
        // Aim 3 m ahead of aircraft nose (`-sin(yaw), -cos(yaw)`)
        targetPos.set(
          planePos.x - Math.sin(planeYaw) * 3,
          planePos.y,
          planePos.z - Math.cos(planeYaw) * 3,
        );
        group.position.lerpVectors(absorbStartPos, targetPos, eased);
        group.scale.setScalar(1 - eased * 0.5);
        if (u >= 1) {
          absorbing = false;
          burstElapsed = 0;
        }
        return 'absorbing';
      }

      return 'idle';
    },

    dispose(): void {
      group.removeFromParent();
      orbGeo.dispose();
      orbMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
    },
  };
}
