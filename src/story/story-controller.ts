import * as THREE from 'three';
import type { DebugTrackPatch } from '../sky-track';
import { initFragmentMarker, type FragmentMarkerHandle } from './fragment-marker';
import {
  collectModeForDistance,
  distance3D,
  projectToFrame,
  shouldRespawnFragment,
  spawnFragmentPos,
  type Vec3Like,
} from './story-math';
import { buildDawnTrackPatch, stepSkyClock, targetSkyForState } from './story-sky';
import {
  advanceCard,
  collectCurrentFragment,
  createStoryState,
  isHudTimeVisible,
  isHudVisible,
  isPaused,
  parseStoryQuery,
  setZoomedFragment,
  startRun,
  stepStoryTimer,
  toggleCollection,
  type StoryState,
} from './story-state';
import { initStoryUi, type StoryUiHandle } from './story-ui';

export interface StoryInitOptions {
  scene: THREE.Scene;
  search: string;
  groundHeight?: (x: number, z: number) => number;
  setSkyHours: (hours: number) => void;
  setSkyPatch: (patch: DebugTrackPatch | null) => void;
  setHudVisible: (visible: boolean) => void;
  setTimeControlVisible: (visible: boolean) => void;
}

export interface StoryPoseInput {
  x: number;
  y: number;
  z: number;
  yaw?: number;
}

export interface StoryControllerHandle {
  isPaused(): boolean;
  syncInitialSky(): void;
  stageMarkerWarmup(): () => void;
  stepPaused(dt: number): void;
  stepFlight(dt: number, plane: StoryPoseInput | undefined, camera: THREE.PerspectiveCamera): void;
  handleTap(): void;
  getSnapshot(): StoryState & { fragmentPos: Vec3Like | null };
  dispose(): void;
}

const _projVec = new THREE.Vector3();

