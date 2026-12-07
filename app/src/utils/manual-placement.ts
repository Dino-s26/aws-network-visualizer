// Cards the user moved and boxes that grew by hand keep their place when the
// canvas lays itself out again (expanding or collapsing a group rebuilds every
// position). Kept in memory only: a browser refresh, a new scan, sign-out or a
// snapshot load starts from the automatic layout again.

import type { DxNode } from '../types/topology';

export interface ManualPlacement {
  /** Parent the position is relative to, so a card is never placed inside the wrong box. */
  parentId?: string;
  position?: { x: number; y: number };
  width?: number;
  height?: number;
}

export type ManualPlacements = Map<string, ManualPlacement>;

/** Remember where cards were dragged to. `nodes` gives each card's current parent. */
export function recordPositions(
  placements: ManualPlacements,
  changes: { id: string; position: { x: number; y: number } }[],
  nodes: DxNode[],
): ManualPlacements {
  const next = new Map(placements);
  for (const c of changes) {
    const parentId = nodes.find((n) => n.id === c.id)?.parentId;
    next.set(c.id, { ...next.get(c.id), parentId, position: { x: c.position.x, y: c.position.y } });
  }
  return next;
}

/** Remember the size a box was resized or grown to. */
export function recordSizes(
  placements: ManualPlacements,
  changes: { id: string; width: number; height: number }[],
): ManualPlacements {
  const next = new Map(placements);
  for (const c of changes) next.set(c.id, { ...next.get(c.id), width: c.width, height: c.height });
  return next;
}

function layoutSize(n: DxNode, key: 'width' | 'height'): number {
  const fromStyle = n.style?.[key];
  const dataKey = key === 'width' ? 'containerWidth' : 'containerHeight';
  return n[key] ?? (typeof fromStyle === 'number' ? fromStyle : undefined) ?? (n.data[dataKey] as number | undefined) ?? 0;
}

/**
 * Put remembered positions and sizes back onto a fresh layout. A position is used
 * only while the card still sits in the same parent. A box never shrinks below
 * what the new layout needs, so an expanded group still fits inside it.
 */
export function applyManualPlacement(nodes: DxNode[], placements: ManualPlacements): DxNode[] {
  if (placements.size === 0) return nodes;
  return nodes.map((n) => {
    const p = placements.get(n.id);
    if (!p) return n;
    let out = n;
    if (p.position && p.parentId === n.parentId) out = { ...out, position: { ...p.position } };
    if (p.width != null && p.height != null) {
      const w = Math.max(p.width, layoutSize(n, 'width'));
      const h = Math.max(p.height, layoutSize(n, 'height'));
      out = {
        ...out,
        width: w,
        height: h,
        style: { ...out.style, width: w, height: h },
        data: { ...out.data, containerWidth: w, containerHeight: h },
      };
    }
    return out;
  });
}
