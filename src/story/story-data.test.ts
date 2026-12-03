import { describe, expect, it } from 'vitest';
import {
  ACT_TITLES,
  ACT_TITLE_DURATION_S,
  ENDING_CARDS,
  ENTRY_CTA,
  FRAGMENTS,
  INTRO_CARDS,
  STORY_TITLE,
  UI_COPY,
  cardDurationSeconds,
} from './story-data';

describe('story-data', () => {
  it('contains exact card counts across intro, 3 acts, and ending', () => {
    expect(STORY_TITLE).toBe('正午之前');
    expect(ENTRY_CTA).toBe('起飞');
    expect(UI_COPY.collectionTitle).toBe('收集册');
    expect(INTRO_CARDS).toHaveLength(3);
    expect(ACT_TITLES).toHaveLength(3);
    expect(FRAGMENTS).toHaveLength(15);
    expect(ENDING_CARDS).toHaveLength(4);
    expect(ACT_TITLE_DURATION_S).toBe(3);

    expect(FRAGMENTS.filter((f) => f.act === 1)).toHaveLength(5);
    expect(FRAGMENTS.filter((f) => f.act === 2)).toHaveLength(5);
    expect(FRAGMENTS.filter((f) => f.act === 3)).toHaveLength(5);
    expect(new Set(FRAGMENTS.map((f) => f.id)).size).toBe(15);
    expect(new Set(FRAGMENTS.map((f) => f.shortTitle)).size).toBe(15);
  });

  it('computes readable reading durations (~10 s around 50–75 chars)', () => {
    expect(cardDurationSeconds('')).toBe(4);
    for (const f of FRAGMENTS) {
      const dur = cardDurationSeconds(f.text);
      expect(dur).toBeGreaterThanOrEqual(11);
      expect(dur).toBeLessThanOrEqual(16);
    }
  });
});
