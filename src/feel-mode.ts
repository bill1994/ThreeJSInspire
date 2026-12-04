/**
 * src/feel-mode.ts — flight & camera feel selector (`?feel=v1` for legacy, `'v2'` default).
 */

export type FeelMode = 'v1' | 'v2';

/**
 * Parse `?feel=` query parameter. Only the exact `v1` token (case-insensitive,
 * trimmed) selects the legacy v1 feel; everything else defaults to `'v2'`.
 */
export function parseFeelMode(raw: string | null): FeelMode {
  if (raw === null) return 'v2';
  return raw.trim().toLowerCase() === 'v1' ? 'v1' : 'v2';
}
