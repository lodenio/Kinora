import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Cloud,
  CloudOff,
  RefreshCw,
  UploadCloud,
  DownloadCloud,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
} from 'lucide-react';
import {
  checkRemoteDriveStatus,
  clearGoogleDriveSession,
  getConfiguredGoogleClientId,
  getLastSyncDisplayAt,
  getStoredAccessToken,
  pullFromGoogleDrive,
  pushToGoogleDrive,
  requestGoogleDriveToken,
  setAutoSyncEnabled,
  setCustomGoogleClientId,
  syncWithGoogleDrive,
  type DriveSyncResult,
} from '../../services/googleDriveSync';

interface GoogleDriveSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSyncComplete: (result: DriveSyncResult) => void;
  onConnectionChange: (connected: boolean) => void;
  autoSyncEnabled: boolean;
  onToggleAutoSync: (enabled: boolean) => void;
}

export const GoogleDriveSyncModal: React.FC<GoogleDriveSyncModalProps> = ({
  isOpen,
  onClose,
  onSyncComplete,
  onConnectionChange,
  autoSyncEnabled,
  onToggleAutoSync,
}) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <GoogleDriveSyncModalContent
          key="gdrive-sync-modal"
          onClose={onClose}
          onSyncComplete={onSyncComplete}
          onConnectionChange={onConnectionChange}
          autoSyncEnabled={autoSyncEnabled}
          onToggleAutoSync={onToggleAutoSync}
        />
      )}
    </AnimatePresence>
  );
};

