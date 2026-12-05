// Commercial AWS regions offered in the sign-in forms and the scan-region picker.
// A plain list on purpose: listing regions from AWS needs ec2:DescribeRegions,
// which is exactly the call a region-scoped scan avoids. A region missing here can
// still be scanned by naming it in SCAN_REGIONS.
export const AWS_REGIONS = [
  'us-east-1', 'us-east-2', 'us-west-1', 'us-west-2',
  'ca-central-1', 'ca-west-1', 'mx-central-1', 'sa-east-1',
  'eu-west-1', 'eu-west-2', 'eu-west-3', 'eu-central-1', 'eu-central-2',
  'eu-north-1', 'eu-south-1', 'eu-south-2',
  'ap-southeast-1', 'ap-southeast-2', 'ap-southeast-3', 'ap-southeast-4', 'ap-southeast-5', 'ap-southeast-7',
  'ap-northeast-1', 'ap-northeast-2', 'ap-northeast-3',
  'ap-south-1', 'ap-south-2', 'ap-east-1',
  'me-south-1', 'me-central-1', 'il-central-1', 'af-south-1',
] as const;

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
