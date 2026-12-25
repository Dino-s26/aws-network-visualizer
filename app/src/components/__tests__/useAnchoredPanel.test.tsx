// @vitest-environment happy-dom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useAnchoredPanel, dragToCanvasOffset } from '../nodes/useAnchoredPanel';

// A canvas that sits 50px below the top of the page and 200px from the left,
// like the real one under the top bar and beside a split pane.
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

function Probe({ placement }: { placement?: 'below' | 'right' }) {
  const { position, onDragStart } = useAnchoredPanel('child', 360, placement);
  if (!position) return null;
  return (
    <div data-testid="panel" style={{ left: position.left, top: position.top }} onPointerDown={onDragStart} />
  );
}

function at(zoom: number) {
  view.zoom = zoom;
}

function pos() {
  const el = screen.getByTestId('panel');
  return { left: parseFloat(el.style.left), top: parseFloat(el.style.top) };
}

describe('useAnchoredPanel', () => {
  afterEach(() => {
    cleanup();
    at(1);
  });

  it('turns a screen drag into canvas units', () => {
    expect(dragToCanvasOffset({ x: 10, y: 0 }, 100, -50, 2)).toEqual({ x: 60, y: -25 });
  });

  it('pins the panel under the card, including the canvas offset', () => {
    render(<Probe />);
    // Card spans x 120..520, bottom at y 230; panel is 360 wide, 4 below.
    expect(pos()).toEqual({ left: 160 + CANVAS.left, top: 234 + CANVAS.top });
  });

  it('puts a right panel beside the card, tops aligned, through zoom and drag', () => {
    const { rerender } = render(<Probe placement="right" />);
    // Card spans x 120..520, top at y 130; 12 to the right.
    expect(pos()).toEqual({ left: 532 + CANVAS.left, top: 130 + CANVAS.top });

    at(2);
    rerender(<Probe placement="right" />);
    fireEvent.pointerDown(screen.getByTestId('panel'), { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 40 });
    fireEvent.pointerUp(window);
    expect(pos()).toEqual({ left: (532 + 50) * 2 + CANVAS.left, top: (130 + 20) * 2 + CANVAS.top });
  });

  it('keeps a dragged panel on the card when zooming', () => {
    const { rerender } = render(<Probe />);
    at(2);
    rerender(<Probe />);
    const panel = screen.getByTestId('panel');
    fireEvent.pointerDown(panel, { clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 40 });
    fireEvent.pointerUp(window);
    // 100px at zoom 2 is 50 canvas units.
    expect(pos()).toEqual({ left: (160 + 50) * 2 + CANVAS.left, top: (234 + 20) * 2 + CANVAS.top });

    at(0.5);
    rerender(<Probe />);
    expect(pos()).toEqual({ left: (160 + 50) * 0.5 + CANVAS.left, top: (234 + 20) * 0.5 + CANVAS.top });
  });
});
