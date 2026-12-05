import { describe, it, expect } from 'vitest';
import { AWS_REGIONS, AWS_REGION_CODES, filterRegions, isRegionCode, regionName } from '../aws-regions';

describe('AWS_REGIONS', () => {
  it('holds the 34 commercial regions from the AWS docs, each once and region-shaped', () => {
    expect(AWS_REGIONS).toHaveLength(34);
    expect(new Set(AWS_REGION_CODES).size).toBe(34);
    for (const r of AWS_REGIONS) {
      expect(isRegionCode(r.code)).toBe(true);
      expect(r.name).not.toBe('');
    }
  });

  it('names the regions people search for', () => {
    expect(regionName('ap-southeast-3')).toBe('Asia Pacific (Jakarta)');
    expect(regionName('ap-southeast-7')).toBe('Asia Pacific (Thailand)');
    expect(regionName('ap-east-2')).toBe('Asia Pacific (Taipei)');
    expect(regionName('xx-nowhere-1')).toBe('');
  });
});

describe('filterRegions', () => {
  it('matches by city or code, case-insensitive', () => {
    expect(filterRegions('jakarta', AWS_REGION_CODES).map((r) => r.code)).toEqual(['ap-southeast-3']);
    expect(filterRegions('SOUTHEAST-7', AWS_REGION_CODES).map((r) => r.code)).toEqual(['ap-southeast-7']);
  });

  it('needs every word to match, and ignores accents', () => {
    expect(filterRegions('asia tokyo', AWS_REGION_CODES).map((r) => r.code)).toEqual(['ap-northeast-1']);
    expect(filterRegions('sao', AWS_REGION_CODES).map((r) => r.code)).toEqual(['sa-east-1']);
  });

  it('returns everything for an empty search and keeps unknown codes', () => {
    expect(filterRegions('', AWS_REGION_CODES)).toHaveLength(34);
    expect(filterRegions('', ['us-gov-west-1'])).toEqual([{ code: 'us-gov-west-1', name: '' }]);
  });
});
