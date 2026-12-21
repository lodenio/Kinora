import type { Relationship } from '../types/relationship';

export type RelativeCategory = 'parent' | 'spouse' | 'child' | 'sibling';

export interface RelationshipValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Returns true if `ancestorId` can reach `descendantId` via one or more `parent-child` edges.
 */
export function isAncestorOf(
  ancestorId: string,
  descendantId: string,
  relationships: Relationship[]
): boolean {
  if (ancestorId === descendantId) return false;

  const childrenMap = new Map<string, string[]>();
  for (const rel of relationships) {
    if (rel.type === 'parent-child') {
      const list = childrenMap.get(rel.sourceId) || [];
      list.push(rel.targetId);
      childrenMap.set(rel.sourceId, list);
    }
  }

  const visited = new Set<string>([ancestorId]);
  const queue: string[] = [ancestorId];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const childId of childrenMap.get(current) || []) {
      if (childId === descendantId) return true;
      if (!visited.has(childId)) {
        visited.add(childId);
        queue.push(childId);
      }
    }
  }

  return false;
}

function hasUndirectedEdge(
  memberA: string,
  memberB: string,
  type: 'spouse' | 'sibling',
  relationships: Relationship[]
): boolean {
  return relationships.some(
    (r) =>
      r.type === type &&
      ((r.sourceId === memberA && r.targetId === memberB) ||
        (r.sourceId === memberB && r.targetId === memberA))
  );
}

function hasParentChildEdge(
  parentId: string,
  childId: string,
  relationships: Relationship[]
): boolean {
  return relationships.some(
    (r) => r.type === 'parent-child' && r.sourceId === parentId && r.targetId === childId
  );
}

function getParentIds(memberId: string, relationships: Relationship[]): Set<string> {
  const parents = new Set<string>();
  for (const r of relationships) {
    if (r.type === 'parent-child' && r.targetId === memberId) {
      parents.add(r.sourceId);
    }
  }
  return parents;
}

/**
 * Validates whether linking `candidateMemberId` as `category` of `targetMemberId`
 * would produce a self-link, duplicate edge, conflicting relation, or ancestor cycle.
 */
export function validateRelativeLink(
  targetMemberId: string,
  candidateMemberId: string,
  category: RelativeCategory,
  relationships: Relationship[]
): RelationshipValidationResult {
  if (!candidateMemberId) {
    return { valid: false, reason: 'Please select a family member.' };
  }

  if (targetMemberId === candidateMemberId) {
    return { valid: false, reason: 'Cannot link a person to themselves.' };
  }

  const areSpouses = hasUndirectedEdge(targetMemberId, candidateMemberId, 'spouse', relationships);
  const areDirectSiblings = hasUndirectedEdge(targetMemberId, candidateMemberId, 'sibling', relationships);
  const targetIsAncestor = isAncestorOf(targetMemberId, candidateMemberId, relationships);
  const candidateIsAncestor = isAncestorOf(candidateMemberId, targetMemberId, relationships);

  if (category === 'parent') {
    if (hasParentChildEdge(candidateMemberId, targetMemberId, relationships)) {
      return { valid: false, reason: 'Already linked as a parent.' };
    }
    if (targetIsAncestor) {
      return { valid: false, reason: 'Cannot add a descendant as a parent (would create a cycle).' };
    }
    if (areSpouses) {
      return { valid: false, reason: 'Spouses cannot be linked as parent and child.' };
    }
    if (areDirectSiblings) {
      return { valid: false, reason: 'Siblings cannot be linked as parent and child.' };
    }
    return { valid: true };
  }

  if (category === 'child') {
    if (hasParentChildEdge(targetMemberId, candidateMemberId, relationships)) {
      return { valid: false, reason: 'Already linked as a child.' };
    }
    if (candidateIsAncestor) {
      return { valid: false, reason: 'Cannot add an ancestor as a child (would create a cycle).' };
    }
    if (areSpouses) {
      return { valid: false, reason: 'Spouses cannot be linked as parent and child.' };
    }
    if (areDirectSiblings) {
      return { valid: false, reason: 'Siblings cannot be linked as parent and child.' };
    }
    return { valid: true };
  }

  if (category === 'spouse') {
    if (areSpouses) {
      return { valid: false, reason: 'Already linked as spouses.' };
    }
    if (targetIsAncestor || candidateIsAncestor) {
      return { valid: false, reason: 'Ancestors and descendants cannot be linked as spouses.' };
    }
    if (areDirectSiblings) {
      return { valid: false, reason: 'Siblings cannot be linked as spouses.' };
    }
    return { valid: true };
  }

  // category === 'sibling'
  if (areDirectSiblings) {
    return { valid: false, reason: 'Already linked as siblings.' };
  }

  const targetParents = getParentIds(targetMemberId, relationships);
  const candidateParents = getParentIds(candidateMemberId, relationships);
  for (const parentId of targetParents) {
    if (candidateParents.has(parentId)) {
      return { valid: false, reason: 'Already siblings through a shared parent.' };
    }
  }

  if (targetIsAncestor || candidateIsAncestor) {
    return { valid: false, reason: 'Ancestors and descendants cannot be linked as siblings.' };
  }
  if (areSpouses) {
    return { valid: false, reason: 'Spouses cannot be linked as siblings.' };
  }

  return { valid: true };
}
