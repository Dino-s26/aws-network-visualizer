// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { CloudWanRoutePanel } from '../nodes/CloudWanRoutePanel';
import type { CloudWanSegmentRoutes } from '../../types/aws-resources';

// A canvas that sits below the top bar and beside a split pane, like the real one.
const CANVAS = { left: 200, top: 50 };
const view = { x: 0, y: 0, zoom: 1 };

vi.mock('@xyflow/react', () => ({
  useViewport: () => view,
  useReactFlow: () => ({
    getNode: (id: string) =>
      id === 'parent'
        ? { position: { x: 100, y: 100 } }
        : { position: { x: 20, y: 30 }, parentId: 'parent', measured: { width: 400, height: 100 } },
    flowToScreenPosition: (p: { x: number; y: number }) => ({
      x: p.x * view.zoom + view.x + CANVAS.left,
      y: p.y * view.zoom + view.y + CANVAS.top,
    }),
  }),
}));

const routes: CloudWanSegmentRoutes[] = [
  {
    segmentName: 'prod',
    edgeLocation: 'us-east-1',
    routes: [
      {
        destinationCidrBlock: '10.0.0.0/16',
        destinations: [],
        type: 'propagated',
        state: 'active',
      },
    ],
  },
];

function renderPanel() {
  return render(<CloudWanRoutePanel segmentRoutes={routes} onClose={() => {}} nodeId="core" />);
}

function panelEl(): HTMLElement {
  return screen.getByText('Cloud WAN Routes').closest('.fixed') as HTMLElement;
}

function pos() {
  const el = panelEl();
  return { left: parseFloat(el.style.left), top: parseFloat(el.style.top) };
}

describe('CloudWanRoutePanel position', () => {
  afterEach(() => {
    cleanup();
    view.zoom = 1;
  });

  it('opens under the right edge of its card, including the canvas offset', () => {
    renderPanel();
    // Card spans x 120..520, bottom at y 230; the panel is 340 wide and 4 below.
    expect(pos()).toEqual({ left: 180 + CANVAS.left, top: 234 + CANVAS.top });
  });

  it('stays on its card at every zoom after a drag', () => {
    const { rerender } = renderPanel();
    view.zoom = 2;
    rerender(<CloudWanRoutePanel segmentRoutes={routes} onClose={() => {}} nodeId="core" />);
    fireEvent.pointerDown(screen.getByText('Cloud WAN Routes'), { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 40 });
    fireEvent.pointerUp(window);
    // 100px at zoom 2 is 50 canvas units, 40px is 20.
    for (const zoom of [2, 1, 0.5]) {
      view.zoom = zoom;
      rerender(<CloudWanRoutePanel segmentRoutes={routes} onClose={() => {}} nodeId="core" />);
      expect(pos()).toEqual({
        left: (180 + 50) * zoom + CANVAS.left,
        top: (234 + 20) * zoom + CANVAS.top,
      });
    }
  });
});
