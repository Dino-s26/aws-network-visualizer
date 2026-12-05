// Commercial AWS regions (partition "aws") offered in the sign-in forms and the
// scan-region picker, with AWS's own location names so search by city works.
// A plain list on purpose: listing regions from AWS needs ec2:DescribeRegions,
// which is exactly the call a region-scoped scan avoids. A region missing here can
// still be scanned by naming it in SCAN_REGIONS.
//
// Source: AWS documentation, "AWS Regions" and "AWS Region billing codes" pages
// (docs.aws.amazon.com/global-infrastructure/latest/regions/), checked 2026-12-05:
// 34 regions. GovCloud, China and the European Sovereign Cloud are separate
// partitions and not listed. Check those pages again when AWS launches a region.
export interface AwsRegion {
  code: string;
  name: string;
}

export const AWS_REGIONS: readonly AwsRegion[] = [
  { code: 'us-east-1', name: 'US East (N. Virginia)' },
  { code: 'us-east-2', name: 'US East (Ohio)' },
  { code: 'us-west-1', name: 'US West (N. California)' },
  { code: 'us-west-2', name: 'US West (Oregon)' },
  { code: 'ca-central-1', name: 'Canada (Central)' },
  { code: 'ca-west-1', name: 'Canada West (Calgary)' },
  { code: 'mx-central-1', name: 'Mexico (Central)' },
  { code: 'sa-east-1', name: 'South America (São Paulo)' },
  { code: 'eu-west-1', name: 'Europe (Ireland)' },
  { code: 'eu-west-2', name: 'Europe (London)' },
  { code: 'eu-west-3', name: 'Europe (Paris)' },
  { code: 'eu-central-1', name: 'Europe (Frankfurt)' },
  { code: 'eu-central-2', name: 'Europe (Zurich)' },
  { code: 'eu-north-1', name: 'Europe (Stockholm)' },
  { code: 'eu-south-1', name: 'Europe (Milan)' },
  { code: 'eu-south-2', name: 'Europe (Spain)' },
  { code: 'ap-southeast-1', name: 'Asia Pacific (Singapore)' },
  { code: 'ap-southeast-2', name: 'Asia Pacific (Sydney)' },
  { code: 'ap-southeast-3', name: 'Asia Pacific (Jakarta)' },
  { code: 'ap-southeast-4', name: 'Asia Pacific (Melbourne)' },
  { code: 'ap-southeast-5', name: 'Asia Pacific (Malaysia)' },
  { code: 'ap-southeast-6', name: 'Asia Pacific (New Zealand)' },
  { code: 'ap-southeast-7', name: 'Asia Pacific (Thailand)' },
  { code: 'ap-northeast-1', name: 'Asia Pacific (Tokyo)' },
  { code: 'ap-northeast-2', name: 'Asia Pacific (Seoul)' },
  { code: 'ap-northeast-3', name: 'Asia Pacific (Osaka)' },
  { code: 'ap-south-1', name: 'Asia Pacific (Mumbai)' },
  { code: 'ap-south-2', name: 'Asia Pacific (Hyderabad)' },
  { code: 'ap-east-1', name: 'Asia Pacific (Hong Kong)' },
  { code: 'ap-east-2', name: 'Asia Pacific (Taipei)' },
  { code: 'me-south-1', name: 'Middle East (Bahrain)' },
  { code: 'me-central-1', name: 'Middle East (UAE)' },
  { code: 'il-central-1', name: 'Israel (Tel Aviv)' },
  { code: 'af-south-1', name: 'Africa (Cape Town)' },
];

/** Location name for a region code, or '' when the code is not in the list. */
export function regionName(code: string): string {
  return AWS_REGIONS.find((r) => r.code === code)?.name ?? '';
}

/**
 * Regions matching a search, by code or location name (case-insensitive, every
 * word must match). Codes not in AWS_REGIONS (e.g. from SCAN_REGIONS) are kept
 * with an empty name.
 */
export function filterRegions(query: string, codes: readonly string[]): AwsRegion[] {
  // Accents ignored, so "sao" finds São Paulo.
  const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const words = plain(query).split(/\s+/).filter(Boolean);
  return codes
    .map((code) => ({ code, name: regionName(code) }))
    .filter((r) => {
      const text = plain(r.code + ' ' + r.name);
      return words.every((w) => text.includes(w));
    });
}

/** All listed region codes, in list order. */
export const AWS_REGION_CODES: readonly string[] = AWS_REGIONS.map((r) => r.code);

const REGION_RE = /^[a-z]{2}(-[a-z]+)+-\d{1,2}$/;

/** True for strings shaped like an AWS region code, e.g. ap-southeast-3 or us-gov-west-1. */
export function isRegionCode(value: string): boolean {
  return REGION_RE.test(value);
}

/** Parse a comma or space separated list into unique, valid region codes (order kept). */
export function parseRegionList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(/[\s,]+/)) {
    const r = part.trim().toLowerCase();
    if (r && isRegionCode(r) && !out.includes(r)) out.push(r);
  }
  return out;
}
