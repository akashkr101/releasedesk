import { describe, expect, it } from 'vitest';
import { filterReleases, releases } from './releases';

describe('release filters', () => {
  it('returns all sample releases without a filter', () => {
    expect(filterReleases(releases, 'all', '')).toEqual(releases);
  });
  it('filters by environment and a case-insensitive trimmed query', () => {
    expect(filterReleases(releases, 'production', ' RELEASE ')).toHaveLength(2);
    expect(filterReleases(releases, 'test', 'a7c92e1')).toHaveLength(1);
  });
  it('searches author and run number', () => {
    expect(filterReleases(releases, 'all', 'Jordan')).toHaveLength(1);
    expect(filterReleases(releases, 'all', '248')[0]?.id).toBe(248);
  });
  it('returns an empty result for an unknown query', () => {
    expect(filterReleases(releases, 'all', 'missing')).toEqual([]);
    expect(filterReleases([], 'all', '')).toEqual([]);
  });
});