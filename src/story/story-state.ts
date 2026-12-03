import {
  ACT_TITLE_DURATION_S,
  ENDING_CARDS,
  FRAGMENTS,
  INTRO_CARDS,
  cardDurationSeconds,
  getActTitle,
  type ActIndex,
  type FragmentDef,
} from './story-data';

export type StoryPhase =
  | 'entry'
  | 'intro'
  | 'act_title'
  | 'playing'
  | 'card'
  | 'transition'
  | 'ending'
  | 'free_flight';

export interface StoryQueryOptions {
  mode: 'story' | 'free';
  startFragIndex: number | null; // 0-based index (0..14) from ?frag=1..15
  clearCollection: boolean;
  fastMode: boolean;
}

export interface StoryState {
  phase: StoryPhase;
  runSeed: number;
  orderIds: readonly string[]; // length 15, shuffled intra-act
  cursor: number; // 0..15, next fragment to collect in orderIds
  introIndex: number; // 0..2
  endingIndex: number; // 0..3
  actTitleAct: ActIndex;
  pendingTransitionAct: ActIndex | null;
  cardFragmentId: string | null;
  cardActRank: number; // 1..5 inside the act
  cardRemainingS: number;
  cardDimS: number; // 0.5 s initial dim beat
  transitionRemainingS: number;
  transitionDurationS: number;
  collectionOpen: boolean;
  zoomedFragmentId: string | null;
  collectedIds: readonly string[];
  activeFlightSeconds: number;
  fastMode: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(items: readonly T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

export function buildShuffledOrder(seed: number): string[] {
  const rng = mulberry32(seed);
  const act1 = shuffleWithRng(FRAGMENTS.filter((f) => f.act === 1), rng);
  const act2 = shuffleWithRng(FRAGMENTS.filter((f) => f.act === 2), rng);
  const act3 = shuffleWithRng(FRAGMENTS.filter((f) => f.act === 3), rng);
  return [...act1, ...act2, ...act3].map((f) => f.id);
}

/**
 * Parse story-related URL parameters.
 * Any QA/debug scene flag (`?qa=frozen`, `?land=`, `?debug=`, `?pass=`) or `?mode=free`
 * automatically bypasses the story entry screen so existing visual calibration workflows
 * drop directly into free flight.
 */
export function parseStoryQuery(search: string): StoryQueryOptions {
  const params = new URLSearchParams(search);
  const qaBypass =
    params.get('mode') === 'free' ||
    params.get('qa') === 'frozen' ||
    params.has('land') ||
    params.has('debug') ||
    params.has('pass');

  const rawFrag = params.get('frag');
  let startFragIndex: number | null = null;
  if (rawFrag !== null && rawFrag !== 'new') {
    const n = Number(rawFrag);
    if (Number.isInteger(n) && n >= 1 && n <= FRAGMENTS.length) {
      startFragIndex = n - 1;
    }
  }

  return {
    mode: qaBypass && startFragIndex === null ? 'free' : 'story',
    startFragIndex,
    clearCollection: params.get('collect') === 'clear',
    fastMode: params.get('fast') === '1',
  };
}

export function createStoryState(seed: number, opts: Partial<StoryQueryOptions> = {}): StoryState {
  const orderIds = buildShuffledOrder(seed);
  const fastMode = Boolean(opts.fastMode);
  const transitionDurationS = fastMode ? 8 : 60;

  if (opts.mode === 'free') {
    return {
      phase: 'free_flight',
      runSeed: seed,
      orderIds,
      cursor: 0,
      introIndex: 0,
      endingIndex: 0,
      actTitleAct: 1,
      pendingTransitionAct: null,
      cardFragmentId: null,
      cardActRank: 0,
      cardRemainingS: 0,
      cardDimS: 0,
      transitionRemainingS: 0,
      transitionDurationS,
      collectionOpen: false,
      zoomedFragmentId: null,
      collectedIds: [],
      activeFlightSeconds: 0,
      fastMode,
    };
  }

  if (typeof opts.startFragIndex === 'number' && opts.startFragIndex >= 0 && opts.startFragIndex < 15) {
    const cursor = opts.startFragIndex;
    const collectedIds = opts.clearCollection ? [] : orderIds.slice(0, cursor);
    const act = actForCursor(cursor);
    return {
      phase: 'playing',
      runSeed: seed,
      orderIds,
      cursor,
      introIndex: INTRO_CARDS.length,
      endingIndex: 0,
      actTitleAct: act,
      pendingTransitionAct: null,
      cardFragmentId: null,
      cardActRank: 0,
      cardRemainingS: 0,
      cardDimS: 0,
      transitionRemainingS: 0,
      transitionDurationS,
      collectionOpen: false,
      zoomedFragmentId: null,
      collectedIds,
      activeFlightSeconds: 0,
      fastMode,
    };
  }

  return {
    phase: 'entry',
    runSeed: seed,
    orderIds,
    cursor: 0,
    introIndex: 0,
    endingIndex: 0,
    actTitleAct: 1,
    pendingTransitionAct: null,
    cardFragmentId: null,
    cardActRank: 0,
    cardRemainingS: 0,
    cardDimS: 0,
    transitionRemainingS: 0,
    transitionDurationS,
    collectionOpen: false,
    zoomedFragmentId: null,
    collectedIds: [],
    activeFlightSeconds: 0,
    fastMode,
  };
}

export function actForCursor(cursor: number): ActIndex {
  if (cursor < 5) return 1;
  if (cursor < 10) return 2;
  return 3;
}

export function currentFragment(state: StoryState): FragmentDef | null {
  if (state.phase !== 'playing') return null;
  const id = state.orderIds[state.cursor];
  if (!id) return null;
  return FRAGMENTS.find((f) => f.id === id) ?? null;
}

export function isPaused(state: StoryState): boolean {
  if (state.collectionOpen) return true;
  return state.phase !== 'playing' && state.phase !== 'transition' && state.phase !== 'free_flight';
}

export function isHudTimeVisible(state: StoryState): boolean {
  return state.phase === 'free_flight';
}

export function isHudVisible(state: StoryState): boolean {
  return state.phase === 'playing' || state.phase === 'transition' || state.phase === 'free_flight';
}

export function startRun(state: StoryState): StoryState {
  if (state.phase !== 'entry') return state;
  return {
    ...state,
    phase: 'intro',
    introIndex: 0,
    cardRemainingS: cardDurationSeconds(INTRO_CARDS[0]!),
    cardDimS: 0.5,
  };
}

export function collectCurrentFragment(state: StoryState): StoryState {
  if (state.phase !== 'playing') return state;
  const id = state.orderIds[state.cursor];
  const def = FRAGMENTS.find((f) => f.id === id);
  if (!id || !def) return state;

  const collectedIds = state.collectedIds.includes(id) ? state.collectedIds : [...state.collectedIds, id];
  const rank = (state.cursor % 5) + 1;
  return {
    ...state,
    phase: 'card',
    cursor: state.cursor + 1,
    cardFragmentId: id,
    cardActRank: rank,
    cardRemainingS: cardDurationSeconds(def.text),
    cardDimS: 0.5,
    collectedIds,
  };
}

export function advanceCard(state: StoryState): StoryState {
  if (state.phase === 'intro') {
    const nextIdx = state.introIndex + 1;
    if (nextIdx < INTRO_CARDS.length) {
      return {
        ...state,
        introIndex: nextIdx,
        cardRemainingS: cardDurationSeconds(INTRO_CARDS[nextIdx]!),
        cardDimS: 0,
      };
    }
    return {
      ...state,
      phase: 'act_title',
      actTitleAct: 1,
      pendingTransitionAct: null,
      cardRemainingS: ACT_TITLE_DURATION_S,
      cardDimS: 0,
    };
  }

  if (state.phase === 'act_title') {
    if (state.pendingTransitionAct !== null) {
      return {
        ...state,
        phase: 'transition',
        transitionRemainingS: state.transitionDurationS,
        cardRemainingS: 0,
      };
    }
    return {
      ...state,
      phase: 'playing',
      cardRemainingS: 0,
    };
  }

  if (state.phase === 'card') {
    if (state.cursor === 5 || state.cursor === 10) {
      const nextAct: ActIndex = state.cursor === 5 ? 2 : 3;
      return {
        ...state,
        phase: 'act_title',
        actTitleAct: nextAct,
        pendingTransitionAct: nextAct,
        cardFragmentId: null,
        cardActRank: 0,
        cardRemainingS: ACT_TITLE_DURATION_S,
        cardDimS: 0,
      };
    }
    if (state.cursor >= 15) {
      return {
        ...state,
        phase: 'ending',
        endingIndex: 0,
        cardFragmentId: null,
        cardActRank: 0,
        cardRemainingS: cardDurationSeconds(ENDING_CARDS[0]!),
        cardDimS: 0.5,
      };
    }
    return {
      ...state,
      phase: 'playing',
      cardFragmentId: null,
      cardActRank: 0,
      cardRemainingS: 0,
      cardDimS: 0,
    };
  }

  if (state.phase === 'ending') {
    const nextIdx = state.endingIndex + 1;
    if (nextIdx < ENDING_CARDS.length) {
      return {
        ...state,
        endingIndex: nextIdx,
        cardRemainingS: cardDurationSeconds(ENDING_CARDS[nextIdx]!),
        cardDimS: 0,
      };
    }
    return {
      ...state,
      phase: 'free_flight',
      cardRemainingS: 0,
      cardDimS: 0,
    };
  }

  return state;
}

export function stepStoryTimer(state: StoryState, dt: number): StoryState {
  if (!(dt > 0) || !Number.isFinite(dt)) return state;
  if (state.collectionOpen) return state;

  if (state.phase === 'intro' || state.phase === 'act_title' || state.phase === 'card' || state.phase === 'ending') {
    const dim = Math.max(0, state.cardDimS - dt);
    const rem = state.cardRemainingS - dt;
    if (rem <= 0) {
      return advanceCard({ ...state, cardDimS: dim, cardRemainingS: 0 });
    }
    return { ...state, cardDimS: dim, cardRemainingS: rem };
  }

  if (state.phase === 'transition') {
    const rem = state.transitionRemainingS - dt;
    const activeFlightSeconds = state.activeFlightSeconds + dt;
    if (rem <= 0) {
      return {
        ...state,
        phase: 'playing',
        pendingTransitionAct: null,
        transitionRemainingS: 0,
        activeFlightSeconds,
      };
    }
    return { ...state, transitionRemainingS: rem, activeFlightSeconds };
  }

  if (state.phase === 'playing') {
    return { ...state, activeFlightSeconds: state.activeFlightSeconds + dt };
  }

  return state;
}

export function toggleCollection(state: StoryState, forceOpen?: boolean): StoryState {
  if (state.phase !== 'playing' && state.phase !== 'transition' && state.phase !== 'free_flight') {
    if (!state.collectionOpen) return state;
  }
  const open = forceOpen ?? !state.collectionOpen;
  return {
    ...state,
    collectionOpen: open,
    zoomedFragmentId: open ? state.zoomedFragmentId : null,
  };
}

export function setZoomedFragment(state: StoryState, id: string | null): StoryState {
  if (!state.collectionOpen) return state;
  if (id !== null && !state.collectedIds.includes(id)) return state;
  return { ...state, zoomedFragmentId: id };
}

export interface CollectionGroup {
  act: ActIndex;
  heading: string;
  items: Array<{
    def: FragmentDef;
    collected: boolean;
  }>;
}

export function getCollectionGroups(state: StoryState): CollectionGroup[] {
  return ([1, 2, 3] as const).map((act) => {
    const info = getActTitle(act);
    return {
      act,
      heading: `${info.title.replace('　', ' · ')}`,
      items: FRAGMENTS.filter((f) => f.act === act).map((def) => ({
        def,
        collected: state.collectedIds.includes(def.id),
      })),
    };
  });
}