export function initStory(opts: StoryInitOptions): StoryControllerHandle {
  const query = parseStoryQuery(opts.search);
  const seed = Math.floor(Date.now() % 1_000_000_000);
  let state = createStoryState(seed, query);

  let skyHours = targetSkyForState(state).hours;
  let dawnWeight = targetSkyForState(state).dawnWeight;
  let lastAppliedHours = -1;
  let lastAppliedDawn = -1;
  let fragmentPos: Vec3Like | null = null;
  let pendingCollection = false;
  let canTapCollect = false;
  let tapDistanceM = 30;
  let lastHudVisible: boolean | null = null;
  let lastTimeVisible: boolean | null = null;

  const marker: FragmentMarkerHandle = initFragmentMarker(opts.scene);
  const ui: StoryUiHandle = initStoryUi({
    onStartRun: () => {
      state = startRun(state);
      syncVisualState();
    },
    onAdvanceCard: () => {
      state = advanceCard(state);
      syncVisualState();
    },
    onToggleCollection: (open) => {
      state = toggleCollection(state, open);
      syncVisualState();
    },
    onZoomFragment: (id) => {
      state = setZoomedFragment(state, id);
      syncVisualState();
    },
  });

  const applySky = (dt: number, snap: boolean): void => {
    const target = targetSkyForState(state);
    if (snap) {
      skyHours = target.hours;
      dawnWeight = target.dawnWeight;
    } else {
      const rateDur = state.phase === 'transition' ? 0.5 : 15;
      skyHours = stepSkyClock(skyHours, target.hours, dt, rateDur);
      const dwStep = dt / Math.max(rateDur, 0.5);
      dawnWeight += Math.sign(target.dawnWeight - dawnWeight) * Math.min(Math.abs(target.dawnWeight - dawnWeight), dwStep * 2);
    }

    if (Math.abs(skyHours - lastAppliedHours) > 1e-4) {
      lastAppliedHours = skyHours;
      opts.setSkyHours(skyHours);
    }
    if (Math.abs(dawnWeight - lastAppliedDawn) > 1e-3 || (dawnWeight === 0 && lastAppliedDawn !== 0)) {
      lastAppliedDawn = dawnWeight;
      const elDeg = 65 * Math.sin((Math.PI * (skyHours - 6)) / 12);
      opts.setSkyPatch(buildDawnTrackPatch(elDeg, dawnWeight));
    }

    const nightFactor = skyHours >= 18.5 || skyHours <= 5.5 ? 1 : 0;
    marker.setNightFactor(nightFactor);
  };

  const syncVisualState = (): void => {
    ui.render(state);
    const hudVis = isHudVisible(state);
    if (hudVis !== lastHudVisible) {
      lastHudVisible = hudVis;
      opts.setHudVisible(hudVis);
    }
    const timeVis = isHudTimeVisible(state);
    if (timeVis !== lastTimeVisible) {
      lastTimeVisible = timeVis;
      opts.setTimeControlVisible(timeVis);
    }
    if (state.phase !== 'playing') {
      fragmentPos = null;
      pendingCollection = false;
      canTapCollect = false;
      marker.setVisible(false);
    }
  };

  syncVisualState();

  return {
    isPaused(): boolean {
      return isPaused(state);
    },

    syncInitialSky(): void {
      applySky(0, true);
    },

    stageMarkerWarmup(): () => void {
      return marker.stageWarmup();
    },

    stepPaused(dt: number): void {
      const prevPhase = state.phase;
      state = stepStoryTimer(state, dt);
      if (state.phase !== prevPhase || state.phase === 'intro' || state.phase === 'card' || state.phase === 'ending' || state.phase === 'act_title') {
        syncVisualState();
      }
      applySky(dt, state.phase === 'free_flight');
    },

    stepFlight(dt: number, plane: StoryPoseInput | undefined, camera: THREE.PerspectiveCamera): void {
      const prevPhase = state.phase;
      state = stepStoryTimer(state, dt);
      if (state.phase !== prevPhase) {
        syncVisualState();
      }
      applySky(dt, false);

      if (state.phase !== 'playing' || !plane) {
        ui.updateHudTarget(null, 0, 'none', false);
        return;
      }

      const yaw = plane.yaw ?? 0;
      if (!fragmentPos) {
        fragmentPos = spawnFragmentPos(plane, yaw, Math.random, opts.groundHeight, state.fastMode);
        marker.setPosition(fragmentPos);
        marker.setVisible(true);
      } else if (!pendingCollection && shouldRespawnFragment(plane, fragmentPos)) {
        fragmentPos = spawnFragmentPos(plane, yaw, Math.random, opts.groundHeight, state.fastMode);
        marker.setPosition(fragmentPos);
      }

      const animState = marker.update(dt, plane, yaw);
      if (animState === 'absorbed') {
        pendingCollection = false;
        canTapCollect = false;
        fragmentPos = null;
        state = collectCurrentFragment(state);
        syncVisualState();
        ui.updateHudTarget(null, 0, 'none', false);
        return;
      }

      const dist = distance3D(plane, fragmentPos);
      const mode = pendingCollection ? 'none' : collectModeForDistance(dist, false);
      if (mode === 'auto') {
        pendingCollection = true;
        canTapCollect = false;
        marker.startAbsorb(dist);
        ui.updateHudTarget(null, dist, 'none', false);
        return;
      }

      _projVec.set(fragmentPos.x, fragmentPos.y, fragmentPos.z).project(camera);
      const behind = _projVec.z > 1;
      const frame = ui.getFrameRect();
      const proj = projectToFrame(_projVec.x, _projVec.y, behind, frame.width, frame.height);
      canTapCollect = mode === 'tap' && proj.inFrame;
      tapDistanceM = dist;
      ui.updateHudTarget(proj, dist, mode, false);
    },

    handleTap(): void {
      if (state.collectionOpen) return;
      if (state.phase === 'intro' || state.phase === 'act_title' || state.phase === 'card' || state.phase === 'ending') {
        state = advanceCard(state);
        syncVisualState();
        return;
      }
      if (state.phase === 'playing' && fragmentPos && !pendingCollection && canTapCollect) {
        pendingCollection = true;
        canTapCollect = false;
        marker.startAbsorb(tapDistanceM);
      }
    },

    getSnapshot(): StoryState & { fragmentPos: Vec3Like | null } {
      return { ...state, fragmentPos };
    },

    dispose(): void {
      marker.dispose();
      ui.dispose();
    },
  };
}
