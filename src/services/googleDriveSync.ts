import {
  db,
  getLocalDataUpdatedAt,
  replaceDatabaseFromSync,
  setLocalDataUpdatedAt,
} from '../db/kinoraDb';
import type { FamilyMember } from '../types/member';
import type { Memory } from '../types/memory';
import { validateKinoraBackup } from '../utils/backupValidation';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const KINORA_FOLDER_NAME = 'Kinora';
const KINORA_MEDIA_FOLDER_NAME = 'media';
const KINORA_DATA_FILE_NAME = 'kinora-data.json';
const GDRIVE_REF_PREFIX = 'gdrive://';

const STORAGE_KEYS = {
  token: 'kinora_gdrive_token',
  tokenExpiresAt: 'kinora_gdrive_token_expires_at',
  clientIdOverride: 'kinora_gdrive_client_id',
  lastSyncedLocalAt: 'kinora_gdrive_last_synced_local_at',
  lastSyncedRemoteModifiedTime: 'kinora_gdrive_last_remote_modified_time',
  lastSyncDisplayAt: 'kinora_gdrive_last_sync_display_at',
  autoSyncEnabled: 'kinora_gdrive_auto_sync',
  assetCache: 'kinora_gdrive_asset_cache',
} as const;

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: '' | 'consent' | 'select_account' }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (error: { type: string; message?: string }) => void;
          }) => GoogleTokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

export interface DriveSyncMetadata {
  fileId: string;
  modifiedTime: string;
  size?: string;
}

export interface DriveSyncResult {
  status: 'pushed' | 'pulled' | 'up-to-date' | 'conflict';
  message: string;
  remoteModifiedTime?: string;
}

let gisLoadPromise: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${GIS_SCRIPT_URL}"]`
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('Failed to load Google Sign-In script.')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not reach Google Sign-In. Check your internet connection.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function getConfiguredGoogleClientId(): string {
  const envClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim();
  if (envClientId) return envClientId;
  if (typeof localStorage === 'undefined') return '';
  return localStorage.getItem(STORAGE_KEYS.clientIdOverride)?.trim() || '';
}

export function setCustomGoogleClientId(clientId: string): void {
  if (typeof localStorage === 'undefined') return;
  const trimmed = clientId.trim();
  if (trimmed) {
    localStorage.setItem(STORAGE_KEYS.clientIdOverride, trimmed);
  } else {
    localStorage.removeItem(STORAGE_KEYS.clientIdOverride);
  }
}

export function getAutoSyncEnabled(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return localStorage.getItem(STORAGE_KEYS.autoSyncEnabled) === 'true';
}

export function setAutoSyncEnabled(enabled: boolean): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STORAGE_KEYS.autoSyncEnabled, String(enabled));
}

export function getLastSyncDisplayAt(): number | null {
  if (typeof sessionStorage === 'undefined' && typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(STORAGE_KEYS.lastSyncDisplayAt);
  const num = raw ? Number(raw) : 0;
  return Number.isFinite(num) && num > 0 ? num : null;
}

export function getStoredAccessToken(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  const token = sessionStorage.getItem(STORAGE_KEYS.token);
  const expiresAt = Number(sessionStorage.getItem(STORAGE_KEYS.tokenExpiresAt) || '0');
  if (!token || Date.now() >= expiresAt - 30_000) {
    return null;
  }
  return token;
}

function storeAccessToken(token: string, expiresInSeconds = 3600): void {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(STORAGE_KEYS.token, token);
  sessionStorage.setItem(
    STORAGE_KEYS.tokenExpiresAt,
    String(Date.now() + expiresInSeconds * 1000)
  );
}

export function clearGoogleDriveSession(): void {
  const token = getStoredAccessToken();
  if (token && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(token);
  }
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem(STORAGE_KEYS.token);
    sessionStorage.removeItem(STORAGE_KEYS.tokenExpiresAt);
  }
}

export async function requestGoogleDriveToken(
  interactive = true
): Promise<string> {
  const cached = getStoredAccessToken();
  if (cached) return cached;

  const clientId = getConfiguredGoogleClientId();
  if (!clientId) {
    throw new Error(
      'Google Client ID is not configured. Add VITE_GOOGLE_CLIENT_ID in Vercel or enter it below.'
    );
  }

  await loadGoogleIdentityScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google OAuth client failed to initialize.');
  }

  return new Promise<string>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(
            new Error(
              response.error_description || response.error || 'Google sign-in was cancelled.'
            )
          );
          return;
        }
        storeAccessToken(response.access_token, response.expires_in);
        resolve(response.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Google sign-in popup was closed or blocked.'));
      },
    });

    client.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
  });
}

