import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  db,
  initializeDatabase,
  resetDatabaseToDefault,
  deleteMemberCascade,
  exportDatabaseToJson,
  importDatabaseFromJson,
} from './db/kinoraDb';
import { FamilyMember } from './types/member';
import { Relationship } from './types/relationship';
import { Memory } from './types/memory';
import { getTreeLayout } from './utils/layoutTree';
import { validateRelativeLink } from './utils/relationshipValidation';
import { generateId } from './utils/id';
import { FamilyCanvas } from './components/canvas/FamilyCanvas';
import { CanvasToolbar } from './components/canvas/CanvasToolbar';
import { ProfileDrawer } from './components/profile/ProfileDrawer';
import { MemberFormModal } from './components/profile/MemberFormModal';
import { AddRelativeModal, RelativeCategory } from './components/profile/AddRelativeModal';
import { EditRelationshipModal } from './components/profile/EditRelationshipModal';
import { AddMemoryModal } from './components/memories/AddMemoryModal';
import { MemoryLightbox } from './components/memories/MemoryLightbox';
import { MemoriesFeedModal } from './components/memories/MemoriesFeedModal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { Toast, type ToastMessage } from './components/ui/Toast';
import { ImportBackupModal } from './components/ui/ImportBackupModal';
import { GoogleDriveSyncModal } from './components/sync/GoogleDriveSyncModal';
import {
  getAutoSyncEnabled,
  getStoredAccessToken,
  pushToGoogleDrive,
  type DriveSyncResult,
} from './services/googleDriveSync';
import { getLocalDataUpdatedAt } from './db/kinoraDb';

const EMPTY_MEMBERS: FamilyMember[] = [];
const EMPTY_RELATIONSHIPS: Relationship[] = [];
const EMPTY_MEMORIES: Memory[] = [];

