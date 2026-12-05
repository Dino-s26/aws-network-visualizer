import type { AwsCredentials, DxConnection } from '../types/aws-resources';
import type { TopologyData, FetchIssue, FetchIssueKind } from '../types/topology';
import { GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { createDxClient, createEc2Client, createNetworkManagerClient, createSsmClient, createStsClient } from './aws-client';
import { fetchRegionNames } from './regions';
import { fetchCoreNetworks, fetchCloudWanAttachments, fetchCloudWanPeerings, fetchCloudWanRoutes } from './cloud-wan';
import {
  fetchConnections,
  fetchVirtualInterfaces,
  fetchDxGateways,
  fetchDxGatewayAssociations,
  fetchDxGatewayAttachmentRegions,
  fetchLocations,
  fetchLags,
} from './direct-connect';
import { fetchVpcs, fetchVpnGateways, fetchTransitGateways, fetchTransitGatewayAttachments, fetchTransitGatewayPeeringAttachments, fetchVpcPeeringConnections, fetchVpnConnections, fetchCustomerGateways, fetchTgwRouteTablesWithRoutes, fetchVpcRouteTables, fetchEnabledRegions } from './ec2';
import { assumeRoleInAccount } from './organizations';
import { fetchBgpPrefixMetrics } from './cloudwatch-dx';
import { fetchDxMaintenanceEvents } from './health-dx';
import { createDxProbe, dxSkipped, dxStatusFrom, loggedDx, stripDxData } from './dx-optional';
import { config } from '../utils/config';
import { initialRegions, splitByScope, type RegionScope } from './region-scope';

/**
 * Run one resource fetch, recording failure instead of aborting the load.
 *
 * Returning `[]` on failure is deliberate — one dead service should not blank
 * the whole topology — but it means the caller cannot tell "this account has no
 * route tables" from "the route-table call was denied". So every failure is
 * also pushed onto `issues`, which now RIDES OUT on `TopologyData.fetchIssues`
 * and drives a persistent banner. Before that it was recorded and dropped, and
 * a permissions gap rendered as a clean, complete-looking topology.
 */
function logged<T>(name: string, promise: Promise<T[]>, issues: FetchIssue[]): Promise<T[]> {
  return promise
    .then((res) => { console.log(`[AWS] ${name}: ${res.length} items`); return res; })
    .catch((err) => {
      const msg = err.message || String(err);
      console.error(`[AWS] ${name} FAILED:`, msg);
      issues.push({ label: name, kind: 'failed', message: msg });
      return [] as T[];
    });
}

/**
 * Record a partial result — data arrived, but a cap stopped the rest.
 *
 * Separate from `logged()` because the distinction matters to the reader:
 * `failed` means the resource is absent, `truncated` means what is shown is
 * real but incomplete. Used by the paths that deliberately choose
 * `onLimit: 'truncate'` (AWS Health) and by the per-region catches that
 * previously only reached the console (CloudWatch).
 */
function noteIssue(issues: FetchIssue[], label: string, kind: FetchIssueKind, message: string) {
  issues.push({ label, kind, message });
}

export async function fetchAllTopologyData(
  creds: AwsCredentials,
  options: { dxEnabled?: boolean; regions?: RegionScope } = {},
): Promise<TopologyData> {
  const fetchIssues: FetchIssue[] = [];
  // Which regions to scan. 'all' (the default here) sweeps every enabled region;
  // a list scans only those and never calls DescribeRegions (see region-scope.ts).
  const scope: RegionScope = options.regions ?? 'all';
  const sweepAll = scope === 'all';
  const startRegions = initialRegions(scope, creds.region);
  const unscannedRegions = new Set<string>();
  // Direct Connect is best-effort: skipped (no calls, no banner) when turned off,
  // denied, or unavailable. Its outcome rides out as TopologyData.dxStatus.
  const dxProbe = createDxProbe(options.dxEnabled ?? config.dxEnabled);

  // --- Phase 1: Fetch global services (DX Gateways, Cloud WAN, Locations) ---
  // These APIs are global and work from any region.
  const dxClient = createDxClient(creds);
  const nmClient = createNetworkManagerClient(creds);
  const ssmClient = createSsmClient(creds);

  // Resolve the caller's own account ID up front. This is the authoritative
  // source (works for both access-key and SSO auth, and regardless of whether
  // the account has any Transit Gateways) — don't rely on inferring it from
  // resource ownership fields, which are empty in TGW-less topologies.
  const callerAccountId = createStsClient(creds)
    .send(new GetCallerIdentityCommand({}))
    .then((identity) => identity.Account ?? '')
    .catch((err) => {
      console.warn('[AWS] GetCallerIdentity FAILED:', err instanceof Error ? err.message : err);
      return '';
    });

  const [dxGateways, cloudWanCoreNetworks, cloudWanAttachments, cloudWanPeerings] =
    await Promise.all([
      loggedDx('DxGateways', () => fetchDxGateways(dxClient), dxProbe),
      logged('CloudWanCoreNetworks', fetchCoreNetworks(nmClient), fetchIssues),
      logged('CloudWanAttachments', fetchCloudWanAttachments(nmClient), fetchIssues),
      logged('CloudWanPeerings', fetchCloudWanPeerings(nmClient), fetchIssues),
    ]);

  // --- Phase 2: Fetch DX GW associations, Cloud WAN routes, AND the starting regions in parallel ---
  // Start the region fetches immediately — don't wait for region discovery.
  const fetchRegion = async (region: string) => {
    const regionCreds = { ...creds, region };
    const regionDx = createDxClient(regionCreds);
    const regionEc2 = createEc2Client(regionCreds);
    const [rConns, rVifs, rLags, rLocs, rVpcs, rVpnGw, rTgws, rTgwAtt, rTgwPeering, rVpcPeerings, rVpnConns, rCgws, rVpcRouteTables] = await Promise.all([
      loggedDx(`${region}/Connections`, () => fetchConnections(regionDx), dxProbe),
      loggedDx(`${region}/VirtualInterfaces`, () => fetchVirtualInterfaces(regionDx), dxProbe),
      loggedDx(`${region}/Lags`, () => fetchLags(regionDx), dxProbe),
      loggedDx(`${region}/Locations`, () => fetchLocations(regionDx), dxProbe),
      logged(`${region}/VPCs`, fetchVpcs(regionEc2, region), fetchIssues),
      logged(`${region}/VpnGateways`, fetchVpnGateways(regionEc2), fetchIssues),
      logged(`${region}/TransitGateways`, fetchTransitGateways(regionEc2), fetchIssues),
      logged(`${region}/TGWAttachments`, fetchTransitGatewayAttachments(regionEc2), fetchIssues),
      logged(`${region}/TGWPeeringAttachments`, fetchTransitGatewayPeeringAttachments(regionEc2), fetchIssues),
      logged(`${region}/VpcPeerings`, fetchVpcPeeringConnections(regionEc2, region), fetchIssues),
      logged(`${region}/VpnConnections`, fetchVpnConnections(regionEc2), fetchIssues),
      logged(`${region}/CustomerGateways`, fetchCustomerGateways(regionEc2), fetchIssues),
      logged(`${region}/VpcRouteTables`, fetchVpcRouteTables(regionEc2), fetchIssues),
    ]);
    // Fetch TGW route tables in parallel for each TGW in this region
    const rTgwRouteTables = new Map<string, import('../types/aws-resources').TgwRouteTableWithRoutes[]>();
    await Promise.all(
      rTgws.map(async (tgw) => {
        // includePropagations: true adds one Get* call per route table, but it
        // runs in parallel with the SearchTransitGatewayRoutes call this loop
        // already makes per table, so wall-clock is unchanged. Without it the
        // route table cannot be distinguished from one where propagation was
        // never enabled — the silent DX blackhole. A missing
        // ec2:GetTransitGatewayRouteTablePropagations degrades that table's
        // `propagations` to undefined rather than failing the fetch.
        const routes = await logged(`${region}/TGWRoutes(${tgw.transitGatewayId.slice(-8)})`, fetchTgwRouteTablesWithRoutes(regionEc2, tgw.transitGatewayId, true), fetchIssues);
        if (routes.length > 0) rTgwRouteTables.set(tgw.transitGatewayId, routes);
      })
    );
    return { region, rConns, rVifs, rLags, rLocs, rVpcs, rVpnGw, rTgws, rTgwAtt, rTgwPeering, rVpcPeerings, rVpnConns, rCgws, rTgwRouteTables, rVpcRouteTables };
  };

  // Run DX GW associations, Cloud WAN routes, AND the starting regions all in parallel
  const [dxGatewayAssociations, cloudWanRoutes, startRegionResults, enabledRegions] = await Promise.all([
    // DX Gateway associations (fan out per gateway, already parallel)
    Promise.all(
      dxGateways.map((g) =>
        loggedDx(`DxGwAssoc(${g.directConnectGatewayId})`, () => fetchDxGatewayAssociations(dxClient, g.directConnectGatewayId), dxProbe)
      )
    ).then((results) => results.flat()),
    // Cloud WAN routes
    cloudWanCoreNetworks.length > 0
      ? fetchCloudWanRoutes(nmClient, cloudWanCoreNetworks)
          .then((r) => { console.log(`[AWS] CloudWanRoutes: fetched for ${r.size} core networks`); return r; })
          .catch((err) => { console.warn('[AWS] CloudWanRoutes FAILED:', err); return new Map() as TopologyData['cloudWanRoutes']; })
      : Promise.resolve(new Map() as TopologyData['cloudWanRoutes']),
    // Sign-in region (full sweep) or the picked regions start immediately
    Promise.all(startRegions.map(fetchRegion)),
    // Full sweep only: all enabled regions — non-DX estates (VPN/TGW/VPC) have
    // no DXGW or Cloud WAN breadcrumbs to discover other regions from. Denied
    // ec2:DescribeRegions degrades to [] via logged(), falling back to the
    // DX/Cloud-WAN-seeded discovery below. A region-scoped scan skips the call.
    sweepAll
      ? logged('EnabledRegions', fetchEnabledRegions(createEc2Client(creds)), fetchIssues)
      : Promise.resolve([] as string[]),
  ]);

  // --- Phase 3: Discover additional regions and fetch them (full sweep only) ---
  const candidateRegions: string[] = [...enabledRegions];
  for (const assoc of dxGatewayAssociations) {
    if (assoc.associatedGateway.region) candidateRegions.push(assoc.associatedGateway.region);
  }
  for (const cn of cloudWanCoreNetworks) {
    for (const edge of cn.edges) {
      if (edge.edgeLocation) candidateRegions.push(edge.edgeLocation);
    }
  }
  for (const att of cloudWanAttachments) {
    if (att.edgeLocation) candidateRegions.push(att.edgeLocation);
  }
  // Starting regions are already fetched; out-of-scope ones are only noted.
  const phase3 = splitByScope(candidateRegions, new Set(startRegions), scope);
  const discoveredRegions = phase3.fetch;
  for (const r of phase3.unscanned) unscannedRegions.add(r);

  console.log(`[AWS] Regions: ${startRegions.join(', ')} (pre-fetched)${discoveredRegions.length > 0 ? `, ${discoveredRegions.join(', ')}` : ''}`);

  // Fetch friendly names only for the regions we actually touch, in parallel
  // with the extra-region topology fetch so it doesn't add latency.
  const regionNamesPromise = fetchRegionNames(
    ssmClient,
    [...startRegions, ...discoveredRegions],
  );

  // Fetch only the additional regions (starting regions already done)
  const extraRegionResults = discoveredRegions.length > 0
    ? await Promise.all(discoveredRegions.map(fetchRegion))
    : [];

  // Phase 3b: Discover additional DX regions via DescribeDirectConnectGatewayAttachments.
  // This global API returns virtualInterfaceRegion for each VIF attached to a DXGW,
  // which reveals regions where connections/LAGs live that regional APIs won't expose.
  const allFetchedResults = [...startRegionResults, ...extraRegionResults];
  const fetchedRegions = new Set([...startRegions, ...discoveredRegions]);
  const attachmentRegionSets = await Promise.all(
    dxGateways.map((g) => loggedDx(`DxGwAttachmentRegions(${g.directConnectGatewayId})`, () => fetchDxGatewayAttachmentRegions(dxClient, g.directConnectGatewayId), dxProbe))
  );
  const phase3b = splitByScope(attachmentRegionSets.flat(), fetchedRegions, scope);
  const missingRegions = phase3b.fetch;
  for (const r of phase3b.unscanned) unscannedRegions.add(r);
  const extraRegionResults2 = missingRegions.length > 0
    ? await Promise.all(missingRegions.map(fetchRegion))
    : [];
  if (missingRegions.length > 0) {
    console.log(`[AWS] Discovered DX regions from gateway attachments: ${missingRegions.join(', ')}`);
  }
  if (unscannedRegions.size > 0) {
    console.log(`[AWS] Seen but not scanned (outside the picked regions): ${[...unscannedRegions].join(', ')}`);
  }

  const regionNames = await regionNamesPromise;

  const regionResults = [...allFetchedResults, ...extraRegionResults2];

  // --- Phase 4: Merge all regional results (deduplicating by ID) ---
  const seenConnIds = new Set<string>();
  const seenVifIds = new Set<string>();
  const seenLagIds = new Set<string>();
  const seenVpcIds = new Set<string>();
  const seenVpnGwIds = new Set<string>();
  const seenTgwIds = new Set<string>();
  const seenTgwAttIds = new Set<string>();
  const seenTgwPeeringIds = new Set<string>();
  const seenVpcPeeringIds = new Set<string>();
  const seenVpnConnIds = new Set<string>();
  const seenCgwIds = new Set<string>();
  const seenLocationCodes = new Set<string>();
  const connections: DxConnection[] = [];
  const virtualInterfaces: TopologyData['virtualInterfaces'] = [];
  const lags: TopologyData['lags'] = [];
  const locations: TopologyData['locations'] = [];
  const vpcs: TopologyData['vpcs'] = [];
  const vpnGateways: TopologyData['vpnGateways'] = [];
  const transitGateways: TopologyData['transitGateways'] = [];
  const transitGatewayAttachments: TopologyData['transitGatewayAttachments'] = [];
  const transitGatewayPeeringAttachments: TopologyData['transitGatewayPeeringAttachments'] = [];
  const vpcPeerings: TopologyData['vpcPeerings'] = [];
  const vpnConnections: TopologyData['vpnConnections'] = [];
  const customerGateways: TopologyData['customerGateways'] = [];
  const tgwRouteTables: TopologyData['tgwRouteTables'] = new Map();
  const vpcRouteTables: TopologyData['vpcRouteTables'] = new Map();

  for (const r of regionResults) {
    for (const c of r.rConns) {
      if (!seenConnIds.has(c.connectionId)) { connections.push(c); seenConnIds.add(c.connectionId); }
    }
    for (const v of r.rVifs) {
      if (!seenVifIds.has(v.virtualInterfaceId)) { virtualInterfaces.push(v); seenVifIds.add(v.virtualInterfaceId); }
    }
    for (const l of r.rLags) {
      if (!seenLagIds.has(l.lagId)) { lags.push(l); seenLagIds.add(l.lagId); }
    }
    for (const l of r.rLocs) {
      if (!seenLocationCodes.has(l.locationCode)) { locations.push(l); seenLocationCodes.add(l.locationCode); }
    }
    for (const v of r.rVpcs) {
      if (!seenVpcIds.has(v.vpcId)) { vpcs.push(v); seenVpcIds.add(v.vpcId); }
    }
    for (const v of r.rVpnGw) {
      if (!seenVpnGwIds.has(v.vpnGatewayId)) { vpnGateways.push(v); seenVpnGwIds.add(v.vpnGatewayId); }
    }
    for (const t of r.rTgws) {
      if (!seenTgwIds.has(t.transitGatewayId)) { transitGateways.push(t); seenTgwIds.add(t.transitGatewayId); }
    }
    for (const a of r.rTgwAtt) {
      if (!seenTgwAttIds.has(a.transitGatewayAttachmentId)) { transitGatewayAttachments.push(a); seenTgwAttIds.add(a.transitGatewayAttachmentId); }
    }
    for (const p of r.rTgwPeering) {
      if (!seenTgwPeeringIds.has(p.transitGatewayAttachmentId)) { transitGatewayPeeringAttachments.push(p); seenTgwPeeringIds.add(p.transitGatewayAttachmentId); }
    }
    for (const p of r.rVpcPeerings) {
      if (!seenVpcPeeringIds.has(p.vpcPeeringConnectionId)) { vpcPeerings.push(p); seenVpcPeeringIds.add(p.vpcPeeringConnectionId); }
    }
    for (const v of r.rVpnConns) {
      if (!seenVpnConnIds.has(v.vpnConnectionId)) { vpnConnections.push(v); seenVpnConnIds.add(v.vpnConnectionId); }
    }
    for (const c of r.rCgws) {
      if (!seenCgwIds.has(c.customerGatewayId)) { customerGateways.push(c); seenCgwIds.add(c.customerGatewayId); }
    }
    for (const [tgwId, routes] of r.rTgwRouteTables) {
      if (!tgwRouteTables.has(tgwId)) tgwRouteTables.set(tgwId, routes);
    }
    for (const rt of r.rVpcRouteTables) {
      if (!rt.vpcId) continue;
      const arr = vpcRouteTables.get(rt.vpcId) ?? [];
      if (!arr.some((existing) => existing.routeTableId === rt.routeTableId)) {
        arr.push(rt);
        vpcRouteTables.set(rt.vpcId, arr);
      }
    }
    console.log(`[AWS] Region ${r.region}: ${r.rConns.length} connections, ${r.rVpcs.length} VPCs, ${r.rTgws.length} TGWs, ${r.rVpcRouteTables.length} VPC route tables`);
  }

  // Infer DX connections from hosted VIFs whose underlying connection isn't
  // in the owned-connections list. This handles two cases in one pass:
  //  (1) accounts that own zero connections (fully hosted-VIF accounts), and
  //  (2) accounts that own some connections but also hold VIFs on hosted
  //      connections owned by another account — the owned connection isn't
  //      returned by DescribeConnections for this account, so without
  //      inference the VIF hangs off a missing connection and the partner/
  //      AWS-device path never gets built in the graph.
  const existingConnIds = new Set(connections.map((c) => c.connectionId));
  const inferredConnections: DxConnection[] = [];
  const inferredMap = new Map<string, DxConnection>();
  for (const vif of virtualInterfaces) {
    if (!vif.connectionId || existingConnIds.has(vif.connectionId)) continue;
    if (inferredMap.has(vif.connectionId)) continue;
    const stub: DxConnection = {
      connectionId: vif.connectionId,
      connectionName: vif.virtualInterfaceName || `Hosted Connection (${vif.connectionId})`,
      connectionState: 'available',
      location: vif.location ?? '',
      bandwidth: '',
      region: vif.region,
      hasBfd: false,
      awsDeviceV2: vif.awsDeviceV2,
      awsLogicalDeviceId: vif.awsLogicalDeviceId,
      isInferred: true,
    };
    inferredMap.set(vif.connectionId, stub);
    inferredConnections.push(stub);
  }
  const effectiveConnections = inferredConnections.length > 0
    ? [...connections, ...inferredConnections]
    : connections;
  if (inferredConnections.length > 0) {
    console.log(`[AWS] Inferred ${inferredConnections.length} connection(s) from hosted VIFs (owned=${connections.length})`);
  }

  // Only abort login for genuine auth failures. Other errors (e.g. a single
  // service returning a malformed response) are logged but not fatal — the
  // app continues with whatever data we did fetch.
  const authPattern = /credential|Unauthorized|InvalidIdentityToken|ExpiredToken|SignatureDoesNotMatch|AccessDenied/i;
  // Matches on `message`, not on the whole record: the label carries region and
  // resource names, and an account or gateway id containing "AccessDenied" as a
  // substring is far-fetched — but testing the message is what was always meant,
  // and it stops a future label format from silently widening this heuristic.
  const authError = fetchIssues.find((i) => authPattern.test(i.message));
  if (authError && effectiveConnections.length === 0 && dxGateways.length === 0 && vpcs.length === 0) {
    throw new Error('Invalid AWS credentials. Please check your Access Key ID and Secret Access Key.');
  }

  // --- Phase 4.5: Fetch CloudWatch BGP prefix metrics + AWS Health maintenance events in parallel (non-blocking) ---
  // VIF + connection utilization are NOT fetched here. They hit CloudWatch
  // GetMetricData (billed per metric) and add latency to every login, but the
  // signal — peak hourly utilization over weeks — is only useful when the user
  // is actively looking at capacity. The "Show utilization" control in the
  // Live overlay calls fetchUtilizationOnDemand() below.
  // Skip the DX-only extras (CloudWatch BGP metrics, AWS Health DX events) when DX
  // is off, denied, or the account simply has no Direct Connect resources.
  const hasDx = !(effectiveConnections.length === 0 && dxGateways.length === 0 && virtualInterfaces.length === 0);
  const skipDxExtras = dxSkipped(dxProbe) || !hasDx;
  const [bgpPrefixMetrics, maintenanceEvents] = await Promise.all([
    (skipDxExtras
      ? Promise.resolve(new Map() as NonNullable<TopologyData['bgpPrefixMetrics']>)
      : fetchBgpPrefixMetrics(creds, virtualInterfaces)
    ).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[AWS] BGP prefix metrics FAILED:', msg);
      // Recorded, not just warned. An empty metrics map silently disables the
      // BGP-prefix-quota rule, so a CloudWatch permissions gap otherwise looks
      // like every VIF being comfortably under its prefix limit.
      noteIssue(fetchIssues, 'CloudWatch/BgpPrefixMetrics', 'failed', msg);
      return new Map() as NonNullable<TopologyData['bgpPrefixMetrics']>;
    }),
    (skipDxExtras
      ? Promise.resolve([] as NonNullable<TopologyData['maintenanceEvents']>)
      : fetchDxMaintenanceEvents(creds, (label, maxPages) =>
      // Health deliberately truncates rather than throwing, so this is the only
      // way the calendar's incompleteness becomes visible outside the console.
      noteIssue(
        fetchIssues,
        label,
        'truncated',
        `stopped after ${maxPages} pages; older entries are not shown`,
      ),
    )).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[AWS] Health events FAILED:', msg);
      noteIssue(fetchIssues, 'Health/MaintenanceEvents', 'failed', msg);
      return [] as NonNullable<TopologyData['maintenanceEvents']>;
    }),
  ]);

  console.log('[AWS] Topology summary:', {
    regions: [...startRegions, ...discoveredRegions, ...missingRegions].join(', '),
    connections: effectiveConnections.length,
    vifs: virtualInterfaces.length,
    dxGateways: dxGateways.length,
    associations: dxGatewayAssociations.length,
    locations: locations.length,
    vpcs: vpcs.length,
    vpnGateways: vpnGateways.length,
    vpnConnections: vpnConnections.length,
    customerGateways: customerGateways.length,
    transitGateways: transitGateways.length,
    tgwAttachments: transitGatewayAttachments.length,
    cloudWanCoreNetworks: cloudWanCoreNetworks.length,
  });

  const topology: TopologyData = {
    connections: effectiveConnections,
    virtualInterfaces,
    dxGateways,
    dxGatewayAssociations,
    locations,
    lags,
    vpcs,
    vpnGateways,
    vpnConnections,
    customerGateways,
    transitGateways,
    transitGatewayAttachments,
    transitGatewayPeeringAttachments,
    vpcPeerings,
    tgwRouteTables,
    vpcRouteTables,
    cloudWanCoreNetworks,
    cloudWanAttachments,
    cloudWanPeerings,
    cloudWanRoutes,
    bgpPrefixMetrics,
    maintenanceEvents,
    homeAccountId: (await callerAccountId) || transitGateways[0]?.ownerId || '',
    regionNames,
    scanScope: {
      mode: sweepAll ? 'all' : 'selected',
      regions: [...startRegions, ...discoveredRegions, ...missingRegions],
      unscanned: [...unscannedRegions].sort(),
    },
  };

  // --- Phase 5 (optional): Enrich from spoke accounts ---
  // Fetch VPCs, TGWs, and TGW attachments from spoke accounts so cross-account
  // resources appear in the topology with full details (name, CIDR, routes).
  if (creds.spokeAccounts?.length) {
    const roleName = creds.crossAccountRoleName || 'NetworkReadOnlyRole';
    console.log(`[AWS] Enriching from ${creds.spokeAccounts.length} spoke accounts (role: ${roleName})`);

    const existingVpcIds = new Set(topology.vpcs.map((v) => v.vpcId));
    const existingTgwIds = new Set(topology.transitGateways.map((t) => t.transitGatewayId));
    const existingTgwAttIds = new Set(topology.transitGatewayAttachments.map((a) => a.transitGatewayAttachmentId));

    const spokeResults = await Promise.allSettled(
      creds.spokeAccounts.map(async (accountId) => {
        const spokeCreds = await assumeRoleInAccount(creds, accountId, roleName);
        if (!spokeCreds) return { vpcs: [] as TopologyData['vpcs'], tgws: [] as TopologyData['transitGateways'], tgwAtts: [] as TopologyData['transitGatewayAttachments'], tgwRoutes: new Map() as TopologyData['tgwRouteTables'], vpcRts: [] as import('../types/aws-resources').VpcRouteTable[] };

        // Fetch VPCs, TGWs, and TGW attachments from the scanned regions in parallel
        // (starting regions plus any discovered ones). On a full sweep that is
        // every enabled region, so this fans out N spoke accounts × ~17 regions ×
        // 4+ calls — all parallel, all read-only, failures degrade to [] per call.
        // A region-scoped scan keeps spoke accounts to the picked regions too.
        const regionData = await Promise.all(
          [...startRegions, ...discoveredRegions].map(async (region) => {
            const spokeEc2 = createEc2Client({ ...spokeCreds, region });
            const [rVpcs, rTgws, rTgwAtt, rVpcRts] = await Promise.all([
              logged(`${accountId}/${region}/VPCs`, fetchVpcs(spokeEc2, region), fetchIssues),
              logged(`${accountId}/${region}/TGWs`, fetchTransitGateways(spokeEc2), fetchIssues),
              logged(`${accountId}/${region}/TGWAttachments`, fetchTransitGatewayAttachments(spokeEc2), fetchIssues),
              logged(`${accountId}/${region}/VpcRouteTables`, fetchVpcRouteTables(spokeEc2), fetchIssues),
            ]);
            // Fetch TGW route tables for each spoke TGW
            const rTgwRoutes = new Map<string, import('../types/aws-resources').TgwRouteTableWithRoutes[]>();
            await Promise.all(
              rTgws.map(async (tgw) => {
                // Propagations are deliberately NOT requested for spoke accounts:
                // the assumed NetworkReadOnlyRole is out of our control and is
                // unlikely to grant the newer Get* action, so this would add a
                // guaranteed-noisy failure per route table for no signal.
                const routes = await logged(`${accountId}/${region}/TGWRoutes(${tgw.transitGatewayId.slice(-8)})`, fetchTgwRouteTablesWithRoutes(spokeEc2, tgw.transitGatewayId), fetchIssues);
                if (routes.length > 0) rTgwRoutes.set(tgw.transitGatewayId, routes);
              })
            );
            return { vpcs: rVpcs, tgws: rTgws, tgwAtts: rTgwAtt, tgwRoutes: rTgwRoutes, vpcRts: rVpcRts };
          })
        );

        const allVpcs = regionData.flatMap((r) => r.vpcs).map((v) => ({ ...v, ownerAccountId: accountId }));
        const allTgws = regionData.flatMap((r) => r.tgws);
        const allTgwAtts = regionData.flatMap((r) => r.tgwAtts);
        const allVpcRts = regionData.flatMap((r) => r.vpcRts);
        const allTgwRoutes = new Map<string, import('../types/aws-resources').TgwRouteTableWithRoutes[]>();
        for (const r of regionData) {
          for (const [tgwId, routes] of r.tgwRoutes) allTgwRoutes.set(tgwId, routes);
        }
        return { vpcs: allVpcs, tgws: allTgws, tgwAtts: allTgwAtts, tgwRoutes: allTgwRoutes, vpcRts: allVpcRts };
      })
    );

    let enrichedVpcs = 0, enrichedTgws = 0, enrichedTgwAtts = 0, enrichedVpcRts = 0;
    for (const result of spokeResults) {
      if (result.status !== 'fulfilled') continue;
      const { vpcs: spokeVpcs, tgws: spokeTgws, tgwAtts: spokeTgwAtts, tgwRoutes: spokeTgwRoutes, vpcRts: spokeVpcRts } = result.value;
      for (const vpc of spokeVpcs) {
        if (!existingVpcIds.has(vpc.vpcId)) {
          topology.vpcs.push(vpc);
          existingVpcIds.add(vpc.vpcId);
          enrichedVpcs++;
        }
      }
      for (const tgw of spokeTgws) {
        if (!existingTgwIds.has(tgw.transitGatewayId)) {
          topology.transitGateways.push(tgw);
          existingTgwIds.add(tgw.transitGatewayId);
          enrichedTgws++;
        }
      }
      for (const att of spokeTgwAtts) {
        if (!existingTgwAttIds.has(att.transitGatewayAttachmentId)) {
          topology.transitGatewayAttachments.push(att);
          existingTgwAttIds.add(att.transitGatewayAttachmentId);
          enrichedTgwAtts++;
        }
      }
      for (const [tgwId, routes] of spokeTgwRoutes) {
        if (!topology.tgwRouteTables.has(tgwId)) {
          topology.tgwRouteTables.set(tgwId, routes);
        }
      }
      for (const rt of spokeVpcRts ?? []) {
        if (!rt.vpcId) continue;
        const arr = topology.vpcRouteTables.get(rt.vpcId) ?? [];
        if (!arr.some((existing) => existing.routeTableId === rt.routeTableId)) {
          arr.push(rt);
          topology.vpcRouteTables.set(rt.vpcId, arr);
          enrichedVpcRts++;
        }
      }
    }
    console.log(`[AWS] Enriched from spoke accounts: ${enrichedVpcs} VPCs, ${enrichedTgws} TGWs, ${enrichedTgwAtts} TGW attachments, ${enrichedVpcRts} VPC route tables`);
  }

  const dxStatus = dxStatusFrom(dxProbe, hasDx);
  topology.dxStatus = dxStatus;
  // A partly denied Direct Connect must not drive a score from fragments of data.
  if (dxStatus.state === 'unavailable') stripDxData(topology);

  // Attach last, so it captures issues from every phase including the spoke-
  // account enrichment above. Only set when non-empty: an empty array and
  // `undefined` both mean "nothing known to have failed", and leaving the field
  // off keeps a clean fetch byte-identical to what snapshots produced before
  // this existed.
  if (fetchIssues.length > 0) {
    topology.fetchIssues = fetchIssues;
    console.warn(
      `[AWS] Topology loaded with ${fetchIssues.length} issue(s): ${fetchIssues.map((i) => i.label).join(', ')}`,
    );
  }

  return topology;
}
