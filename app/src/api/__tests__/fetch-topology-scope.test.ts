import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { AwsCredentials } from '../../types/aws-resources';

// fetchAllTopologyData with every AWS module mocked, to check WHICH regions it
// reads for each scan scope. Fake ids only.
const h = vi.hoisted(() => ({
  vpcRegions: [] as string[],
  describeRegionsCalls: 0,
  enabledRegions: [] as string[],
  dxGateways: [] as { directConnectGatewayId: string }[],
  assocRegions: [] as string[],
  attachmentRegions: [] as string[],
}));

vi.mock('../aws-client', () => ({
  createDxClient: () => ({}),
  createEc2Client: () => ({}),
  createNetworkManagerClient: () => ({}),
  createSsmClient: () => ({}),
  createStsClient: () => ({ send: async () => ({ Account: '111111111111' }) }),
}));
vi.mock('../ec2', () => ({
  fetchEnabledRegions: async () => {
    h.describeRegionsCalls++;
    return h.enabledRegions;
  },
  fetchVpcs: async (_client: unknown, region: string) => {
    h.vpcRegions.push(region);
    return [];
  },
  fetchVpnGateways: async () => [],
  fetchTransitGateways: async () => [],
  fetchTransitGatewayAttachments: async () => [],
  fetchTransitGatewayPeeringAttachments: async () => [],
  fetchVpcPeeringConnections: async () => [],
  fetchVpnConnections: async () => [],
  fetchCustomerGateways: async () => [],
  fetchTgwRouteTablesWithRoutes: async () => [],
  fetchVpcRouteTables: async () => [],
}));
vi.mock('../direct-connect', () => ({
  fetchConnections: async () => [],
  fetchVirtualInterfaces: async () => [],
  fetchDxGateways: async () => h.dxGateways,
  fetchDxGatewayAssociations: async () => h.assocRegions.map((region) => ({ associatedGateway: { region } })),
  fetchDxGatewayAttachmentRegions: async () => h.attachmentRegions,
  fetchLocations: async () => [],
  fetchLags: async () => [],
}));
vi.mock('../cloud-wan', () => ({
  fetchCoreNetworks: async () => [],
  fetchCloudWanAttachments: async () => [],
  fetchCloudWanPeerings: async () => [],
  fetchCloudWanRoutes: async () => new Map(),
}));
vi.mock('../regions', () => ({ fetchRegionNames: async () => new Map() }));
vi.mock('../organizations', () => ({ assumeRoleInAccount: async () => null }));
vi.mock('../cloudwatch-dx', () => ({ fetchBgpPrefixMetrics: async () => new Map() }));
vi.mock('../health-dx', () => ({ fetchDxMaintenanceEvents: async () => [] }));

import { fetchAllTopologyData } from '../fetch-topology';

const creds: AwsCredentials = { accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'secret', region: 'ap-southeast-3' };

beforeEach(() => {
  h.vpcRegions = [];
  h.describeRegionsCalls = 0;
  h.enabledRegions = ['ap-southeast-3', 'us-east-1', 'eu-west-1'];
  h.dxGateways = [{ directConnectGatewayId: 'dxgw-example' }];
  h.assocRegions = ['eu-central-1'];
  h.attachmentRegions = ['us-west-2'];
});

describe('fetchAllTopologyData region scope', () => {
  it('scans only the picked region and never calls DescribeRegions', async () => {
    const t = await fetchAllTopologyData(creds, { dxEnabled: true, regions: ['ap-southeast-3'] });
    expect(h.describeRegionsCalls).toBe(0);
    expect(h.vpcRegions).toEqual(['ap-southeast-3']);
    expect(t.scanScope).toEqual({
      mode: 'selected',
      regions: ['ap-southeast-3'],
      unscanned: ['eu-central-1', 'us-west-2'],
    });
    // Out-of-scope regions are a note, not an error.
    expect(t.fetchIssues ?? []).toEqual([]);
  });

  it('scans every picked region, even one that is not the sign-in region', async () => {
    const t = await fetchAllTopologyData(creds, { dxEnabled: true, regions: ['ap-southeast-1', 'eu-central-1'] });
    expect(h.describeRegionsCalls).toBe(0);
    expect([...h.vpcRegions].sort()).toEqual(['ap-southeast-1', 'eu-central-1']);
    expect(t.scanScope?.unscanned).toEqual(['us-west-2']);
  });

  it('keeps the full sweep for "all": enabled regions plus DX breadcrumbs', async () => {
    const t = await fetchAllTopologyData(creds, { dxEnabled: true, regions: 'all' });
    expect(h.describeRegionsCalls).toBe(1);
    expect([...h.vpcRegions].sort()).toEqual(['ap-southeast-3', 'eu-central-1', 'eu-west-1', 'us-east-1', 'us-west-2']);
    expect(t.scanScope?.mode).toBe('all');
    expect(t.scanScope?.unscanned).toEqual([]);
  });

  it('defaults to the full sweep when no scope is given', async () => {
    await fetchAllTopologyData(creds, { dxEnabled: false });
    expect(h.describeRegionsCalls).toBe(1);
  });
});
