import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Heart, Link2, Trash2 } from 'lucide-react';
import type { FamilyMember } from '../../types/member';
import type { Relationship } from '../../types/relationship';

interface EditRelationshipModalProps {
  isOpen: boolean;
  relationship: Relationship | null;
  memberA: FamilyMember | null;
  memberB: FamilyMember | null;
  onClose: () => void;
  onSave: (
    relationshipId: string,
    updates: { startDate?: string; endDate?: string; notes?: string }
  ) => Promise<void>;
  onDelete: (relationshipId: string) => Promise<void>;
}

const RELATION_LABELS: Record<Relationship['type'], string> = {
  'parent-child': 'Parent–Child Link',
  spouse: 'Spouse / Partnership',
  sibling: 'Sibling Link',
};

export const EditRelationshipModal: React.FC<EditRelationshipModalProps> = ({
  isOpen,
  relationship,
  memberA,
  memberB,
  onClose,
  onSave,
  onDelete,
}) => {
  return (
    <AnimatePresence>
      {isOpen && relationship && memberA && memberB && (
        <EditRelationshipModalContent
          key={relationship.id}
          relationship={relationship}
          memberA={memberA}
          memberB={memberB}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
        />
      )}
    </AnimatePresence>
  );
};

interface EditRelationshipModalContentProps {
  relationship: Relationship;
  memberA: FamilyMember;
  memberB: FamilyMember;
  onClose: () => void;
  onSave: EditRelationshipModalProps['onSave'];
  onDelete: EditRelationshipModalProps['onDelete'];
}

const EditRelationshipModalContent: React.FC<EditRelationshipModalContentProps> = ({
  relationship,
  memberA,
  memberB,
  onClose,
  onSave,
  onDelete,
}) => {
  const [startDate, setStartDate] = useState(relationship.startDate || '');
  const [endDate, setEndDate] = useState(relationship.endDate || '');
  const [notes, setNotes] = useState(relationship.notes || '');
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isSpouse = relationship.type === 'spouse';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await onSave(relationship.id, {
        startDate: startDate.trim() || undefined,
        endDate: endDate.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUnlink = async () => {
    if (!confirmUnlink) {
      setConfirmUnlink(true);
      return;
    }
    setIsSubmitting(true);
    try {
      await onDelete(relationship.id);
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
    >
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
      />

        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="relative w-full max-w-md bg-[#fdfbf7] rounded-3xl border border-[oklch(88%_0.015_80)] shadow-[0_25px_60px_-15px_oklch(20%_0.03_55/0.3)] overflow-hidden flex flex-col z-10"
        >
          <div className="p-4 sm:p-5 border-b border-[oklch(90%_0.015_80)] bg-white/70 backdrop-blur-sm flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-xl ${
                  isSpouse
                    ? 'bg-[oklch(94%_0.04_28)] text-[oklch(62%_0.18_28)]'
                    : 'bg-[oklch(95%_0.04_75)] text-[oklch(62%_0.16_68)]'
                }`}
              >
                {isSpouse ? <Heart className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
              </div>
              <div>
                <h2 className="font-['Lobster_Two'] text-xl font-bold text-[oklch(22%_0.03_55)]">
                  {RELATION_LABELS[relationship.type]}
                </h2>
                <p className="text-[11px] text-[oklch(55%_0.02_60)]">
                  {memberA.firstName} {memberA.lastName} &harr; {memberB.firstName} {memberB.lastName}
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-[oklch(40%_0.02_55)] hover:bg-[oklch(96%_0.01_80)] transition-colors active:scale-95"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
            {isSpouse && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[oklch(35%_0.03_55)] mb-1">
                    Marriage / Start Date
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 1995-09-16"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[oklch(88%_0.015_80)] focus:ring-2 focus:ring-[oklch(74%_0.17_68)] focus:outline-none text-[oklch(22%_0.03_55)] text-base sm:text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[oklch(35%_0.03_55)] mb-1">
                    End Date (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 2010"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white border border-[oklch(88%_0.015_80)] focus:ring-2 focus:ring-[oklch(74%_0.17_68)] focus:outline-none text-[oklch(22%_0.03_55)] text-base sm:text-sm"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[oklch(35%_0.03_55)] mb-1">
                Notes
              </label>
              <textarea
                rows={3}
                placeholder={
                  isSpouse
                    ? 'e.g. Married in High Glen, wedding story...'
                    : 'Optional notes about this family connection...'
                }
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[oklch(88%_0.015_80)] focus:ring-2 focus:ring-[oklch(74%_0.17_68)] focus:outline-none text-[oklch(22%_0.03_55)] text-base sm:text-sm resize-none"
              />
            </div>

            <div className="pt-3 flex items-center justify-between gap-2 border-t border-[oklch(90%_0.015_80)]">
              <button
                type="button"
                onClick={handleUnlink}
                disabled={isSubmitting}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all active:scale-95 ${
                  confirmUnlink
                    ? 'bg-rose-600 text-white shadow-xs hover:bg-rose-700'
                    : 'text-[oklch(55%_0.18_28)] hover:bg-rose-50'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{confirmUnlink ? 'Confirm Unlink' : 'Unlink'}</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[oklch(40%_0.02_55)] hover:bg-[oklch(95%_0.01_80)] transition-colors active:scale-95"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[oklch(74%_0.17_68)] to-[oklch(68%_0.18_28)] text-white text-xs sm:text-sm font-semibold shadow-[0_4px_16px_-2px_oklch(74%_0.17_68/0.35)] hover:brightness-105 active:scale-95 transition-all disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
          </form>
        </motion.div>
    </motion.div>
  );
};
