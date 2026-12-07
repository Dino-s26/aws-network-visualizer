// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import type { NodeProps } from '@xyflow/react';
import { VpcGroupNode } from '../nodes/VpcGroupNode';
import { useTopologyStore } from '../../store/topology-store';

// Only the handle is drawn from React Flow; a stub keeps the test free of a flow provider.
vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
}));

// Documentation ranges only (RFC 5737).
const props = {
  id: 'vpcgroup-g1',
  data: {
    label: '2 VPCs',
    details: { groupKey: 'g1' },
    vpcChildren: [
      { vpcId: 'vpc-0a1b2c3d', name: 'app-vpc', cidr: '198.51.100.0/24', state: 'available' },
      { vpcId: 'vpc-0e1f2a3b', name: 'vpc-0e1f2a3b', cidr: '203.0.113.0/24', state: 'available' },
    ],
  },
} as unknown as NodeProps;

describe('VpcGroupNode table view', () => {
  beforeEach(() => {
    useTopologyStore.setState({ theme: 'dark', redactMode: false, vpcGroupViewMode: new Map([['g1', 'table']]) });
  });
  afterEach(cleanup);

  it('shows real CIDRs when hide mode is off', () => {
    render(<VpcGroupNode {...props} />);
    expect(screen.getByText('198.51.100.0/24')).toBeTruthy();
    expect(screen.getByText('vpc-0e1f2a3b')).toBeTruthy();
  });

  it('masks CIDRs, id-shaped names and their hover text when hide mode is on', () => {
    useTopologyStore.setState({ redactMode: true });
    const { container } = render(<VpcGroupNode {...props} />);
    const html = container.innerHTML;
    for (const secret of ['198.51.100.0', '203.0.113.0', 'vpc-0e1f2a3b']) {
      expect(html, secret).not.toContain(secret);
    }
    // A plain name is not an identifier and stays readable.
    expect(screen.getByText('app-vpc')).toBeTruthy();
  });

  it('scrolls the VPC list with the wheel instead of zooming the canvas', () => {
    render(<VpcGroupNode {...props} />);
    const scroller = screen.getByText('app-vpc').closest('.overflow-y-auto') as HTMLElement;
    // React Flow skips wheel zoom on elements marked nowheel, so the list scrolls.
    expect(scroller.classList.contains('nowheel')).toBe(true);
  });
});