function KinoraApp() {
  // 1. Reactive queries to IndexedDB
  const members = useLiveQuery(() => db.members.toArray(), [], EMPTY_MEMBERS);
  const relationships = useLiveQuery(() => db.relationships.toArray(), [], EMPTY_RELATIONSHIPS);
  const memories = useLiveQuery(() => db.memories.toArray(), [], EMPTY_MEMORIES);

  // React Flow controller hooks
  const { fitView, setCenter } = useReactFlow();

  // 2. Local UI State
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [isMemberFormOpen, setIsMemberFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<FamilyMember | null>(null);
  const [isAddRelativeOpen, setIsAddRelativeOpen] = useState(false);
  const [relativeTargetMember, setRelativeTargetMember] = useState<FamilyMember | null>(null);
  const [editingRelationship, setEditingRelationship] = useState<{
    relation: Relationship;
    relatedMember: FamilyMember;
  } | null>(null);
  const [isAddMemoryOpen, setIsAddMemoryOpen] = useState(false);
  const [editingMemory, setEditingMemory] = useState<Memory | null>(null);
  const [memoryInitialMemberId, setMemoryInitialMemberId] = useState<string | undefined>();
  const [isMemoriesFeedOpen, setIsMemoriesFeedOpen] = useState(false);
  const [activeLightboxMemoryId, setActiveLightboxMemoryId] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isDriveSyncOpen, setIsDriveSyncOpen] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState<boolean>(() =>
    Boolean(getStoredAccessToken())
  );
  const [isDriveSyncing, setIsDriveSyncing] = useState(false);
  const [autoSyncEnabled, setAutoSyncEnabledState] = useState<boolean>(() =>
    getAutoSyncEnabled()
  );
  const [isDraggingBackup, setIsDraggingBackup] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'primary';
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: ToastMessage['type'], message: string) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), type, message });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 3600);
  }, []);

  // 3. Initialize DB on startup
  useEffect(() => {
    initializeDatabase().catch((err) => console.error('Database init error:', err));
  }, []);

  // Debounced auto-sync to Google Drive when signed in and enabled
  useEffect(() => {
    if (!autoSyncEnabled || !isDriveConnected || isDriveSyncOpen) return;
    const token = getStoredAccessToken();
    if (!token) return;

    const lastSyncedLocal = Number(
      localStorage.getItem('kinora_gdrive_last_synced_local_at') || '0'
    );
    if (getLocalDataUpdatedAt() <= lastSyncedLocal) return;

    const timer = setTimeout(() => {
      setIsDriveSyncing(true);
      pushToGoogleDrive(token, { forceOverwrite: false })
        .then((res) => {
          if (res.status === 'conflict') {
            showToast('info', 'Drive has newer changes—open Drive Sync to resolve.');
          }
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Auto-sync failed.';
          showToast('error', msg);
          if (!getStoredAccessToken()) {
            setIsDriveConnected(false);
          }
        })
        .finally(() => {
          setIsDriveSyncing(false);
        });
    }, 2000);

    return () => clearTimeout(timer);
  }, [members, relationships, memories, autoSyncEnabled, isDriveConnected, isDriveSyncOpen, showToast]);

  // 4. Compute Tree Layout (Nodes and Edges)
  const { nodes, edges } = useMemo(() => {
    return getTreeLayout(members, relationships);
  }, [members, relationships]);

  // Derive selectedMember and activeLightboxMemory directly from live DB queries
  const selectedMember = useMemo(
    () => (selectedMemberId ? members.find((m) => m.id === selectedMemberId) ?? null : null),
    [members, selectedMemberId]
  );

  const activeLightboxMemory = useMemo(
    () =>
      activeLightboxMemoryId
        ? memories.find((m) => m.id === activeLightboxMemoryId) ?? null
        : null,
    [memories, activeLightboxMemoryId]
  );

  // Auto-center on selected member
  const handleSelectMember = useCallback(
    (member: FamilyMember) => {
      setSelectedMemberId(member.id);
      const targetNode = nodes.find((n) => n.id === member.id);
      if (targetNode) {
        setCenter(targetNode.position.x + 48, targetNode.position.y + 48, {
          zoom: 1.2,
          duration: 500,
        });
      }
    },
    [nodes, setCenter]
  );

  // Re-apply computed Dagre positions and fit tree in view
  const handleAutoLayout = useCallback(() => {
    setLayoutVersion((v) => v + 1);
    setTimeout(() => fitView({ duration: 600 }), 50);
  }, [fitView]);

  // Quick Add Relative handler
  const handleOpenQuickAdd = useCallback((member: FamilyMember) => {
    setRelativeTargetMember(member);
    setIsAddRelativeOpen(true);
  }, []);

  // Save new member or update existing
  const handleSaveMember = async (memberData: Partial<FamilyMember>) => {
    if (editingMember) {
      await db.members.update(editingMember.id, {
        ...memberData,
        updatedAt: Date.now(),
      });
    } else {
      const newId = generateId('m');
      await db.members.add({
        id: newId,
        firstName: memberData.firstName || '',
        lastName: memberData.lastName || '',
        maidenName: memberData.maidenName,
        nickname: memberData.nickname,
        gender: memberData.gender || 'female',
        birthDate: memberData.birthDate,
        deathDate: memberData.deathDate,
        isLiving: memberData.isLiving ?? true,
        birthPlace: memberData.birthPlace,
        restingPlace: memberData.restingPlace,
        occupation: memberData.occupation,
        bio: memberData.bio,
        avatarUrl: memberData.avatarUrl,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
    setTimeout(() => fitView({ duration: 500 }), 100);
  };

  // Add Relative Link
  const handleAddRelative = async (
    targetMemberId: string,
    category: RelativeCategory,
    newMemberData?: Partial<FamilyMember>,
    existingMemberId?: string
  ): Promise<string | void> => {
    if (existingMemberId) {
      const validation = validateRelativeLink(
        targetMemberId,
        existingMemberId,
        category,
        relationships
      );
      if (!validation.valid) {
        return validation.reason || 'Invalid relationship link.';
      }
    }

    let relativeId = existingMemberId;

    // 1. Create new member if not linking an existing one
    if (!relativeId && newMemberData) {
      relativeId = generateId('m');
      await db.members.add({
        id: relativeId,
        firstName: newMemberData.firstName || '',
        lastName: newMemberData.lastName || '',
        gender: newMemberData.gender || 'female',
        birthDate: newMemberData.birthDate,
        isLiving: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }

    if (!relativeId) return;

    // 2. Create the appropriate relationship
    const now = Date.now();
    if (category === 'parent') {
      // relative is parent of target
      await db.relationships.add({
        id: generateId('rel'),
        type: 'parent-child',
        sourceId: relativeId,
        targetId: targetMemberId,
        createdAt: now,
      });
    } else if (category === 'child') {
      // target is parent of relative
      await db.relationships.add({
        id: generateId('rel'),
        type: 'parent-child',
        sourceId: targetMemberId,
        targetId: relativeId,
        createdAt: now,
      });
    } else if (category === 'spouse') {
      // target and relative are spouses
      await db.relationships.add({
        id: generateId('rel'),
        type: 'spouse',
        sourceId: targetMemberId,
        targetId: relativeId,
        createdAt: now,
      });
    } else if (category === 'sibling') {
      // Find target's parents and link the relative to them when appropriate
      const targetParents = relationships.filter(
        (r) => r.type === 'parent-child' && r.targetId === targetMemberId
      );
      const relativeHasParents = existingMemberId
        ? relationships.some(
            (r) => r.type === 'parent-child' && r.targetId === existingMemberId
          )
        : false;

      if (targetParents.length > 0 && !relativeHasParents) {
        for (const p of targetParents) {
          await db.relationships.add({
            id: generateId('rel'),
            type: 'parent-child',
            sourceId: p.sourceId,
            targetId: relativeId,
            createdAt: now,
          });
        }
      } else {
        // Store a direct sibling relationship when parents are unknown or differ
        await db.relationships.add({
          id: generateId('rel'),
          type: 'sibling',
          sourceId: targetMemberId,
          targetId: relativeId,
          createdAt: now,
        });
      }
    }

    setTimeout(() => fitView({ duration: 600 }), 150);
  };

  // Delete Member (with in-app confirmation dialog)
  const handleRequestDeleteMember = (memberId: string) => {
    const target = members.find((m) => m.id === memberId);
    const fullName = target ? `${target.firstName} ${target.lastName}` : 'this member';

    setConfirmDialog({
      title: 'Remove Family Member',
      message: `Are you sure you want to remove ${fullName} from the family tree? Their relationships and photo tags will also be cleaned up.`,
      confirmLabel: 'Remove Member',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog(null);
        await deleteMemberCascade(memberId);
        if (selectedMemberId === memberId) {
          setSelectedMemberId(null);
        }
        showToast('info', `${fullName} was removed from the family tree.`);
        setTimeout(() => fitView({ duration: 500 }), 100);
      },
    });
  };

  // Update Relationship Metadata
  const handleUpdateRelationship = async (
    relationshipId: string,
    updates: { startDate?: string; endDate?: string; notes?: string }
  ) => {
    await db.relationships.update(relationshipId, updates);
  };

  // Unlink Relationship
  const handleUnlinkRelationship = async (relationshipId: string) => {
    await db.relationships.delete(relationshipId);
  };

  // Save or Update Memory
  const handleSaveMemory = async (
    memoryData: Omit<Memory, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    if (editingMemory) {
      await db.memories.update(editingMemory.id, {
        ...memoryData,
        updatedAt: Date.now(),
      });
    } else {
      const newId = generateId('mem');
      await db.memories.add({
        id: newId,
        ...memoryData,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
    }
  };

  // Toggle Memory Favorite
  const handleToggleFavoriteMemory = async (memory: Memory) => {
    await db.memories.update(memory.id, {
      isFavorite: !memory.isFavorite,
      updatedAt: Date.now(),
    });
  };

  // Delete Memory
  const handleDeleteMemory = async (memoryId: string) => {
    await db.memories.delete(memoryId);
    if (activeLightboxMemoryId === memoryId) {
      setActiveLightboxMemoryId(null);
    }
  };

  // JSON Export
  const handleExport = async () => {
    const json = await exportDatabaseToJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kinora-Family-Tree-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'Family tree backup exported.');
  };

  // JSON Import (supports file picker and drag-and-drop)
  const handleImportFile = async (file: File): Promise<{ success: boolean; error?: string }> => {
    const isJsonFile =
      file.type === 'application/json' || file.name.toLowerCase().endsWith('.json');
    if (!isJsonFile) {
      const error = 'Please drop or choose a valid .json backup file.';
      showToast('error', error);
      return { success: false, error };
    }

    const text = await file.text();
    const res = await importDatabaseFromJson(text);
    if (res.success) {
      setSelectedMemberId(null);
      setActiveLightboxMemoryId(null);
      showToast('success', 'Family tree imported successfully!');
      setTimeout(() => fitView({ duration: 600 }), 200);
    } else {
      showToast('error', `Import failed: ${res.error}`);
    }
    return res;
  };

  // Reset to default (with in-app confirmation dialog)
  const handleRequestReset = () => {
    setConfirmDialog({
      title: 'Reset to Sample Tree',
      message:
        'Reset your family tree back to the default sample data? Any current local changes will be replaced.',
      confirmLabel: 'Reset Tree',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog(null);
        await resetDatabaseToDefault();
        setSelectedMemberId(null);
        setActiveLightboxMemoryId(null);
        showToast('info', 'Family tree reset to sample data.');
        setTimeout(() => fitView({ duration: 600 }), 200);
      },
    });
  };

  const handleDriveSyncComplete = (result: DriveSyncResult) => {
    if (result.status === 'pulled') {
      setSelectedMemberId(null);
      setActiveLightboxMemoryId(null);
      setTimeout(() => fitView({ duration: 600 }), 200);
    }
    showToast(result.status === 'up-to-date' ? 'info' : 'success', result.message);
  };

  // Lightbox Navigation
  const handleLightboxNavigate = (direction: 'prev' | 'next') => {
    if (!activeLightboxMemory) return;
    const currentIndex = memories.findIndex((m) => m.id === activeLightboxMemory.id);
    if (direction === 'prev' && currentIndex > 0) {
      setActiveLightboxMemoryId(memories[currentIndex - 1].id);
    } else if (direction === 'next' && currentIndex < memories.length - 1) {
      setActiveLightboxMemoryId(memories[currentIndex + 1].id);
    }
  };

  return (
    <div
      className="w-screen h-screen relative overflow-hidden font-sans"
      onDragOver={(e) => {
        if (!isAddMemoryOpen && !isImportModalOpen && e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setIsDraggingBackup(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) {
          setIsDraggingBackup(false);
        }
      }}
      onDrop={(e) => {
        if (isAddMemoryOpen || isImportModalOpen) return;
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        e.preventDefault();
        setIsDraggingBackup(false);
        void handleImportFile(file);
      }}
    >
      {/* Top Toast Notification */}
      <Toast toast={toast} onDismiss={() => setToast(null)} />

      {/* Global Drag-and-Drop JSON Restore Overlay */}
      {isDraggingBackup && (
        <div className="fixed inset-0 z-[110] bg-[oklch(98%_0.01_85)]/85 backdrop-blur-md flex items-center justify-center p-6 pointer-events-none">
          <div className="max-w-sm w-full p-8 rounded-3xl border-2 border-dashed border-[oklch(65%_0.14_150)] bg-white/90 shadow-xl text-center">
            <p className="font-['Lobster_Two'] text-2xl font-bold text-[oklch(22%_0.03_55)]">
              Drop JSON Backup to Restore
            </p>
            <p className="text-xs text-[oklch(50%_0.02_55)] mt-1 font-['Raleway']">
              Release your Kinora `.json` file to import the family tree
            </p>
          </div>
        </div>
      )}

      {/* Top and Bottom Floating Toolbars */}
      <CanvasToolbar
        members={members}
        memoryCount={memories.length}
        isMoving={isMoving}
        isDriveConnected={isDriveConnected}
        isDriveSyncing={isDriveSyncing}
        onFitView={() => fitView({ duration: 400 })}
        onAutoLayout={handleAutoLayout}
        onAddMember={() => {
          setEditingMember(null);
          setIsMemberFormOpen(true);
        }}
        onOpenMemoriesFeed={() => setIsMemoriesFeedOpen(true)}
        onOpenDriveSync={() => setIsDriveSyncOpen(true)}
        onSelectMember={handleSelectMember}
        onExport={handleExport}
        onImport={() => setIsImportModalOpen(true)}
        onReset={handleRequestReset}
      />

      {/* Interactive Family Tree Playground Canvas */}
      <FamilyCanvas
        initialNodes={nodes}
        initialEdges={edges}
        layoutVersion={layoutVersion}
        memories={memories}
        selectedMemberId={selectedMemberId}
        onSelectMember={handleSelectMember}
        onQuickAdd={handleOpenQuickAdd}
        onInteractionChange={setIsMoving}
      />

      {/* Member Profile & Memories Slide-over Drawer */}
      <ProfileDrawer
        member={selectedMember}
        allMembers={members}
        relationships={relationships}
        memories={memories}
        onClose={() => setSelectedMemberId(null)}
        onEdit={(m) => {
          setEditingMember(m);
          setIsMemberFormOpen(true);
        }}
        onDelete={handleRequestDeleteMember}
        onAddRelative={handleOpenQuickAdd}
        onEditRelationship={(relation, relatedMember) =>
          setEditingRelationship({ relation, relatedMember })
        }
        onUnlinkRelationship={handleUnlinkRelationship}
        onAddMemory={(m) => {
          setEditingMemory(null);
          setMemoryInitialMemberId(m.id);
          setIsAddMemoryOpen(true);
        }}
        onSelectMember={handleSelectMember}
        onOpenMemoryLightbox={(mem) => setActiveLightboxMemoryId(mem.id)}
      />

      {/* Add / Edit Member Modal */}
      <MemberFormModal
        isOpen={isMemberFormOpen}
        onClose={() => {
          setIsMemberFormOpen(false);
          setEditingMember(null);
        }}
        onSave={handleSaveMember}
        initialData={editingMember}
      />

      {/* Add Relative Wizard Modal */}
      <AddRelativeModal
        isOpen={isAddRelativeOpen}
        onClose={() => {
          setIsAddRelativeOpen(false);
          setRelativeTargetMember(null);
        }}
        targetMember={relativeTargetMember}
        existingMembers={members}
        relationships={relationships}
        onAddRelative={handleAddRelative}
      />

      {/* Edit / Unlink Relationship Modal */}
      <EditRelationshipModal
        isOpen={Boolean(editingRelationship)}
        relationship={editingRelationship?.relation || null}
        memberA={selectedMember}
        memberB={editingRelationship?.relatedMember || null}
        onClose={() => setEditingRelationship(null)}
        onSave={handleUpdateRelationship}
        onDelete={handleUnlinkRelationship}
      />

      {/* Add / Edit Memory Modal */}
      <AddMemoryModal
        isOpen={isAddMemoryOpen}
        onClose={() => {
          setIsAddMemoryOpen(false);
          setEditingMemory(null);
        }}
        allMembers={members}
        initialMemberId={memoryInitialMemberId}
        initialData={editingMemory}
        onSaveMemory={handleSaveMemory}
      />

      {/* Full Family Heritage Memories Gallery Modal */}
      <MemoriesFeedModal
        isOpen={isMemoriesFeedOpen}
        onClose={() => setIsMemoriesFeedOpen(false)}
        memories={memories}
        allMembers={members}
        onOpenMemory={(mem) => setActiveLightboxMemoryId(mem.id)}
        onToggleFavorite={handleToggleFavoriteMemory}
        onAddNewMemory={() => {
          setIsMemoriesFeedOpen(false);
          setEditingMemory(null);
          setMemoryInitialMemberId(undefined);
          setIsAddMemoryOpen(true);
        }}
      />

      {/* Full-Screen Memory Lightbox (Rendered at top level to always float over all modals) */}
      <MemoryLightbox
        memory={activeLightboxMemory}
        memoriesList={memories}
        allMembers={members}
        disableShortcuts={isAddMemoryOpen}
        onClose={() => setActiveLightboxMemoryId(null)}
        onSelectMember={(m) => {
          setActiveLightboxMemoryId(null);
          setIsMemoriesFeedOpen(false);
          handleSelectMember(m);
        }}
        onNavigate={handleLightboxNavigate}
        onToggleFavorite={handleToggleFavoriteMemory}
        onEdit={(mem) => {
          setEditingMemory(mem);
          setMemoryInitialMemberId(undefined);
          setIsAddMemoryOpen(true);
        }}
        onDelete={handleDeleteMemory}
      />

      {/* Drag-and-Drop / File Picker Backup Import Modal */}
      <ImportBackupModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportFile={handleImportFile}
      />

      {/* Google Drive Cloud Sync Modal */}
      <GoogleDriveSyncModal
        isOpen={isDriveSyncOpen}
        onClose={() => setIsDriveSyncOpen(false)}
        onSyncComplete={handleDriveSyncComplete}
        onConnectionChange={setIsDriveConnected}
        autoSyncEnabled={autoSyncEnabled}
        onToggleAutoSync={setAutoSyncEnabledState}
      />

      {/* In-App Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(confirmDialog)}
        title={confirmDialog?.title || ''}
        message={confirmDialog?.message || ''}
        confirmLabel={confirmDialog?.confirmLabel}
        variant={confirmDialog?.variant}
        onConfirm={() => {
          void confirmDialog?.onConfirm();
        }}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ReactFlowProvider>
      <KinoraApp />
    </ReactFlowProvider>
  );
}
