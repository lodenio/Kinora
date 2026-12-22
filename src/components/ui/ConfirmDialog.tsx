import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="confirm-dialog-root"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 select-none"
        >
          <div
            onClick={onCancel}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.16 }}
            className="relative w-full max-w-sm bg-[#fdfbf7] rounded-3xl border border-[oklch(88%_0.015_80)] shadow-[0_25px_60px_-15px_oklch(20%_0.03_55/0.35)] overflow-hidden z-10 font-['Raleway']"
          >
            <div className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div
                    className={`p-2 rounded-xl shrink-0 ${
                      variant === 'danger'
                        ? 'bg-rose-100 text-rose-600'
                        : 'bg-[oklch(95%_0.04_75)] text-[oklch(62%_0.16_68)]'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <h3 className="font-['Lobster_Two'] text-xl font-bold text-[oklch(22%_0.03_55)]">
                    {title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={onCancel}
                  className="p-1.5 rounded-xl text-[oklch(45%_0.02_55)] hover:bg-[oklch(95%_0.01_80)] active:scale-95"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-[oklch(40%_0.02_55)] leading-relaxed">
                {message}
              </p>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[oklch(40%_0.02_55)] hover:bg-[oklch(95%_0.01_80)] transition-colors active:scale-95"
                >
                  {cancelLabel}
                </button>
                <button
                  type="button"
                  onClick={onConfirm}
                  className={`px-4 py-2 rounded-xl text-white text-xs sm:text-sm font-semibold shadow-xs transition-all active:scale-95 ${
                    variant === 'danger'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-gradient-to-r from-[oklch(74%_0.17_68)] to-[oklch(68%_0.18_28)] hover:brightness-105'
                  }`}
                >
                  {confirmLabel}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