async function driveFetch(
  url: string,
  token: string,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers });
  if (response.status === 401) {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(STORAGE_KEYS.token);
      sessionStorage.removeItem(STORAGE_KEYS.tokenExpiresAt);
    }
    throw new Error('Google Drive session expired. Please sign in again.');
  }
  return response;
}

async function findFolderId(
  token: string,
  folderName: string,
  parentId?: string
): Promise<string | null> {
  const parentClause = parentId ? ` and '${parentId}' in parents` : '';
  const query = `name = '${folderName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentClause}`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive`;
  const res = await driveFetch(url, token);
  if (!res.ok) throw new Error('Failed to search Google Drive folders.');
  const data = (await res.json()) as { files?: { id: string }[] };
  return data.files?.[0]?.id || null;
}

async function findOrCreateFolder(
  token: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const existingId = await findFolderId(token, folderName, parentId);
  if (existingId) return existingId;

  const res = await driveFetch('https://www.googleapis.com/drive/v3/files?fields=id', token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Failed to create "${folderName}" folder in Google Drive.`);
  const created = (await res.json()) as { id: string };
  return created.id;
}

async function findDataFileMetadata(
  token: string,
  folderId: string
): Promise<DriveSyncMetadata | null> {
  const query = `name = '${KINORA_DATA_FILE_NAME}' and '${folderId}' in parents and trashed = false`;
  const url = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,modifiedTime,size)&spaces=drive`;
  const res = await driveFetch(url, token);
  if (!res.ok) throw new Error('Failed to inspect kinora-data.json in Google Drive.');
  const data = (await res.json()) as {
    files?: { id: string; modifiedTime: string; size?: string }[];
  };
  const file = data.files?.[0];
  return file ? { fileId: file.id, modifiedTime: file.modifiedTime, size: file.size } : null;
}

async function uploadMultipartFile(
  token: string,
  metadata: Record<string, unknown>,
  contentBlob: Blob,
  existingFileId?: string
): Promise<{ id: string; modifiedTime: string }> {
  const boundary = `kinora_boundary_${Math.random().toString(36).slice(2)}`;
  const delimiter = `--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadataPart =
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    '\r\n';
  const mediaHeader = `Content-Type: ${contentBlob.type || 'application/octet-stream'}\r\n\r\n`;

  const body = new Blob([delimiter, metadataPart, delimiter, mediaHeader, contentBlob, closeDelimiter]);

  const url = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart&fields=id,modifiedTime`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';

  const res = await driveFetch(url, token, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive upload failed (${res.status}): ${errText}`);
  }

  return (await res.json()) as { id: string; modifiedTime: string };
}

function getAssetCache(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.assetCache);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveAssetCache(cache: Record<string, string>): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STORAGE_KEYS.assetCache, JSON.stringify(cache));
}

