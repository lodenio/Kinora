import Dexie, { type EntityTable } from 'dexie';
import { FamilyMember } from '../types/member';
import { Relationship } from '../types/relationship';
import { Memory } from '../types/memory';
import { INITIAL_MEMBERS, INITIAL_RELATIONSHIPS, INITIAL_MEMORIES } from './seedData';
import { validateKinoraBackup, type KinoraBackupPayload } from '../utils/backupValidation';

const LOCAL_UPDATED_AT_KEY = 'kinora_local_updated_at';
let suppressChangeTracking = false;

function notifyLocalMutation(): void {
  if (suppressChangeTracking || typeof localStorage === 'undefined') return;
  localStorage.setItem(LOCAL_UPDATED_AT_KEY, String(Date.now()));
}

export function getLocalDataUpdatedAt(): number {
  if (typeof localStorage === 'undefined') return 0;
  const raw = localStorage.getItem(LOCAL_UPDATED_AT_KEY);
  const parsed = raw ? Number(raw) : 0;
  return Number.isFinite(parsed) ? parsed : 0;
}

export function setLocalDataUpdatedAt(timestamp: number): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(LOCAL_UPDATED_AT_KEY, String(timestamp));
}

class KinoraDatabase extends Dexie {
  members!: EntityTable<FamilyMember, 'id'>;
  relationships!: EntityTable<Relationship, 'id'>;
  memories!: EntityTable<Memory, 'id'>;

  constructor() {
    super('KinoraDB');

    this.version(1).stores({
      members: '&id, firstName, lastName, isLiving, generation, createdAt',
      relationships: '&id, type, sourceId, targetId, [sourceId+targetId]',
      memories: '&id, title, *taggedMemberIds, dateTaken, isFavorite, createdAt',
    });

    // Track user mutations automatically for cloud sync conflict detection
    for (const table of [this.members, this.relationships, this.memories]) {
      table.hook('creating', () => {
        notifyLocalMutation();
      });
      table.hook('updating', () => {
        notifyLocalMutation();
      });
      table.hook('deleting', () => {
        notifyLocalMutation();
      });
    }
  }
}

export const db = new KinoraDatabase();

/**
 * Initializes the database with warm starter family tree data if it's empty
 */
export async function initializeDatabase(): Promise<void> {
  const memberCount = await db.members.count();
  if (memberCount === 0) {
    suppressChangeTracking = true;
    try {
      await db.transaction('rw', db.members, db.relationships, db.memories, async () => {
        await db.members.bulkAdd(INITIAL_MEMBERS);
        await db.relationships.bulkAdd(INITIAL_RELATIONSHIPS);
        await db.memories.bulkAdd(INITIAL_MEMORIES);
      });
    } finally {
      suppressChangeTracking = false;
    }
  }
}

/**
 * Reset database back to default seed data
 */
export async function resetDatabaseToDefault(): Promise<void> {
  await db.transaction('rw', db.members, db.relationships, db.memories, async () => {
    await db.members.clear();
    await db.relationships.clear();
    await db.memories.clear();
    await db.members.bulkAdd(INITIAL_MEMBERS);
    await db.relationships.bulkAdd(INITIAL_RELATIONSHIPS);
    await db.memories.bulkAdd(INITIAL_MEMORIES);
  });
}

/**
 * Deletes a member and cleans up any relationships and memory tag references
 */
export async function deleteMemberCascade(memberId: string): Promise<void> {
  await db.transaction('rw', db.members, db.relationships, db.memories, async () => {
    // 1. Delete member record
    await db.members.delete(memberId);

    // 2. Delete relationships involving this member
    const relsToDelete = await db.relationships
      .filter((r) => r.sourceId === memberId || r.targetId === memberId)
      .toArray();
    await db.relationships.bulkDelete(relsToDelete.map((r) => r.id));

    // 3. Remove tag from memories
    const affectedMemories = await db.memories
      .filter((m) => m.taggedMemberIds.includes(memberId))
      .toArray();
    for (const mem of affectedMemories) {
      const updatedTags = mem.taggedMemberIds.filter((id) => id !== memberId);
      await db.memories.update(mem.id, { taggedMemberIds: updatedTags });
    }
  });
}

/**
 * Export full DB as a backup JSON object
 */
export async function exportDatabaseToJson(): Promise<string> {
  const members = await db.members.toArray();
  const relationships = await db.relationships.toArray();
  const memories = await db.memories.toArray();

  const exportPayload = {
    app: 'Kinora',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    data: {
      members,
      relationships,
      memories,
    },
  };

  return JSON.stringify(exportPayload, null, 2);
}

/**
 * Replace IndexedDB contents from a validated sync payload without marking a new local edit.
 */
export async function replaceDatabaseFromSync(
  data: KinoraBackupPayload['data'],
  syncedTimestamp: number
): Promise<void> {
  suppressChangeTracking = true;
  try {
    await db.transaction('rw', db.members, db.relationships, db.memories, async () => {
      await db.members.clear();
      await db.relationships.clear();
      await db.memories.clear();

      if (data.members.length > 0) {
        await db.members.bulkAdd(data.members);
      }
      if (data.relationships.length > 0) {
        await db.relationships.bulkAdd(data.relationships);
      }
      if (data.memories.length > 0) {
        await db.memories.bulkAdd(data.memories);
      }
    });
    setLocalDataUpdatedAt(syncedTimestamp);
  } finally {
    suppressChangeTracking = false;
  }
}

/**
 * Import a previously exported JSON backup
 */
export async function importDatabaseFromJson(jsonString: string): Promise<{ success: boolean; error?: string }> {
  try {
    const payload: unknown = JSON.parse(jsonString);
    const validation = validateKinoraBackup(payload);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    const { members, relationships, memories } = validation.data;

    await db.transaction('rw', db.members, db.relationships, db.memories, async () => {
      await db.members.clear();
      await db.relationships.clear();
      await db.memories.clear();

      await db.members.bulkAdd(members);
      if (relationships.length > 0) {
        await db.relationships.bulkAdd(relationships);
      }
      if (memories.length > 0) {
        await db.memories.bulkAdd(memories);
      }
    });

    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to parse JSON backup.';
    return { success: false, error: message };
  }
}
