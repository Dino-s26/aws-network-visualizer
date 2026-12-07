import { describe, it, expect, beforeEach } from 'vitest';
import { applyManualPlacement, recordPositions, recordSizes } from '../manual-placement';
import { useTopologyStore } from '../../store/topology-store';
import type { DxNode } from '../../types/topology';

function node(id: string, x: number, y: number, extra: Partial<DxNode> = {}): DxNode {
  return { id, type: 'vpc', position: { x, y }, data: { category: 'vpc', label: id }, ...extra } as DxNode;
}

describe('manual placement', () => {
  it('puts a dragged card back where the user left it after a relayout', () => {
    const before = [node('region-a', 0, 0), node('vpc-1', 10, 10, { parentId: 'region-a' })];
    const placements = recordPositions(new Map(), [{ id: 'vpc-1', position: { x: 300, y: 40 } }], before);
    // A relayout (expand/collapse) puts the card back at its automatic spot.
    const relaid = [node('region-a', 0, 0), node('vpc-1', 12, 90, { parentId: 'region-a' })];
    const out = applyManualPlacement(relaid, placements);
    expect(out[1].position).toEqual({ x: 300, y: 40 });
    expect(out[0]).toBe(relaid[0]);
  });

  it('ignores a remembered position once the card sits in another box', () => {
    const placements = recordPositions(new Map(), [{ id: 'vpc-1', position: { x: 300, y: 40 } }], [node('vpc-1', 0, 0, { parentId: 'region-a' })]);
    const relaid = [node('vpc-1', 12, 90, { parentId: 'region-b' })];
    expect(applyManualPlacement(relaid, placements)[0].position).toEqual({ x: 12, y: 90 });
  });

  it('keeps a grown box but never shrinks it below what the layout needs', () => {
    const placements = recordSizes(new Map(), [{ id: 'region-a', width: 900, height: 400 }]);
    const small = applyManualPlacement([node('region-a', 0, 0, { width: 600, height: 300 })], placements)[0];
    expect([small.width, small.height]).toEqual([900, 400]);
    expect(small.style).toMatchObject({ width: 900, height: 400 });
    expect(small.data.containerWidth).toBe(900);
    // An expanded group made the layout taller than the remembered size.
    const tall = applyManualPlacement([node('region-a', 0, 0, { width: 600, height: 700 })], placements)[0];
    expect([tall.width, tall.height]).toEqual([900, 700]);
  });

  it('leaves the layout alone when nothing was moved', () => {
    const nodes = [node('vpc-1', 1, 2)];
    expect(applyManualPlacement(nodes, new Map())).toBe(nodes);
  });
});

describe('store keeps manual placement until a new scan', () => {
  beforeEach(() => {
    useTopologyStore.setState({
      importedSnapshot: null,
      manualPlacements: new Map(),
      currentNodes: [node('region-a', 0, 0, { width: 600, height: 300 }), node('vpc-1', 10, 10, { parentId: 'region-a' })],
      recommendedNodes: [],
      recommendedCurrentNodes: [],
    });
  });

  it('records drags and box growth', () => {
    const s = useTopologyStore.getState();
    s.updateNodePositions([{ id: 'vpc-1', position: { x: 50, y: 60 } }]);
    s.updateNodeDimensions([{ id: 'region-a', width: 800, height: 300 }]);
    const p = useTopologyStore.getState().manualPlacements;
    expect(p.get('vpc-1')).toEqual({ parentId: 'region-a', position: { x: 50, y: 60 } });
    expect(p.get('region-a')).toEqual({ width: 800, height: 300 });
  });

  it('does not remember a size that did not change', () => {
    useTopologyStore.getState().updateNodeDimensions([{ id: 'region-a', width: 600, height: 300 }]);
    expect(useTopologyStore.getState().manualPlacements.size).toBe(0);
  });

  it('forgets everything on sign-out or a new scan', () => {
    useTopologyStore.getState().updateNodePositions([{ id: 'vpc-1', position: { x: 50, y: 60 } }]);
    useTopologyStore.getState().clearManualPlacements();
    expect(useTopologyStore.getState().manualPlacements.size).toBe(0);
    useTopologyStore.getState().updateNodePositions([{ id: 'vpc-1', position: { x: 50, y: 60 } }]);
    useTopologyStore.getState().resetTopology();
    expect(useTopologyStore.getState().manualPlacements.size).toBe(0);
  });
});
