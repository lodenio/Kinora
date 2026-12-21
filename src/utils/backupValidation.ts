import type { FamilyMember, Gender } from '../types/member';
import type { Memory } from '../types/memory';
import type { Relationship, RelationshipType } from '../types/relationship';

export interface KinoraBackupPayload {
  app: string;
  version: string;
  exportedAt: string;
  data: {
    members: FamilyMember[];
    relationships: Relationship[];
    memories: Memory[];
  };
}

export type BackupValidationResult =
  | { valid: true; data: KinoraBackupPayload['data'] }
  | { valid: false; error: string };

const VALID_GENDERS = new Set<Gender>(['male', 'female', 'other']);
const VALID_RELATIONSHIP_TYPES = new Set<RelationshipType>([
  'parent-child',
  'spouse',
  'sibling',
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Validates and normalizes a parsed Kinora JSON backup before writing to IndexedDB.
 */
export function validateKinoraBackup(raw: unknown): BackupValidationResult {
  if (!isPlainObject(raw)) {
    return { valid: false, error: 'Backup root must be a JSON object.' };
  }

  if (raw.app !== undefined && raw.app !== 'Kinora') {
    return { valid: false, error: 'Unrecognized backup file (expected Kinora backup).' };
  }

  if (!isPlainObject(raw.data)) {
    return { valid: false, error: 'Invalid Kinora backup: missing "data" object.' };
  }

  const { members: rawMembers, relationships: rawRelationships, memories: rawMemories } = raw.data;

  if (!Array.isArray(rawMembers)) {
    return { valid: false, error: 'Invalid Kinora backup: "data.members" must be an array.' };
  }
  if (rawRelationships !== undefined && !Array.isArray(rawRelationships)) {
    return { valid: false, error: 'Invalid Kinora backup: "data.relationships" must be an array.' };
  }
  if (rawMemories !== undefined && !Array.isArray(rawMemories)) {
    return { valid: false, error: 'Invalid Kinora backup: "data.memories" must be an array.' };
  }

  const members: FamilyMember[] = [];
  const memberIds = new Set<string>();

  for (let i = 0; i < rawMembers.length; i++) {
    const item = rawMembers[i];
    if (!isPlainObject(item)) {
      return { valid: false, error: `Member at index ${i} must be an object.` };
    }
    if (!isNonEmptyString(item.id)) {
      return { valid: false, error: `Member at index ${i} is missing a valid "id".` };
    }
    if (memberIds.has(item.id)) {
      return { valid: false, error: `Duplicate member id "${item.id}".` };
    }
    if (!isNonEmptyString(item.firstName)) {
      return { valid: false, error: `Member "${item.id}" is missing a valid "firstName".` };
    }
    if (typeof item.lastName !== 'string') {
      return { valid: false, error: `Member "${item.id}" has an invalid "lastName".` };
    }
    if (!VALID_GENDERS.has(item.gender as Gender)) {
      return { valid: false, error: `Member "${item.id}" has an invalid "gender".` };
    }
    if (typeof item.isLiving !== 'boolean') {
      return { valid: false, error: `Member "${item.id}" must specify boolean "isLiving".` };
    }
    if (!isFiniteNumber(item.createdAt) || !isFiniteNumber(item.updatedAt)) {
      return { valid: false, error: `Member "${item.id}" has invalid timestamps.` };
    }
    if (
      !isOptionalString(item.maidenName) ||
      !isOptionalString(item.nickname) ||
      !isOptionalString(item.birthDate) ||
      !isOptionalString(item.deathDate) ||
      !isOptionalString(item.birthPlace) ||
      !isOptionalString(item.restingPlace) ||
      !isOptionalString(item.occupation) ||
      !isOptionalString(item.bio) ||
      !isOptionalString(item.avatarUrl) ||
      !isOptionalString(item.accentColor)
    ) {
      return { valid: false, error: `Member "${item.id}" contains non-string text fields.` };
    }
    if (item.generation !== undefined && !isFiniteNumber(item.generation)) {
      return { valid: false, error: `Member "${item.id}" has an invalid "generation" value.` };
    }

    memberIds.add(item.id);
    members.push({
      id: item.id,
      firstName: item.firstName,
      lastName: item.lastName,
      maidenName: item.maidenName,
      nickname: item.nickname,
      gender: item.gender as Gender,
      birthDate: item.birthDate,
      deathDate: item.deathDate,
      isLiving: item.isLiving,
      birthPlace: item.birthPlace,
      restingPlace: item.restingPlace,
      occupation: item.occupation,
      bio: item.bio,
      avatarUrl: item.avatarUrl,
      accentColor: item.accentColor,
      generation: item.generation,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  const relationships: Relationship[] = [];
  const relationshipIds = new Set<string>();
  const relList = rawRelationships ?? [];

  for (let i = 0; i < relList.length; i++) {
    const item = relList[i];
    if (!isPlainObject(item)) {
      return { valid: false, error: `Relationship at index ${i} must be an object.` };
    }
    if (!isNonEmptyString(item.id)) {
      return { valid: false, error: `Relationship at index ${i} is missing a valid "id".` };
    }
    if (relationshipIds.has(item.id)) {
      return { valid: false, error: `Duplicate relationship id "${item.id}".` };
    }
    if (!VALID_RELATIONSHIP_TYPES.has(item.type as RelationshipType)) {
      return { valid: false, error: `Relationship "${item.id}" has an invalid "type".` };
    }
    if (!isNonEmptyString(item.sourceId) || !isNonEmptyString(item.targetId)) {
      return { valid: false, error: `Relationship "${item.id}" is missing sourceId or targetId.` };
    }
    if (item.sourceId === item.targetId) {
      return { valid: false, error: `Relationship "${item.id}" cannot link a member to themselves.` };
    }
    if (!memberIds.has(item.sourceId) || !memberIds.has(item.targetId)) {
      return {
        valid: false,
        error: `Relationship "${item.id}" references a member that does not exist.`,
      };
    }
    if (!isFiniteNumber(item.createdAt)) {
      return { valid: false, error: `Relationship "${item.id}" has an invalid "createdAt".` };
    }
    if (
      !isOptionalString(item.startDate) ||
      !isOptionalString(item.endDate) ||
      !isOptionalString(item.notes)
    ) {
      return { valid: false, error: `Relationship "${item.id}" contains non-string text fields.` };
    }

    relationshipIds.add(item.id);
    relationships.push({
      id: item.id,
      type: item.type as RelationshipType,
      sourceId: item.sourceId,
      targetId: item.targetId,
      startDate: item.startDate,
      endDate: item.endDate,
      notes: item.notes,
      createdAt: item.createdAt,
    });
  }

  const memories: Memory[] = [];
  const memoryIds = new Set<string>();
  const memList = rawMemories ?? [];

  for (let i = 0; i < memList.length; i++) {
    const item = memList[i];
    if (!isPlainObject(item)) {
      return { valid: false, error: `Memory at index ${i} must be an object.` };
    }
    if (!isNonEmptyString(item.id)) {
      return { valid: false, error: `Memory at index ${i} is missing a valid "id".` };
    }
    if (memoryIds.has(item.id)) {
      return { valid: false, error: `Duplicate memory id "${item.id}".` };
    }
    if (!isNonEmptyString(item.title)) {
      return { valid: false, error: `Memory "${item.id}" is missing a valid "title".` };
    }
    if (!isNonEmptyString(item.imageUrl)) {
      return { valid: false, error: `Memory "${item.id}" is missing a valid "imageUrl".` };
    }
    if (!Array.isArray(item.taggedMemberIds) || !item.taggedMemberIds.every(isNonEmptyString)) {
      return { valid: false, error: `Memory "${item.id}" has invalid "taggedMemberIds".` };
    }
    if (!isFiniteNumber(item.createdAt) || !isFiniteNumber(item.updatedAt)) {
      return { valid: false, error: `Memory "${item.id}" has invalid timestamps.` };
    }
    if (
      !isOptionalString(item.caption) ||
      !isOptionalString(item.thumbnailUrl) ||
      !isOptionalString(item.dateTaken) ||
      !isOptionalString(item.location)
    ) {
      return { valid: false, error: `Memory "${item.id}" contains non-string text fields.` };
    }
    if (item.isFavorite !== undefined && typeof item.isFavorite !== 'boolean') {
      return { valid: false, error: `Memory "${item.id}" has an invalid "isFavorite" value.` };
    }

    memoryIds.add(item.id);
    memories.push({
      id: item.id,
      title: item.title,
      caption: item.caption,
      imageUrl: item.imageUrl,
      thumbnailUrl: item.thumbnailUrl,
      dateTaken: item.dateTaken,
      location: item.location,
      taggedMemberIds: item.taggedMemberIds.filter((id) => memberIds.has(id)),
      isFavorite: item.isFavorite,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    });
  }

  return {
    valid: true,
    data: { members, relationships, memories },
  };
}
