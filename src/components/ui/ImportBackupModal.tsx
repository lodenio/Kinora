import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload, FileJson, X } from 'lucide-react';

interface ImportBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportFile: (file: File) => Promise<{ success: boolean; error?: string }>;
}

export const ImportBackupModal: React.FC<ImportBackupModalProps> = ({
  isOpen,
  onClose,
  onImportFile,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <ImportBackupModalContent
          key="import-backup-modal"
          onClose={onClose}
          onImportFile={onImportFile}
        />
      )}
    </AnimatePresence>
  );
};

const ImportBackupModalContent: React.FC<Omit<ImportBackupModalProps, 'isOpen'>> = ({
  onClose,
  onImportFile,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isImporting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isImporting, onClose]);

  const handleFile = async (file: File) => {
    setErrorMessage(null);
    setIsImporting(true);
    try {
      const res = await onImportFile(file);
      if (res.success) {
        onClose();
      } else {
        setErrorMessage(res.error || 'Failed to import backup file.');
      }
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 select-none font-['Raleway']"
    >
      <div
        onClick={() => {
          if (!isImporting) onClose();
        }}
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        className="relative w-full max-w-md bg-[#fdfbf7] rounded-3xl border border-[oklch(88%_0.015_80)] shadow-[0_25px_60px_-15px_oklch(20%_0.03_55/0.3)] overflow-hidden z-10"
      >
        <div className="p-4 sm:p-5 border-b border-[oklch(90%_0.015_80)] bg-white/70 backdrop-blur-sm flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[oklch(93%_0.04_150)] text-[oklch(50%_0.14_150)]">
              <FileJson className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-['Lobster_Two'] text-xl font-bold text-[oklch(22%_0.03_55)]">
                Restore Backup
              </h2>
              <p className="text-[11px] text-[oklch(55%_0.02_60)]">
                Import a Kinora JSON archive
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isImporting}
            onClick={onClose}
            className="p-2 rounded-xl text-[oklch(40%_0.02_55)] hover:bg-[oklch(96%_0.01_80)] transition-colors active:scale-95 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-4">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) {
                void handleFile(file);
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all ${
              isDragging
                ? 'border-[oklch(65%_0.14_150)] bg-[oklch(95%_0.03_150)]'
                : 'border-[oklch(85%_0.02_80)] bg-white hover:border-[oklch(65%_0.14_150)]'
            }`}
          >
            <Upload className="w-9 h-9 mx-auto text-[oklch(55%_0.14_150)] stroke-[1.6] mb-2" />
            <p className="text-xs sm:text-sm font-semibold text-[oklch(25%_0.03_55)]">
              Drag and drop your `.json` backup here
            </p>
            <p className="text-[11px] text-[oklch(58%_0.02_55)] mt-1">
              Or choose a file from your device
            </p>

            <label className="cursor-pointer inline-flex items-center gap-1.5 mt-3 px-4 py-2 rounded-xl bg-[oklch(94%_0.03_150)] hover:bg-[oklch(90%_0.04_150)] text-xs font-semibold text-[oklch(30%_0.08_150)] transition-colors active:scale-95">
              <Upload className="w-3.5 h-3.5" />
              <span>{isImporting ? 'Restoring...' : 'Choose JSON File'}</span>
              <input
                type="file"
                accept=".json,application/json"
                disabled={isImporting}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    void handleFile(file);
                  }
                }}
              />
            </label>
          </div>

          {errorMessage && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {errorMessage}
            </div>
          )}

          <p className="text-[11px] text-[oklch(55%_0.02_60)] leading-relaxed">
            Importing replaces the current local family tree with the records from the backup file.
          </p>
        </div>
      </motion.div>
    </motion.div>
  );
};