function hashString(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${input.length}`;
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } {
  const [header, dataPart = ''] = dataUrl.split(',', 2);
  const mimeMatch = /^data:([^;]+)/.exec(header || '');
  const mime = mimeMatch?.[1] || 'application/octet-stream';
  const ext = mime.includes('webp')
    ? 'webp'
    : mime.includes('jpeg') || mime.includes('jpg')
      ? 'jpg'
      : mime.includes('png')
        ? 'png'
        : mime.includes('svg')
          ? 'svg'
          : 'bin';

  if (header?.includes(';base64')) {
    const binary = atob(dataPart);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { blob: new Blob([bytes], { type: mime }), ext };
  }

  return { blob: new Blob([decodeURIComponent(dataPart)], { type: mime }), ext };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to decode downloaded image.'));
    reader.readAsDataURL(blob);
  });
}

function shouldExternalizeMedia(url?: string): url is string {
  if (!url) return false;
  if (!url.startsWith('data:image/')) return false;
  // Keep tiny inline SVG seed illustrations directly inside JSON for instant first sync
  if (url.startsWith('data:image/svg+xml') && url.length < 10_000) return false;
  return true;
}

async function externalizeUrl(
  url: string | undefined,
  filePrefix: string,
  token: string,
  mediaFolderId: string,
  assetCache: Record<string, string>
): Promise<string | undefined> {
  if (!shouldExternalizeMedia(url)) return url;

  const contentKey = hashString(url);
  const cachedFileId = assetCache[contentKey];
  if (cachedFileId) {
    return `${GDRIVE_REF_PREFIX}${cachedFileId}`;
  }

  const { blob, ext } = dataUrlToBlob(url);
  const uploaded = await uploadMultipartFile(
    token,
    {
      name: `${filePrefix}-${contentKey}.${ext}`,
      parents: [mediaFolderId],
    },
    blob
  );
  assetCache[contentKey] = uploaded.id;
  return `${GDRIVE_REF_PREFIX}${uploaded.id}`;
}

async function hydrateUrl(
  url: string | undefined,
  token: string,
  downloadCache: Map<string, string>,
  assetCache: Record<string, string>
): Promise<string | undefined> {
  if (!url || !url.startsWith(GDRIVE_REF_PREFIX)) return url;
  const fileId = url.slice(GDRIVE_REF_PREFIX.length);
  if (!fileId) return undefined;

  const cached = downloadCache.get(fileId);
  if (cached) return cached;

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    token
  );
  if (!res.ok) {
    throw new Error(`Failed to download media asset (${fileId}) from Google Drive.`);
  }
  const blob = await res.blob();
  const dataUrl = await blobToDataUrl(blob);
  downloadCache.set(fileId, dataUrl);
  assetCache[hashString(dataUrl)] = fileId;
  return dataUrl;
}

/**
 * Inspects whether a remote kinora-data.json file exists in the user's Google Drive.
 */
export async function checkRemoteDriveStatus(
  token: string
): Promise<{
  folderId: string | null;
  remoteFile: DriveSyncMetadata | null;
  hasConflict: boolean;
  remoteNewer: boolean;
  localNewer: boolean;
}> {
  const folderId = await findFolderId(token, KINORA_FOLDER_NAME);
  if (!folderId) {
    return {
      folderId: null,
      remoteFile: null,
      hasConflict: false,
      remoteNewer: false,
      localNewer: getLocalDataUpdatedAt() > 0,
    };
  }

  const remoteFile = await findDataFileMetadata(token, folderId);
  const lastSyncedLocalAt = Number(localStorage.getItem(STORAGE_KEYS.lastSyncedLocalAt) || '0');
  const lastSyncedRemoteModified =
    localStorage.getItem(STORAGE_KEYS.lastSyncedRemoteModifiedTime) || '';
  const localUpdatedAt = getLocalDataUpdatedAt();

  const localNewer = localUpdatedAt > lastSyncedLocalAt;
  const remoteNewer = Boolean(
    remoteFile &&
      (!lastSyncedRemoteModified ||
        new Date(remoteFile.modifiedTime).getTime() >
          new Date(lastSyncedRemoteModified).getTime())
  );

  return {
    folderId,
    remoteFile,
    hasConflict: localNewer && remoteNewer,
    remoteNewer,
    localNewer,
  };
}

/**
 * Pushes local IndexedDB records + externalized media blobs to Google Drive (Kinora/kinora-data.json).
 */
export async function pushToGoogleDrive(
  token: string,
  options: { forceOverwrite?: boolean } = {}
): Promise<DriveSyncResult> {
  const status = await checkRemoteDriveStatus(token);
  if (status.hasConflict && !options.forceOverwrite) {
    return {
      status: 'conflict',
      message:
        'Google Drive was updated from another device since your last sync. Pull latest first or force overwrite.',
      remoteModifiedTime: status.remoteFile?.modifiedTime,
    };
  }

  const folderId = status.folderId || (await findOrCreateFolder(token, KINORA_FOLDER_NAME));
  const existingFile = status.remoteFile || (await findDataFileMetadata(token, folderId));
  const mediaFolderId = await findOrCreateFolder(token, KINORA_MEDIA_FOLDER_NAME, folderId);

  const [members, relationships, memories] = await Promise.all([
    db.members.toArray(),
    db.relationships.toArray(),
    db.memories.toArray(),
  ]);

  const assetCache = getAssetCache();

  const externalizedMembers: FamilyMember[] = await Promise.all(
    members.map(async (m) => ({
      ...m,
      avatarUrl: await externalizeUrl(m.avatarUrl, `avatar-${m.id}`, token, mediaFolderId, assetCache),
    }))
  );

  const externalizedMemories: Memory[] = await Promise.all(
    memories.map(async (mem) => ({
      ...mem,
      imageUrl:
        (await externalizeUrl(mem.imageUrl, `mem-${mem.id}`, token, mediaFolderId, assetCache)) ||
        mem.imageUrl,
      thumbnailUrl: await externalizeUrl(
        mem.thumbnailUrl,
        `thumb-${mem.id}`,
        token,
        mediaFolderId,
        assetCache
      ),
    }))
  );

  saveAssetCache(assetCache);

  const localNow = Math.max(getLocalDataUpdatedAt(), Date.now());
  const payload = {
    app: 'Kinora',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    updatedAt: localNow,
    data: {
      members: externalizedMembers,
      relationships,
      memories: externalizedMemories,
    },
  };

  const jsonBlob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const uploaded = await uploadMultipartFile(
    token,
    {
      name: KINORA_DATA_FILE_NAME,
      ...(existingFile ? {} : { parents: [folderId] }),
    },
    jsonBlob,
    existingFile?.fileId
  );

  setLocalDataUpdatedAt(localNow);
  localStorage.setItem(STORAGE_KEYS.lastSyncedLocalAt, String(localNow));
  localStorage.setItem(STORAGE_KEYS.lastSyncedRemoteModifiedTime, uploaded.modifiedTime);
  localStorage.setItem(STORAGE_KEYS.lastSyncDisplayAt, String(Date.now()));

  return {
    status: 'pushed',
    message: 'Synced local family tree & photos to Google Drive.',
    remoteModifiedTime: uploaded.modifiedTime,
  };
}

/**
 * Downloads Kinora/kinora-data.json and referenced media files from Google Drive into IndexedDB.
 */
export async function pullFromGoogleDrive(
  token: string,
  options: { forcePull?: boolean } = {}
): Promise<DriveSyncResult> {
  const status = await checkRemoteDriveStatus(token);
  if (!status.remoteFile) {
    return {
      status: 'up-to-date',
      message: 'No kinora-data.json found in Google Drive yet. Push from a device to create it.',
    };
  }

  if (status.hasConflict && !options.forcePull) {
    return {
      status: 'conflict',
      message:
        'Both this device and Google Drive have unsynced changes. Choose whether to pull Drive or overwrite Drive.',
      remoteModifiedTime: status.remoteFile.modifiedTime,
    };
  }

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(status.remoteFile.fileId)}?alt=media`,
    token
  );
  if (!res.ok) {
    throw new Error('Failed to download kinora-data.json from Google Drive.');
  }

  const parsed: unknown = await res.json();
  const validation = validateKinoraBackup(parsed);
  if (!validation.valid) {
    throw new Error(`Invalid Drive backup: ${validation.error}`);
  }

  const assetCache = getAssetCache();
  const downloadCache = new Map<string, string>();

  const hydratedMembers: FamilyMember[] = await Promise.all(
    validation.data.members.map(async (m) => ({
      ...m,
      avatarUrl: await hydrateUrl(m.avatarUrl, token, downloadCache, assetCache),
    }))
  );

  const hydratedMemories: Memory[] = await Promise.all(
    validation.data.memories.map(async (mem) => ({
      ...mem,
      imageUrl:
        (await hydrateUrl(mem.imageUrl, token, downloadCache, assetCache)) || mem.imageUrl,
      thumbnailUrl: await hydrateUrl(mem.thumbnailUrl, token, downloadCache, assetCache),
    }))
  );

  saveAssetCache(assetCache);

  const remoteUpdatedAt =
    typeof (parsed as { updatedAt?: unknown }).updatedAt === 'number'
      ? (parsed as { updatedAt: number }).updatedAt
      : new Date(status.remoteFile.modifiedTime).getTime();

  await replaceDatabaseFromSync(
    {
      members: hydratedMembers,
      relationships: validation.data.relationships,
      memories: hydratedMemories,
    },
    remoteUpdatedAt
  );

  localStorage.setItem(STORAGE_KEYS.lastSyncedLocalAt, String(remoteUpdatedAt));
  localStorage.setItem(
    STORAGE_KEYS.lastSyncedRemoteModifiedTime,
    status.remoteFile.modifiedTime
  );
  localStorage.setItem(STORAGE_KEYS.lastSyncDisplayAt, String(Date.now()));

  return {
    status: 'pulled',
    message: 'Restored latest family tree & photos from Google Drive.',
    remoteModifiedTime: status.remoteFile.modifiedTime,
  };
}

/**
 * Smart two-way sync: pulls if only Drive changed, pushes if only local changed,
 * or reports conflict if both devices modified data independently.
 */
export async function syncWithGoogleDrive(token: string): Promise<DriveSyncResult> {
  const status = await checkRemoteDriveStatus(token);

  if (!status.remoteFile) {
    return pushToGoogleDrive(token, { forceOverwrite: true });
  }
  if (status.hasConflict) {
    return {
      status: 'conflict',
      message:
        'Both this device and Google Drive have newer changes. Choose Pull Latest or Overwrite Drive.',
      remoteModifiedTime: status.remoteFile.modifiedTime,
    };
  }
  if (status.remoteNewer) {
    return pullFromGoogleDrive(token, { forcePull: true });
  }
  if (status.localNewer) {
    return pushToGoogleDrive(token, { forceOverwrite: true });
  }

  localStorage.setItem(STORAGE_KEYS.lastSyncDisplayAt, String(Date.now()));
  return {
    status: 'up-to-date',
    message: 'Already up to date with Google Drive.',
    remoteModifiedTime: status.remoteFile.modifiedTime,
  };
}
