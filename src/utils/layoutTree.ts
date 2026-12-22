import dagre from 'dagre';
import type { Node, Edge } from '@xyflow/react';
import type { FamilyMember } from '../types/member';
import type { Relationship } from '../types/relationship';

// Circular avatar (64x64) inside w-24 (96px) container + name & optional maiden name below
const NODE_WIDTH = 96;
const NODE_HEIGHT = 122;
const SPOUSE_GAP = 42;

export interface LayoutOptions {
  direction?: 'TB' | 'LR';
  nodeSeparation?: number;
  rankSeparation?: number;
}

/**
 * Calculates hierarchical generation layout for members & relationships using Dagre.
 * Spouses are grouped into horizontal couple units so partners share the same rank
 * and stay adjacent, and sibling links share the same generation tier.
 */
export function getTreeLayout(
  members: FamilyMember[],
  relationships: Relationship[],
  options: LayoutOptions = {}
): { nodes: Node[]; edges: Edge[] } {
  const { direction = 'TB', nodeSeparation = 48, rankSeparation = 72 } = options;
  const isVertical = direction === 'TB';

  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({
    rankdir: direction,
    nodesep: nodeSeparation,
    ranksep: rankSeparation,
    marginx: 30,
    marginy: 30,
  });

  // 1. Group connected spouses into horizontal (or vertical for LR) partner units
  const spouseAdj = new Map<string, string[]>();
  relationships.forEach((rel) => {
    if (rel.type === 'spouse') {
      const aList = spouseAdj.get(rel.sourceId) || [];
      aList.push(rel.targetId);
      spouseAdj.set(rel.sourceId, aList);

      const bList = spouseAdj.get(rel.targetId) || [];
      bList.push(rel.sourceId);
      spouseAdj.set(rel.targetId, bList);
    }
  });

  const memberToGroup = new Map<string, string>();
  const groups: { id: string; memberIds: string[] }[] = [];
  const visitedMembers = new Set<string>();

  members.forEach((member) => {
    if (visitedMembers.has(member.id)) return;
    const component: string[] = [];
    const queue: string[] = [member.id];
    visitedMembers.add(member.id);

    while (queue.length > 0) {
      const curr = queue.shift()!;
      component.push(curr);
      for (const partnerId of spouseAdj.get(curr) || []) {
        if (!visitedMembers.has(partnerId)) {
          visitedMembers.add(partnerId);
          queue.push(partnerId);
        }
      }
    }

    const groupId = component.length === 1 ? component[0] : `__spouse_group_${groups.length}`;
    component.forEach((id) => memberToGroup.set(id, groupId));
    groups.push({ id: groupId, memberIds: component });
  });

  // 2. Add couple/single nodes to Dagre
  groups.forEach((group) => {
    const count = group.memberIds.length;
    const width = isVertical
      ? count * NODE_WIDTH + (count - 1) * SPOUSE_GAP
      : NODE_WIDTH;
    const height = isVertical
      ? NODE_HEIGHT
      : count * NODE_HEIGHT + (count - 1) * SPOUSE_GAP;
    dagreGraph.setNode(group.id, { width, height });
  });

  // 3. Add parent-child edges between Dagre groups (deduplicated)
  const parentGroupByChildGroup = new Map<string, string>();
  const addedEdges = new Set<string>();

  const addDagreEdge = (sourceGroup: string, targetGroup: string, weight: number) => {
    if (sourceGroup === targetGroup) return;
    const key = `${sourceGroup}->${targetGroup}`;
    if (addedEdges.has(key)) return;
    addedEdges.add(key);
    dagreGraph.setEdge(sourceGroup, targetGroup, { weight });
  };

  relationships.forEach((rel) => {
    if (rel.type === 'parent-child') {
      const sourceGroup = memberToGroup.get(rel.sourceId);
      const targetGroup = memberToGroup.get(rel.targetId);
      if (sourceGroup && targetGroup && sourceGroup !== targetGroup) {
        addDagreEdge(sourceGroup, targetGroup, 2);
        if (!parentGroupByChildGroup.has(targetGroup)) {
          parentGroupByChildGroup.set(targetGroup, sourceGroup);
        }
      }
    }
  });

  // 4. Keep explicit sibling links on the same generation rank via shared or virtual parent
  const siblingRels = relationships.filter((r) => r.type === 'sibling');
  if (siblingRels.length > 0) {
    const sibAdj = new Map<string, Set<string>>();
    siblingRels.forEach((rel) => {
      const gA = memberToGroup.get(rel.sourceId);
      const gB = memberToGroup.get(rel.targetId);
      if (!gA || !gB || gA === gB) return;
      if (!sibAdj.has(gA)) sibAdj.set(gA, new Set());
      if (!sibAdj.has(gB)) sibAdj.set(gB, new Set());
      sibAdj.get(gA)!.add(gB);
      sibAdj.get(gB)!.add(gA);
    });

    const visitedGroups = new Set<string>();
    let sibGroupIdx = 0;

    for (const startGroup of sibAdj.keys()) {
      if (visitedGroups.has(startGroup)) continue;
      const component: string[] = [];
      const queue = [startGroup];
      visitedGroups.add(startGroup);

      while (queue.length > 0) {
        const curr = queue.shift()!;
        component.push(curr);
        for (const next of sibAdj.get(curr) || []) {
          if (!visitedGroups.has(next)) {
            visitedGroups.add(next);
            queue.push(next);
          }
        }
      }

      const sharedParent = component
        .map((gid) => parentGroupByChildGroup.get(gid))
        .find((p): p is string => Boolean(p));

      if (sharedParent) {
        component.forEach((gid) => {
          if (!parentGroupByChildGroup.has(gid)) {
            addDagreEdge(sharedParent, gid, 1);
          }
        });
      } else {
        const virtualId = `__sibling_group_${sibGroupIdx++}`;
        dagreGraph.setNode(virtualId, { width: 1, height: 1 });
        component.forEach((gid) => {
          addDagreEdge(virtualId, gid, 1);
        });
      }
    }
  }

  // 5. Compute layout
  dagre.layout(dagreGraph);

  // 6. Unpack groups into individual React Flow Nodes
  const posById = new Map<string, { x: number; y: number }>();
  const memberById = new Map(members.map((m) => [m.id, m]));
  const nodes: Node[] = [];

  groups.forEach((group) => {
    const groupNode = dagreGraph.node(group.id);
    const groupWidth = groupNode?.width ?? NODE_WIDTH;
    const groupHeight = groupNode?.height ?? NODE_HEIGHT;
    const startX = (groupNode?.x ?? 0) - groupWidth / 2;
    const startY = (groupNode?.y ?? 0) - groupHeight / 2;

    group.memberIds.forEach((memberId, index) => {
      const member = memberById.get(memberId);
      if (!member) return;
      const pos = isVertical
        ? { x: startX + index * (NODE_WIDTH + SPOUSE_GAP), y: startY }
        : { x: startX, y: startY + index * (NODE_HEIGHT + SPOUSE_GAP) };

      posById.set(memberId, pos);
      nodes.push({
        id: member.id,
        type: 'member',
        position: pos,
        data: {
          member,
        },
      });
    });
  });

  // 7. Transform into React Flow Edges with dynamic horizontal handle orientation
  const edges: Edge[] = relationships.map((rel) => {
    const isSpouse = rel.type === 'spouse';
    const isSibling = rel.type === 'sibling';

    if (isSpouse || isSibling) {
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
        animated: isSpouse,
        style: isSpouse
          ? {
              stroke: 'oklch(68% 0.18 28)',
              strokeWidth: 2,
              strokeDasharray: '4,4',
            }
          : {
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
      sourceHandle: 'bottom',
      targetHandle: 'top',
      type: 'default', // Smooth Cubic Bezier Curves
      animated: false,
      style: {
        stroke: 'oklch(74% 0.17 68)',
        strokeWidth: 2.5,
      },
      data: {
        relationship: rel,
      },
    };
  });

  return { nodes, edges };
}
