import { describe, it, expect } from 'vitest';
import { parseFeelMode } from './feel-mode';

describe('parseFeelMode', () => {
  it('defaults to v2', () => {
    expect(parseFeelMode(null)).toBe('v2');
    expect(parseFeelMode('')).toBe('v2');
    expect(parseFeelMode('garbage')).toBe('v2');
  });

  it('only the exact v1 token selects the legacy feel', () => {
    expect(parseFeelMode('v1')).toBe('v1');
    expect(parseFeelMode('V1')).toBe('v1');
    expect(parseFeelMode(' v1 ')).toBe('v1');
    expect(parseFeelMode('v2')).toBe('v2');
  });
});
