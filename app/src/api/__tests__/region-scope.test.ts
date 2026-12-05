import { describe, it, expect } from 'vitest';
import { initialRegions, splitByScope } from '../region-scope';

describe('initialRegions', () => {
  it('starts a full sweep from the sign-in region only', () => {
    expect(initialRegions('all', 'ap-southeast-3')).toEqual(['ap-southeast-3']);
  });

  it('starts a scoped scan from the picked list, deduplicated', () => {
    expect(initialRegions(['ap-southeast-3', 'ap-southeast-1', 'ap-southeast-3'], 'us-east-1')).toEqual([
      'ap-southeast-3',
      'ap-southeast-1',
    ]);
  });

  it('falls back to the sign-in region when the list is empty', () => {
    expect(initialRegions([], 'ap-southeast-3')).toEqual(['ap-southeast-3']);
    expect(initialRegions([''], 'ap-southeast-3')).toEqual(['ap-southeast-3']);
  });
});

describe('splitByScope', () => {
  const fetched = new Set(['ap-southeast-3']);

  it('fetches every new region on a full sweep', () => {
    expect(splitByScope(['ap-southeast-3', 'eu-west-1', 'eu-west-1', '', 'us-east-1'], fetched, 'all')).toEqual({
      fetch: ['eu-west-1', 'us-east-1'],
      unscanned: [],
    });
  });

  it('marks regions outside the list as not scanned instead of fetching them', () => {
    expect(splitByScope(['ap-southeast-3', 'eu-west-1', 'eu-west-1'], fetched, ['ap-southeast-3'])).toEqual({
      fetch: [],
      unscanned: ['eu-west-1'],
    });
  });
});
