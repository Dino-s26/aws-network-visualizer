// Pure helpers that decide which regions a topology load fetches.
//
// 'all' is the full sweep: every enabled region (ec2:DescribeRegions) plus any
// region found through Direct Connect gateways or Cloud WAN. A region list scans
// only those regions and never calls DescribeRegions, so an organization whose
// SCPs deny other regions gets no errors from them. Regions that turn up as
// breadcrumbs outside the list are reported as "not scanned", not fetched.

export type RegionScope = 'all' | readonly string[];

/** Regions fetched straight away: the sign-in region for 'all', else the list itself. */
export function initialRegions(scope: RegionScope, signInRegion: string): string[] {
  if (scope === 'all') return [signInRegion];
  const list = [...new Set(scope.filter(Boolean))];
  return list.length > 0 ? list : [signInRegion];
}

/**
 * Sort newly found regions into ones to fetch now and ones left out of scope.
 * Regions already fetched, blanks and duplicates are dropped.
 */
export function splitByScope(
  candidates: Iterable<string>,
  fetched: ReadonlySet<string>,
  scope: RegionScope,
): { fetch: string[]; unscanned: string[] } {
  const fetch: string[] = [];
  const unscanned: string[] = [];
  const seen = new Set<string>();
  for (const r of candidates) {
    if (!r || seen.has(r) || fetched.has(r)) continue;
    seen.add(r);
    (scope === 'all' ? fetch : unscanned).push(r);
  }
  return { fetch, unscanned };
}
