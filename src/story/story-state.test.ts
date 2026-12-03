import { describe, expect, it } from 'vitest';
import {
  advanceCard,
  buildShuffledOrder,
  collectCurrentFragment,
  createStoryState,
  getCollectionGroups,
  isPaused,
  parseStoryQuery,
  setZoomedFragment,
  startRun,
  stepStoryTimer,
  toggleCollection,
} from './story-state';

describe('story-state', () => {
  it('shuffles deterministically within each act boundary', () => {
    const a = buildShuffledOrder(12345);
    const b = buildShuffledOrder(12345);
    expect(a).toEqual(b);
    expect(a.slice(0, 5).every((id) => id.startsWith('act1_'))).toBe(true);
    expect(a.slice(5, 10).every((id) => id.startsWith('act2_'))).toBe(true);
    expect(a.slice(10, 15).every((id) => id.startsWith('act3_'))).toBe(true);
  });

  it('parses QA/free bypass and debug fragment jumps', () => {
    expect(parseStoryQuery('')).toEqual({
      mode: 'story',
      startFragIndex: null,
      clearCollection: false,
      fastMode: false,
    });
    expect(parseStoryQuery('?qa=frozen').mode).toBe('free');
    expect(parseStoryQuery('?mode=free').mode).toBe('free');
    expect(parseStoryQuery('?land=archipelago').mode).toBe('free');
    expect(parseStoryQuery('?frag=6&fast=1&collect=clear')).toEqual({
      mode: 'story',
      startFragIndex: 5,
      clearCollection: true,
      fastMode: true,
    });
  });

  it('walks entry → intro(3) → act_title(1) → playing → card → transition → ending → free_flight', () => {
    let s = createStoryState(7);
    expect(s.phase).toBe('entry');
    expect(isPaused(s)).toBe(true);

    s = startRun(s);
    expect(s.phase).toBe('intro');
    expect(s.introIndex).toBe(0);
    s = advanceCard(s); // intro 1
    s = advanceCard(s); // intro 2
    s = advanceCard(s); // -> act 1 title
    expect(s.phase).toBe('act_title');
    expect(s.actTitleAct).toBe(1);

    s = advanceCard(s); // -> playing act 1
    expect(s.phase).toBe('playing');
    expect(isPaused(s)).toBe(false);

    // Pausing on card / collection must not advance activeFlightSeconds
    s = stepStoryTimer(s, 5);
    expect(s.activeFlightSeconds).toBe(5);
    s = toggleCollection(s, true);
    expect(isPaused(s)).toBe(true);
    s = stepStoryTimer(s, 100);
    expect(s.activeFlightSeconds).toBe(5);
    s = toggleCollection(s, false);

    // Collect all 5 in act 1 -> act 2 title -> 60s transition -> playing act 2
    for (let i = 0; i < 5; i++) {
      s = collectCurrentFragment(s);
      expect(s.phase).toBe('card');
      s = advanceCard(s);
    }
    expect(s.phase).toBe('act_title');
    expect(s.actTitleAct).toBe(2);
    expect(s.pendingTransitionAct).toBe(2);
    s = advanceCard(s);
    expect(s.phase).toBe('transition');
    expect(isPaused(s)).toBe(false);

    s = stepStoryTimer(s, 60);
    expect(s.phase).toBe('playing');
    expect(s.cursor).toBe(5);

    // Fast-forward through acts 2 and 3
    for (let i = 5; i < 15; i++) {
      s = collectCurrentFragment(s);
      s = advanceCard(s);
      if (s.phase === 'act_title') {
        s = advanceCard(s);
        s = stepStoryTimer(s, 60);
      }
    }

    expect(s.phase).toBe('ending');
    expect(s.collectedIds).toHaveLength(15);
    s = advanceCard(s);
    s = advanceCard(s);
    s = advanceCard(s);
    s = advanceCard(s);
    expect(s.phase).toBe('free_flight');
    expect(isPaused(s)).toBe(false);
  });

  it('only opens zoomed view for collected items in 3x5 groups', () => {
    let s = createStoryState(1, { startFragIndex: 2 });
    s = toggleCollection(s, true);
    const groups = getCollectionGroups(s);
    expect(groups).toHaveLength(3);
    expect(groups[0]!.items.filter((x) => x.collected)).toHaveLength(2);
    const collectedId = s.collectedIds[0]!;
    const uncollectedId = s.orderIds[14]!;

    expect(setZoomedFragment(s, uncollectedId).zoomedFragmentId).toBeNull();
    expect(setZoomedFragment(s, collectedId).zoomedFragmentId).toBe(collectedId);
  });
});
