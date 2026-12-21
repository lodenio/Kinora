import dagre from 'dagre';
import type { Node, Edge } from '@xyflow/react';
import type { FamilyMember } from '../types/member';
import type { Relationship } from '../types/relationship';

// Compact circular avatar dimensions
const NODE_WIDTH = 96;
const NODE_HEIGHT = 96;

export interface LayoutOptions {
  direction?: 'TB' | 'LR';
  nodeSeparation?: number;
  rankSeparation?: number;
}

/**
 * Calculates hierarchical generation layout for members & relationships using Dagre
 */
export function getTreeLayout(
  members: FamilyMember[],
  relationships: Relationship[],
  options: LayoutOptions = {}
): { nodes: Node[]; edges: Edge[] } {
  const { direction = 'TB', nodeSeparation = 45, rankSeparation = 85 } = options;

  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({
    rankdir: direction,
    nodesep: nodeSeparation,
    ranksep: rankSeparation,
    marginx: 30,
    marginy: 30,
  });

  // 1. Add nodes to Dagre
  members.forEach((member) => {
    dagreGraph.setNode(member.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  });

  // 2. Add edges to Dagre
  const parentByChild = new Map<string, string>();
  relationships.forEach((rel) => {
    if (rel.type === 'parent-child') {
      dagreGraph.setEdge(rel.sourceId, rel.targetId, { weight: 2 });
      if (!parentByChild.has(rel.targetId)) {
        parentByChild.set(rel.targetId, rel.sourceId);
      }
    } else if (rel.type === 'spouse') {
      dagreGraph.setEdge(rel.sourceId, rel.targetId, { weight: 1 });
    }
  });

  // Group explicit sibling links on the same generation rank via parent or virtual root
  const siblingRels = relationships.filter((r) => r.type === 'sibling');
  if (siblingRels.length > 0) {
    // Union-Find / connected components for siblings without parents
    const adj = new Map<string, Set<string>>();
    siblingRels.forEach((rel) => {
      if (!adj.has(rel.sourceId)) adj.set(rel.sourceId, new Set());
      if (!adj.has(rel.targetId)) adj.set(rel.targetId, new Set());
      adj.get(rel.sourceId)!.add(rel.targetId);
      adj.get(rel.targetId)!.add(rel.sourceId);
    });

    const visited = new Set<string>();
    let groupIdx = 0;

    for (const startId of adj.keys()) {
      if (visited.has(startId)) continue;
      const component: string[] = [];
      const queue = [startId];
      visited.add(startId);

      while (queue.length > 0) {
        const curr = queue.shift()!;
        component.push(curr);
        for (const next of adj.get(curr) || []) {
          if (!visited.has(next)) {
            visited.add(next);
            queue.push(next);
          }
        }
      }

      // Use an existing parent in the component if any, otherwise a virtual parent node
      const sharedParent = component
        .map((id) => parentByChild.get(id))
        .find((p): p is string => Boolean(p));

      if (sharedParent) {
        component.forEach((id) => {
          if (!parentByChild.has(id)) {
            dagreGraph.setEdge(sharedParent, id, { weight: 1 });
          }
        });
      } else {
        const virtualId = `__sibling_group_${groupIdx++}`;
        dagreGraph.setNode(virtualId, { width: 1, height: 1 });
        component.forEach((id) => {
          dagreGraph.setEdge(virtualId, id, { weight: 1 });
        });
      }
    }
  }

  // 3. Compute layout
  dagre.layout(dagreGraph);

  // 4. Transform into React Flow Nodes
  const posById = new Map<string, { x: number; y: number }>();
  const nodes: Node[] = members.map((member) => {
    const nodeWithPosition = dagreGraph.node(member.id);
    const pos = {
      x: (nodeWithPosition?.x ?? 0) - NODE_WIDTH / 2,
      y: (nodeWithPosition?.y ?? 0) - NODE_HEIGHT / 2,
    };
    posById.set(member.id, pos);
    return {
      id: member.id,
      type: 'member',
      position: pos,
      data: {
        member,
      },
    };
  });

  // 5. Transform into React Flow Edges with organic Curved Bezier Lines
  const edges: Edge[] = relationships.map((rel) => {
    const isSpouse = rel.type === 'spouse';
    const isSibling = rel.type === 'sibling';

    if (isSibling) {
      const sourceX = posById.get(rel.sourceId)?.x ?? 0;
      const targetX = posById.get(rel.targetId)?.x ?? 0;
      const leftToRight = sourceX <= targetX;
      return {
        id: rel.id,
        source: leftToRight ? rel.sourceId : rel.targetId,
        target: leftToRight ? rel.targetId : rel.sourceId,
        sourceHandle: 'right',
        targetHandle: 'left',
        type: 'default',
        style: {
          stroke: 'oklch(65% 0.14 150)',
          strokeWidth: 2,
          strokeDasharray: '6,3',
        },
        data: {
          relationship: rel,
        },
      };
    }

    return {
      id: rel.id,
      source: rel.sourceId,
      target: rel.targetId,
      sourceHandle: isSpouse ? 'right' : 'bottom',
      targetHandle: isSpouse ? 'left' : 'top',
      type: 'default', // Smooth Cubic Bezier Curves
      animated: isSpouse,
      style: {
        stroke: isSpouse ? 'oklch(68% 0.18 28)' : 'oklch(74% 0.17 68)',
        strokeWidth: isSpouse ? 2 : 2.5,
        strokeDasharray: isSpouse ? '4,4' : undefined,
      },
      data: {
        relationship: rel,
      },
    };
  });

  return { nodes, edges };
}
