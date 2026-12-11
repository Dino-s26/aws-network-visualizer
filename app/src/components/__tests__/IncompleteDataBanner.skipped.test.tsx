// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { IncompleteDataBanner } from '../IncompleteDataBanner';
import { useTopologyStore } from '../../store/topology-store';
import type { FetchIssue, TopologyData } from '../../types/topology';

// Made-up identifiers only.
const CALLER = 'arn:aws:sts::111122223333:assumed-role/AWSReservedSSO_Demo_0123456789abcdef/jane.doe@example.com';
const scp = (action: string) =>
  `User: ${CALLER} is not authorized to perform: ${action} with an explicit deny in a service control policy: arn:aws:organizations::999988887777:policy/o-demo123456/service_control_policy/p-demo1234`;
// Labels as fetch-topology.ts writes them for one region; 7 calls, as in a real SCP region block.
const CALLS = ['VPCs', 'VpnGateways', 'TransitGateways', 'TGWAttachments', 'VpcPeerings', 'VpcRouteTables', 'CustomerGateways'];
const blocked = (region: string): FetchIssue[] =>
  CALLS.map((c) => ({ label: `${region}/${c}`, kind: 'failed', message: scp(`ec2:Describe${c}`) }));

function setTopology(issues: FetchIssue[]) {
  useTopologyStore.setState({
    topologyData: { fetchIssues: issues } as unknown as TopologyData,
    isLoading: false,
    error: null,
  } as never);
}

beforeEach(() => {
  useTopologyStore.setState({ topologyData: null, isLoading: false, error: null } as never);
});
afterEach(() => cleanup());

describe('IncompleteDataBanner: regions skipped by an organization policy', () => {
  it('shows a calm, collapsed note instead of the warning', () => {
    setTopology(blocked('ap-southeast-1'));
    const { container } = render(<IncompleteDataBanner />);
    expect(screen.getByText('Skipped: some regions are blocked by your organization policy. See Details.')).toBeTruthy();
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.textContent).not.toContain('Topology may be incomplete');
    expect(container.textContent).not.toContain('⚠');
    // Starts collapsed: one line and a Details button.
    expect(screen.getByRole('button', { name: 'Details' }).getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('may be inaccurate');
  });

  it('opens to the cause, the scope hint and the calls', () => {
    setTopology(blocked('ap-southeast-1'));
    const { container } = render(<IncompleteDataBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(container.textContent).toContain('cover the regions that loaded');
    expect(container.textContent).toContain('leave it out of the region scope');
    expect(screen.getByText(/Blocked by an organization policy: 7 calls in ap-southeast-1/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7 technical details' }));
    expect(screen.getByText('ap-southeast-1/VPCs')).toBeTruthy();
    // Still masked by default.
    expect(container.textContent).not.toContain('111122223333');
    expect(container.textContent).not.toContain('jane.doe@example.com');
  });

  it('keeps the headline short and lists each region under Details', () => {
    setTopology([...blocked('sa-east-1'), ...blocked('ap-southeast-1')]);
    const { container } = render(<IncompleteDataBanner />);
    expect(screen.getByText('Skipped: some regions are blocked by your organization policy. See Details.')).toBeTruthy();
    expect(container.textContent).not.toContain('sa-east-1');
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByText(/Blocked by an organization policy: 14 calls across 2 regions/)).toBeTruthy();
    expect(container.textContent).toContain('ap-southeast-1 (7)');
    expect(container.textContent).toContain('sa-east-1 (7)');
  });

  it('keeps the warning when an SCP block is mixed with an IAM error', () => {
    setTopology([
      ...blocked('ap-southeast-1'),
      {
        label: 'us-east-1/VpcRouteTables',
        kind: 'failed',
        message: 'User: arn:aws:iam::111122223333:user/auditor is not authorized to perform: ec2:DescribeRouteTables because no identity-based policy allows the ec2:DescribeRouteTables action',
      },
    ]);
    render(<IncompleteDataBanner />);
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Topology may be incomplete — 8 resources failed to load/)).toBeTruthy();
    expect(screen.queryByText(/Skipped: some regions are blocked/)).toBeNull();
  });

  it('keeps the warning when only part of a region is blocked', () => {
    setTopology(blocked('ap-southeast-1').filter((i) => !i.label.endsWith('/VPCs')));
    render(<IncompleteDataBanner />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('starts collapsed again when the topology is replaced', () => {
    setTopology(blocked('ap-southeast-1'));
    render(<IncompleteDataBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByRole('button', { name: 'Hide' })).toBeTruthy();
    act(() => setTopology(blocked('ap-southeast-1')));
    expect(screen.getByRole('button', { name: 'Details' })).toBeTruthy();
  });

  it('never uses the banned retry wording', () => {
    setTopology(blocked('ap-southeast-1'));
    const { container } = render(<IncompleteDataBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(container.textContent).not.toMatch(/retry|refresh|re-run/i);
  });
});
