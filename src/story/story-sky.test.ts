import { describe, expect, it } from 'vitest';
import { collectCurrentFragment, advanceCard, createStoryState, stepStoryTimer } from './story-state';
import { SKY_HOURS, buildDawnTrackPatch, stepSkyClock, targetSkyForState } from './story-sky';

describe('story-sky', () => {
  it('holds dusk through act 1 and transitions smoothly to noon by act 3 completion', () => {
    let s = createStoryState(42, { startFragIndex: 0 });
    expect(targetSkyForState(s).hours).toBe(SKY_HOURS.DUSK);

    // Mid-act 1 stays dusk
    s = collectCurrentFragment(s);
    s = advanceCard(s);
    expect(targetSkyForState(s).hours).toBe(SKY_HOURS.DUSK);

    // Jump to act 2 start & end
    const sAct2 = createStoryState(42, { startFragIndex: 5 });
    expect(targetSkyForState(sAct2).hours).toBe(SKY_HOURS.EVENING);
    const sAct3 = createStoryState(42, { startFragIndex: 10 });
    expect(targetSkyForState(sAct3).hours).toBe(SKY_HOURS.DAWN);
    expect(targetSkyForState(sAct3).dawnWeight).toBe(1);

    // Transition 2 wraps across midnight without negative hours
    let trans = createStoryState(42, { startFragIndex: 9 });
    trans = collectCurrentFragment(trans);
    trans = advanceCard(trans); // act 3 title
    trans = advanceCard(trans); // transition 2
    const halfway = stepStoryTimer(trans, 30);
    const midSky = targetSkyForState(halfway);
    expect(midSky.hours).toBeGreaterThanOrEqual(0);
    expect(midSky.hours).toBeLessThan(24);
  });

  it('advances sky clock forward across midnight and keeps dawn patch under bloom budget', () => {
    const next = stepSkyClock(23.5, 6.4, 1, 10);
    const forwardDelta = (next - 23.5 + 24) % 24;
    expect(forwardDelta).toBeGreaterThan(0);
    expect(forwardDelta).toBeLessThan(6.9);
    expect(buildDawnTrackPatch(2, 0)).toBeNull();
    const patch = buildDawnTrackPatch(2, 1)!;
    expect(patch).not.toBeNull();
    for (const stop of patch.dayStops!) {
      expect(Math.max(...stop)).toBeLessThan(0.82);
    }
  });
});