const GoogleDriveSyncModalContent: React.FC<Omit<GoogleDriveSyncModalProps, 'isOpen'>> = ({
  onClose,
  onSyncComplete,
  onConnectionChange,
  autoSyncEnabled,
  onToggleAutoSync,
}) => {
  const [isConnected, setIsConnected] = useState<boolean>(() => Boolean(getStoredAccessToken()));
  const [clientIdInput, setClientIdInput] = useState<string>(() => getConfiguredGoogleClientId());
  const [showClientIdEditor, setShowClientIdEditor] = useState<boolean>(
    () => !getConfiguredGoogleClientId()
  );
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [conflictRemoteTime, setConflictRemoteTime] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(() => getLastSyncDisplayAt());
  const [remoteInfo, setRemoteInfo] = useState<string | null>(null);

  const hasEnvClientId = Boolean(
    (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim()
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isBusy, onClose]);

  const ensureToken = async (): Promise<string> => {
    const existing = getStoredAccessToken();
    if (existing) return existing;
    const freshToken = await requestGoogleDriveToken(true);
    setIsConnected(true);
    onConnectionChange(true);
    return freshToken;
  };

  const refreshRemoteInfo = async (token: string) => {
    const status = await checkRemoteDriveStatus(token);
    if (status.remoteFile) {
      const formatted = new Date(status.remoteFile.modifiedTime).toLocaleString();
      setRemoteInfo(`Cloud backup updated: ${formatted}`);
    } else {
      setRemoteInfo('No Kinora/kinora-data.json file in Drive yet.');
    }
  };

  const handleConnectAndSync = async () => {
    setErrorMessage(null);
    setConflictRemoteTime(null);
    if (!hasEnvClientId) {
      setCustomGoogleClientId(clientIdInput);
    }

    setIsBusy(true);
    try {
      const token = await ensureToken();
      const result = await syncWithGoogleDrive(token);
      if (result.status === 'conflict') {
        setConflictRemoteTime(result.remoteModifiedTime || 'newer');
        await refreshRemoteInfo(token);
      } else {
        setLastSyncAt(getLastSyncDisplayAt());
        await refreshRemoteInfo(token);
        onSyncComplete(result);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google Drive sync failed.';
      setErrorMessage(msg);
      if (!getStoredAccessToken()) {
        setIsConnected(false);
        onConnectionChange(false);
      }
    } finally {
      setIsBusy(false);
    }
  };

  const handlePush = async (forceOverwrite = false) => {
    setErrorMessage(null);
    setIsBusy(true);
    try {
      const token = await ensureToken();
      const result = await pushToGoogleDrive(token, { forceOverwrite });
      if (result.status === 'conflict') {
        setConflictRemoteTime(result.remoteModifiedTime || 'newer');
        await refreshRemoteInfo(token);
      } else {
        setConflictRemoteTime(null);
        setLastSyncAt(getLastSyncDisplayAt());
        await refreshRemoteInfo(token);
        onSyncComplete(result);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Push to Google Drive failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handlePull = async (forcePull = false) => {
    setErrorMessage(null);
    setIsBusy(true);
    try {
      const token = await ensureToken();
      const result = await pullFromGoogleDrive(token, { forcePull });
      if (result.status === 'conflict') {
        setConflictRemoteTime(result.remoteModifiedTime || 'newer');
        await refreshRemoteInfo(token);
      } else {
        setConflictRemoteTime(null);
        setLastSyncAt(getLastSyncDisplayAt());
        await refreshRemoteInfo(token);
        onSyncComplete(result);
      }
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Pull from Google Drive failed.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisconnect = () => {
    clearGoogleDriveSession();
    setIsConnected(false);
    setRemoteInfo(null);
    setConflictRemoteTime(null);
    setAutoSyncEnabled(false);
    onToggleAutoSync(false);
    onConnectionChange(false);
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
          if (!isBusy) onClose();
        }}
        className="fixed inset-0 bg-black/40 backdrop-blur-xs"
      />

      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        className="relative w-full max-w-md max-h-[92vh] bg-[#fdfbf7] rounded-3xl border border-[oklch(88%_0.015_80)] shadow-[0_25px_60px_-15px_oklch(20%_0.03_55/0.3)] overflow-hidden flex flex-col z-10"
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[oklch(90%_0.015_80)] bg-white/70 backdrop-blur-sm flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div
              className={`p-2 rounded-xl ${
                isConnected
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-[oklch(95%_0.04_75)] text-[oklch(62%_0.16_68)]'
              }`}
            >
              <Cloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-['Lobster_Two'] text-xl font-bold text-[oklch(22%_0.03_55)]">
                Google Drive Sync
              </h2>
              <p className="text-[11px] text-[oklch(55%_0.02_60)]">
                Sync `kinora-data.json` &amp; photos across phone and laptop
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="p-2 rounded-xl text-[oklch(40%_0.02_55)] hover:bg-[oklch(96%_0.01_80)] transition-colors active:scale-95 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* Status Card */}
          <div className="p-3.5 rounded-2xl bg-white border border-[oklch(90%_0.015_80)] space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold">
                {isConnected ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span className="text-emerald-800">Connected to Google Drive</span>
                  </>
                ) : (
                  <>
                    <CloudOff className="w-4 h-4 text-[oklch(55%_0.02_60)]" />
                    <span className="text-[oklch(45%_0.02_55)]">Not connected</span>
                  </>
                )}
              </div>
              {!hasEnvClientId && (
                <button
                  type="button"
                  onClick={() => setShowClientIdEditor((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[oklch(55%_0.14_68)] hover:underline"
                >
                  <KeyRound className="w-3 h-3" />
                  <span>{showClientIdEditor ? 'Hide Client ID' : 'Client ID'}</span>
                </button>
              )}
            </div>

            {lastSyncAt && (
              <p className="text-[11px] text-[oklch(55%_0.02_60)]">
                Last synced on this device: {new Date(lastSyncAt).toLocaleString()}
              </p>
            )}
            {remoteInfo && (
              <p className="text-[11px] text-[oklch(45%_0.03_55)] font-medium">{remoteInfo}</p>
            )}
          </div>

          {/* Client ID Input (only shown when VITE_GOOGLE_CLIENT_ID is not baked in) */}
          {!hasEnvClientId && showClientIdEditor && (
            <div className="p-3.5 rounded-2xl bg-[oklch(97%_0.015_80)] border border-[oklch(90%_0.02_80)] space-y-2">
              <label className="block text-xs font-semibold text-[oklch(35%_0.03_55)]">
                Google OAuth Web Client ID
              </label>
              <input
                type="text"
                placeholder="xxxx.apps.googleusercontent.com"
                value={clientIdInput}
                onChange={(e) => {
                  setClientIdInput(e.target.value);
                  setCustomGoogleClientId(e.target.value);
                }}
                className="w-full px-3 py-2 rounded-xl bg-white border border-[oklch(88%_0.015_80)] text-xs text-[oklch(22%_0.03_55)] focus:ring-2 focus:ring-[oklch(74%_0.17_68)] focus:outline-none"
              />
              <p className="text-[10px] text-[oklch(55%_0.02_60)] leading-relaxed">
                Tip: Set <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code> in Vercel
                Environment Variables so you don&apos;t have to enter this on each device.
              </p>
            </div>
          )}

          {/* Conflict Resolution Prompt */}
          {conflictRemoteTime && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
              <div className="flex items-start gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <p className="font-bold">Sync conflict detected</p>
                  <p className="mt-0.5">
                    Both this device and Google Drive have unsynced changes. Choose which version to
                    keep:
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handlePull(true)}
                  className="flex-1 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors active:scale-95 disabled:opacity-50"
                >
                  Pull Latest from Drive
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handlePush(true)}
                  className="flex-1 px-3 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-semibold transition-colors active:scale-95 disabled:opacity-50"
                >
                  Overwrite Drive
                </button>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {errorMessage && (
            <div className="px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {errorMessage}
            </div>
          )}

          {/* Primary Actions */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleConnectAndSync()}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[oklch(74%_0.17_68)] to-[oklch(68%_0.18_28)] text-white text-xs sm:text-sm font-semibold shadow-[0_4px_16px_-2px_oklch(74%_0.17_68/0.35)] hover:brightness-105 active:scale-95 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
              <span>
                {isBusy
                  ? 'Syncing with Google Drive...'
                  : isConnected
                    ? 'Sync Now'
                    : 'Sign in with Google & Sync'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handlePush(false)}
                className="py-2 px-3 rounded-xl bg-white border border-[oklch(88%_0.015_80)] text-xs font-semibold text-[oklch(25%_0.03_55)] hover:bg-[oklch(96%_0.01_80)] active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <UploadCloud className="w-3.5 h-3.5 text-[oklch(62%_0.16_68)]" />
                <span>Push to Drive</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handlePull(false)}
                className="py-2 px-3 rounded-xl bg-white border border-[oklch(88%_0.015_80)] text-xs font-semibold text-[oklch(25%_0.03_55)] hover:bg-[oklch(96%_0.01_80)] active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <DownloadCloud className="w-3.5 h-3.5 text-[oklch(55%_0.14_150)]" />
                <span>Pull from Drive</span>
              </button>
            </div>
          </div>

          {/* Auto-sync toggle */}
          <div className="pt-2 border-t border-[oklch(90%_0.015_80)] flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-[oklch(28%_0.03_55)]">
                Auto-sync edits while connected
              </p>
              <p className="text-[10px] text-[oklch(58%_0.02_60)]">
                Automatically updates Drive ~2s after local changes
              </p>
            </div>
            <input
              type="checkbox"
              checked={autoSyncEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setAutoSyncEnabled(next);
                onToggleAutoSync(next);
              }}
              className="w-4 h-4 rounded text-[oklch(74%_0.17_68)] focus:ring-[oklch(74%_0.17_68)]"
            />
          </div>

          {isConnected && (
            <div className="flex justify-end">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleDisconnect}
                className="text-xs font-semibold text-[oklch(55%_0.16_28)] hover:underline disabled:opacity-50"
              >
                Disconnect Google Drive
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
};
