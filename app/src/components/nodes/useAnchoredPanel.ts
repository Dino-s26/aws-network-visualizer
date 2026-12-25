import { useCallback, useEffect, useRef, useState } from 'react';
import { useReactFlow, useViewport } from '@xyflow/react';

export interface Point {
  x: number;
  y: number;
}

/** Gap between the bottom of the card and a panel below it, in canvas units. */
const PANEL_GAP = 4;
/** Gap between the right edge of the card and a panel beside it, in canvas units. */
const SIDE_GAP = 12;

/**
 * Turn a pointer drag (screen pixels) into an offset in canvas units, so the
 * dragged distance scales with zoom like the card the panel belongs to.
 */
export function dragToCanvasOffset(start: Point, dxPx: number, dyPx: number, zoom: number): Point {
  return { x: start.x + dxPx / zoom, y: start.y + dyPx / zoom };
}

/**
 * Position for a floating panel pinned to a node: under its right edge
 * ('below', the default) or beside it with tops aligned ('right').
 *
 * The panel is portalled to document.body with `position: fixed`, so it needs
 * window coordinates. flowToScreenPosition includes the canvas's own place on
 * the page (below the top bar, beside any split pane) and the zoom, so the
 * panel stays on its card while zooming. The drag offset is kept in canvas
 * units for the same reason.
 *
 * baseWidth is the panel's unscaled width. Only 'below' needs it, to line up
 * the right edges.
 */
export function useAnchoredPanel(nodeId: string, baseWidth: number, placement: 'below' | 'right' = 'below') {
  const { getNode, flowToScreenPosition } = useReactFlow();
  // Subscribing re-renders the panel on every pan and zoom.
  const viewport = useViewport();

  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; startOff: Point; zoom: number } | null>(null);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      setOffset(dragToCanvasOffset(d.startOff, e.clientX - d.startX, e.clientY - d.startY, d.zoom));
    };
    const onUp = () => { dragRef.current = null; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, []);

  const onDragStart = useCallback((e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, startOff: offset, zoom: viewport.zoom };
  }, [offset, viewport.zoom]);

  const node = getNode(nodeId);
  let position: { left: number; top: number } | null = null;
  if (node) {
    // Absolute canvas position: walk up the parent chain.
    let absX = node.position.x;
    let absY = node.position.y;
    let current = node;
    while (current.parentId) {
      const parent = getNode(current.parentId);
      if (!parent) break;
      absX += parent.position.x;
      absY += parent.position.y;
      current = parent as typeof current;
    }
    const nodeWidth = node.measured?.width ?? node.width ?? 160;
    const nodeHeight = node.measured?.height ?? node.height ?? 60;
    const anchor = placement === 'right'
      ? { x: absX + nodeWidth + SIDE_GAP, y: absY }
      : { x: absX + nodeWidth - baseWidth, y: absY + nodeHeight + PANEL_GAP };
    const screen = flowToScreenPosition({ x: anchor.x + offset.x, y: anchor.y + offset.y });
    position = { left: screen.x, top: screen.y };
  }

  return { position, zoom: viewport.zoom, onDragStart };
}
