import type { RecentVaultEntry, WorkspaceRef } from '../types.ts';

const RECENT_VAULTS_PREFIX = 'synapse_recent_vaults:';
const AUTO_RECONNECT_PREFIX = 'synapse_auto_reconnect:';
const MAX_RECENT_VAULTS = 8;

function isValidEntry(value: unknown): value is RecentVaultEntry {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.rootFolderId === 'string' &&
    v.rootFolderId.length > 0 &&
    typeof v.name === 'string' &&
    v.name.length > 0 &&
    typeof v.parentFolderId === 'string' &&
    typeof v.parentFolderName === 'string' &&
    typeof v.lastUsedAt === 'string'
  );
}

export function getRecentVaults(uid: string): RecentVaultEntry[] {
  if (!uid || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${RECENT_VAULTS_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidEntry).slice(0, MAX_RECENT_VAULTS);
  } catch {
    return [];
  }
}

function saveRecentVaults(uid: string, entries: RecentVaultEntry[]) {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${RECENT_VAULTS_PREFIX}${uid}`,
      JSON.stringify(entries.slice(0, MAX_RECENT_VAULTS))
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function recordRecentVault(uid: string, workspace: WorkspaceRef): RecentVaultEntry[] {
  const nextEntry: RecentVaultEntry = {
    rootFolderId: workspace.rootFolderId,
    name: workspace.name,
    parentFolderId: workspace.parentFolderId,
    parentFolderName: workspace.parentFolderName,
    lastUsedAt: new Date().toISOString(),
  };
  const current = getRecentVaults(uid);
  const filtered = current.filter((item) => item.rootFolderId !== nextEntry.rootFolderId);
  const updated = [nextEntry, ...filtered].slice(0, MAX_RECENT_VAULTS);
  saveRecentVaults(uid, updated);
  return updated;
}

export function removeRecentVault(uid: string, rootFolderId: string): RecentVaultEntry[] {
  const current = getRecentVaults(uid);
  const updated = current.filter((item) => item.rootFolderId !== rootFolderId);
  saveRecentVaults(uid, updated);
  return updated;
}

export function mergeDiscoveredVaults(
  localEntries: RecentVaultEntry[],
  discoveredEntries: RecentVaultEntry[]
): RecentVaultEntry[] {
  const seen = new Set<string>();
  const merged: RecentVaultEntry[] = [];

  for (const item of localEntries) {
    if (!seen.has(item.rootFolderId)) {
      seen.add(item.rootFolderId);
      merged.push(item);
    }
  }

  for (const item of discoveredEntries) {
    if (!seen.has(item.rootFolderId)) {
      seen.add(item.rootFolderId);
      merged.push(item);
    }
  }

  return merged.slice(0, MAX_RECENT_VAULTS);
}

export function getAutoReconnectEnabled(uid: string): boolean {
  if (!uid || typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(`${AUTO_RECONNECT_PREFIX}${uid}`);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoReconnectEnabled(uid: string, enabled: boolean) {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${AUTO_RECONNECT_PREFIX}${uid}`, String(enabled));
  } catch {
    // Non-fatal
  }
}

const RETURNING_USER_KEY = 'synapse_returning_user';

export function getHasConnectedBefore(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(RETURNING_USER_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setHasConnectedBefore(connected: boolean) {
  if (typeof window === 'undefined') return;
  try {
    if (connected) {
      window.localStorage.setItem(RETURNING_USER_KEY, 'true');
    } else {
      window.localStorage.removeItem(RETURNING_USER_KEY);
    }
  } catch {
    // Non-fatal
  }
}
