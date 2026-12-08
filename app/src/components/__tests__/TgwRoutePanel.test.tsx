// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { TgwRoutePanel } from '../nodes/TgwRoutePanel';
import type { TgwRouteTableWithRoutes } from '../../types/aws-resources';

vi.mock('@xyflow/react', () => ({
  useViewport: () => ({ x: 0, y: 0, zoom: 1 }),
  useReactFlow: () => ({
    getNode: () => ({ position: { x: 0, y: 0 }, measured: { width: 160, height: 60 } }),
    flowToScreenPosition: (p: { x: number; y: number }) => p,
  }),
}));

function table(propagationCount: number, disabled = 0): TgwRouteTableWithRoutes {
  return {
    routeTable: {
      transitGatewayRouteTableId: 'tgw-rtb-1',
      transitGatewayId: 'tgw-1',
      state: 'available',
      defaultAssociationRouteTable: true,
      defaultPropagationRouteTable: true,
      tags: { Name: 'main' },
    },
    routes: [
      {
        destinationCidrBlock: '10.0.0.0/16',
        transitGatewayAttachments: [{ transitGatewayAttachmentId: 'a-0', resourceType: 'vpc', resourceId: 'vpc-0' }],
        type: 'propagated',
        state: 'active',
      },
    ],
    propagations: Array.from({ length: propagationCount }, (_, i) => ({
      transitGatewayAttachmentId: `a-${i}`,
      resourceId: `vpc-${i}`,
      resourceType: 'vpc',
      state: i < disabled ? 'disabled' : 'enabled',
    })),
  };
}

describe('TgwRoutePanel propagations', () => {
  afterEach(cleanup);

  it('shows one attachments chip instead of a chip per attachment', () => {
    render(<TgwRoutePanel routeTables={[table(24, 2)]} onClose={() => {}} nodeId="n1" />);
    const chip = screen.getByRole('button', { name: 'Show 24 propagating attachments' });
    expect(chip.textContent).toContain('24 attachments (2 off)');
    expect(screen.queryByTestId('tgw-propagation-list')).toBeNull();
  });

  it('opens a capped scroll list that does not zoom the canvas', () => {
    render(<TgwRoutePanel routeTables={[table(24)]} onClose={() => {}} nodeId="n1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Show 24 propagating attachments' }));
    const list = screen.getByTestId('tgw-propagation-list');
    expect(list.children).toHaveLength(24);
    expect(list.className).toContain('nowheel');
    expect(list.style.overflowY).toBe('auto');
    expect(list.style.maxHeight).toBe('64px');
    fireEvent.click(screen.getByRole('button', { name: 'Hide propagating attachments' }));
    expect(screen.queryByTestId('tgw-propagation-list')).toBeNull();
  });

  it('keeps the route list inside the box', () => {
    render(<TgwRoutePanel routeTables={[table(1)]} onClose={() => {}} nodeId="n1" />);
    expect(screen.getByRole('button', { name: 'Show 1 propagating attachments' }).textContent).toContain('1 attachment');
    const route = screen.getByText('10.0.0.0/16');
    const scroller = route.closest('.nowheel') as HTMLElement;
    expect(parseFloat(scroller.style.minHeight)).toBe(0);
    expect((scroller.parentElement as HTMLElement).style.overflow).toBe('hidden');
  });

  it('still says when nothing propagates', () => {
    render(<TgwRoutePanel routeTables={[table(0)]} onClose={() => {}} nodeId="n1" />);
    expect(screen.getByText(/nothing — routes here must be static/)).toBeTruthy();
  });
});
