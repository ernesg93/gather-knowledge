import type {
  RecentVaultEntry,
  SchemaConfig,
  VaultLogEntry,
  WikiIndex,
  WorkspaceRef,
} from '../types.ts';
import {
  appendVaultLogMarkdown,
  createDefaultSchemaConfig,
  createInitialVaultLogMarkdown,
  getEffectiveLLMPreferences,
  getEffectiveLLMProfiles,
  renderIndexMarkdown,
  renderSchemaMarkdown,
} from './markdownUtils.ts';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

interface DriveFileMeta {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  version?: string;
  webViewLink?: string;
}

// Stage 2 Engram-style content cache validated by Drive modifiedTime
const contentCache = new Map<string, { modifiedTime: string; content: string }>();

export function clearDriveContentCache() {
  contentCache.clear();
}

export function isContentCached(fileId: string, modifiedTime?: string): boolean {
  if (!modifiedTime) return false;
  const entry = contentCache.get(fileId);
  return Boolean(entry && entry.modifiedTime === modifiedTime);
}

async function driveFetch(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google Drive API (${res.status}): ${errText}`);
  }
  return res;
}

export async function findChildByName(
  accessToken: string,
  parentId: string,
  name: string,
  mimeType?: string
): Promise<DriveFileMeta | null> {
  const escaped = name.replace(/'/g, "\\'");
  const qParts = [`name = '${escaped}'`, 'trashed = false'];
  if (parentId !== 'root') {
    qParts.push(`'${parentId}' in parents`);
  } else {
    qParts.push(`'root' in parents`);
  }
  if (mimeType) {
    qParts.push(`mimeType = '${mimeType}'`);
  }
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(qParts.join(' and '))}&fields=files(id,name,mimeType,modifiedTime,version,webViewLink)&pageSize=5`;
  const res = await driveFetch(url, accessToken);
  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files?.[0] ?? null;
}

export async function listChildren(
  accessToken: string,
  parentId: string
): Promise<DriveFileMeta[]> {
  const q = `'${parentId}' in parents and trashed = false`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,mimeType,modifiedTime,version,webViewLink)&pageSize=200`;
  const res = await driveFetch(url, accessToken);
  const data = (await res.json()) as { files?: DriveFileMeta[] };
  return data.files ?? [];
}

export async function createFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<DriveFileMeta> {
  const body: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId && parentId !== 'root') {
    body.parents = [parentId];
  }
  const res = await driveFetch(`${DRIVE_API}/files?fields=id,name,mimeType,modifiedTime,webViewLink`, accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as DriveFileMeta;
}

export async function ensureFolder(
  accessToken: string,
  name: string,
  parentId: string
): Promise<DriveFileMeta> {
  const existing = await findChildByName(
    accessToken,
    parentId,
    name,
    'application/vnd.google-apps.folder'
  );
  if (existing) return existing;
  return createFolder(accessToken, name, parentId);
}

export async function readDriveTextFile(
  accessToken: string,
  fileId: string,
  knownModifiedTime?: string
): Promise<{ content: string; modifiedTime: string; fromCache: boolean }> {
  if (knownModifiedTime) {
    const cached = contentCache.get(fileId);
    if (cached && cached.modifiedTime === knownModifiedTime) {
      return { content: cached.content, modifiedTime: cached.modifiedTime, fromCache: true };
    }
  }

  const metaRes = await driveFetch(
    `${DRIVE_API}/files/${fileId}?fields=id,modifiedTime`,
    accessToken
  );
  const meta = (await metaRes.json()) as { modifiedTime?: string };
  const modTime = meta.modifiedTime ?? knownModifiedTime ?? new Date().toISOString();

  const cachedAfterMeta = contentCache.get(fileId);
  if (cachedAfterMeta && cachedAfterMeta.modifiedTime === modTime) {
    return { content: cachedAfterMeta.content, modifiedTime: modTime, fromCache: true };
  }

  const res = await driveFetch(`${DRIVE_API}/files/${fileId}?alt=media`, accessToken);
  const content = await res.text();
  contentCache.set(fileId, { modifiedTime: modTime, content });
  return { content, modifiedTime: modTime, fromCache: false };
}

export async function upsertDriveTextFile(
  accessToken: string,
  params: {
    fileId?: string;
    name: string;
    parentId: string;
    content: string;
    mimeType?: string;
  }
): Promise<DriveFileMeta> {
  const mime = params.mimeType ?? 'text/markdown';
  const boundary = `synapse_boundary_${Date.now()}`;
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType: mime,
  };
  if (!params.fileId && params.parentId && params.parentId !== 'root') {
    metadata.parents = [params.parentId];
  }

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${mime}; charset=UTF-8`,
    '',
    params.content,
    `--${boundary}--`,
  ].join('\r\n');

  const endpoint = params.fileId
    ? `${DRIVE_UPLOAD_API}/files/${params.fileId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,version,webViewLink`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,version,webViewLink`;

  const res = await driveFetch(endpoint, accessToken, {
    method: params.fileId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  const saved = (await res.json()) as DriveFileMeta;
  if (saved.id && saved.modifiedTime) {
    contentCache.set(saved.id, { modifiedTime: saved.modifiedTime, content: params.content });
  }
  return saved;
}

export async function uploadDriveBinaryFile(
  accessToken: string,
  params: {
    name: string;
    parentId: string;
    mimeType: string;
    base64Data: string;
  }
): Promise<DriveFileMeta> {
  const metadata = {
    name: params.name,
    mimeType: params.mimeType,
    parents: params.parentId !== 'root' ? [params.parentId] : undefined,
  };

  const binaryStr = atob(params.base64Data);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    bytes[i] = binaryStr.charCodeAt(i);
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', new Blob([bytes], { type: params.mimeType }));

  const res = await driveFetch(
    `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`,
    accessToken,
    {
      method: 'POST',
      body: form,
    }
  );
  return (await res.json()) as DriveFileMeta;
}

export async function upsertCategoryGoogleDoc(
  accessToken: string,
  params: {
    existingDocId?: string;
    title: string;
    parentId: string;
    htmlContent: string;
  }
): Promise<DriveFileMeta> {
  const boundary = `synapse_gdoc_${Date.now()}`;
  const metadata: Record<string, unknown> = {
    name: params.title,
    mimeType: 'application/vnd.google-apps.document',
  };
  if (!params.existingDocId && params.parentId !== 'root') {
    metadata.parents = [params.parentId];
  }

  const multipartBody = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    params.htmlContent,
    `--${boundary}--`,
  ].join('\r\n');

  const endpoint = params.existingDocId
    ? `${DRIVE_UPLOAD_API}/files/${params.existingDocId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink`;

  const res = await driveFetch(endpoint, accessToken, {
    method: params.existingDocId ? 'PATCH' : 'POST',
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartBody,
  });

  return (await res.json()) as DriveFileMeta;
}

export async function trashDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API}/files/${fileId}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  contentCache.delete(fileId);
}

export async function restoreDriveFile(accessToken: string, fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API}/files/${fileId}`, accessToken, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: false }),
  });
  contentCache.delete(fileId);
}

/** Backwards-compatible alias that safely moves files to Google Drive Trash instead of permanently deleting them. */
export async function deleteDriveFile(accessToken: string, fileId: string): Promise<void> {
  await trashDriveFile(accessToken, fileId);
}

export async function readVaultLogFromDrive(
  accessToken: string,
  rootFolderId: string
): Promise<{ fileId: string; content: string; modifiedTime?: string }> {
  const existing = await findChildByName(accessToken, rootFolderId, 'log.md');
  if (!existing) {
    const initial = createInitialVaultLogMarkdown();
    const created = await upsertDriveTextFile(accessToken, {
      name: 'log.md',
      parentId: rootFolderId,
      content: initial,
    });
    return { fileId: created.id, content: initial, modifiedTime: created.modifiedTime };
  }
  const res = await driveFetch(`${DRIVE_API}/files/${existing.id}?alt=media`, accessToken);
  const content = await res.text();
  return { fileId: existing.id, content, modifiedTime: existing.modifiedTime };
}

export async function appendVaultLogToDrive(
  accessToken: string,
  rootFolderId: string,
  entry: VaultLogEntry
): Promise<string> {
  const current = await readVaultLogFromDrive(accessToken, rootFolderId);
  const nextContent = appendVaultLogMarkdown(current.content, entry);
  await upsertDriveTextFile(accessToken, {
    fileId: current.fileId,
    name: 'log.md',
    parentId: rootFolderId,
    content: nextContent,
  });
  return nextContent;
}

export interface DirectoryInspectionResult {
  status: 'empty_or_new' | 'hydrated_existing_vault' | 'has_unindexed_files';
  targetVaultFolderId?: string;
  targetVaultFolderName: string;
  parentFolderId: string;
  parentFolderName: string;
  existingIndexFileId?: string;
  unindexedFiles: DriveFileMeta[];
}

export async function inspectDirectoryForVault(
  accessToken: string,
  parentFolderId: string,
  parentFolderName: string
): Promise<DirectoryInspectionResult> {
  // Check if selected folder itself already contains index.json or SCHEMA.md
  if (parentFolderId !== 'root') {
    const directChildren = await listChildren(accessToken, parentFolderId);
    const directIndex = directChildren.find((f) => f.name === 'index.json');
    if (directIndex) {
      return {
        status: 'hydrated_existing_vault',
        targetVaultFolderId: parentFolderId,
        targetVaultFolderName: parentFolderName,
        parentFolderId,
        parentFolderName,
        existingIndexFileId: directIndex.id,
        unindexedFiles: [],
      };
    }
    const existingSynapseSub = directChildren.find(
      (f) => f.name === 'Synapse-Wiki' && f.mimeType === 'application/vnd.google-apps.folder'
    );
    if (existingSynapseSub) {
      const subChildren = await listChildren(accessToken, existingSynapseSub.id);
      const subIndex = subChildren.find((f) => f.name === 'index.json');
      if (subIndex) {
        return {
          status: 'hydrated_existing_vault',
          targetVaultFolderId: existingSynapseSub.id,
          targetVaultFolderName: existingSynapseSub.name,
          parentFolderId,
          parentFolderName,
          existingIndexFileId: subIndex.id,
          unindexedFiles: [],
        };
      }
      const unindexed = subChildren.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
      if (unindexed.length > 0) {
        return {
          status: 'has_unindexed_files',
          targetVaultFolderId: existingSynapseSub.id,
          targetVaultFolderName: existingSynapseSub.name,
          parentFolderId,
          parentFolderName,
          unindexedFiles: unindexed,
        };
      }
    }

    const nonFolderFiles = directChildren.filter(
      (f) => f.mimeType !== 'application/vnd.google-apps.folder'
    );
    if (nonFolderFiles.length > 0) {
      return {
        status: 'has_unindexed_files',
        targetVaultFolderId: parentFolderId,
        targetVaultFolderName: parentFolderName,
        parentFolderId,
        parentFolderName,
        unindexedFiles: nonFolderFiles,
      };
    }

    return {
      status: 'empty_or_new',
      targetVaultFolderName: 'Synapse-Wiki',
      parentFolderId,
      parentFolderName,
      unindexedFiles: [],
    };
  }

  // Root inspection: check if Synapse-Wiki folder already exists in My Drive root
  const rootSynapse = await findChildByName(
    accessToken,
    'root',
    'Synapse-Wiki',
    'application/vnd.google-apps.folder'
  );
  if (rootSynapse) {
    const children = await listChildren(accessToken, rootSynapse.id);
    const indexFile = children.find((f) => f.name === 'index.json');
    if (indexFile) {
      return {
        status: 'hydrated_existing_vault',
        targetVaultFolderId: rootSynapse.id,
        targetVaultFolderName: rootSynapse.name,
        parentFolderId: 'root',
        parentFolderName: 'Mi unidad',
        existingIndexFileId: indexFile.id,
        unindexedFiles: [],
      };
    }
    const nonFolders = children.filter((f) => f.mimeType !== 'application/vnd.google-apps.folder');
    if (nonFolders.length > 0) {
      return {
        status: 'has_unindexed_files',
        targetVaultFolderId: rootSynapse.id,
        targetVaultFolderName: rootSynapse.name,
        parentFolderId: 'root',
        parentFolderName: 'Mi unidad',
        unindexedFiles: nonFolders,
      };
    }
    return {
      status: 'empty_or_new',
      targetVaultFolderId: rootSynapse.id,
      targetVaultFolderName: rootSynapse.name,
      parentFolderId: 'root',
      parentFolderName: 'Mi unidad',
      unindexedFiles: [],
    };
  }

  return {
    status: 'empty_or_new',
    targetVaultFolderName: 'Synapse-Wiki',
    parentFolderId: 'root',
    parentFolderName: 'Mi unidad',
    unindexedFiles: [],
  };
}

export async function inspectKnownVaultFolder(
  accessToken: string,
  entry: RecentVaultEntry
): Promise<DirectoryInspectionResult> {
  const metaRes = await driveFetch(
    `${DRIVE_API}/files/${entry.rootFolderId}?fields=id,name,trashed`,
    accessToken
  );
  const folderMeta = (await metaRes.json()) as {
    id: string;
    name: string;
    trashed?: boolean;
  };
  if (!folderMeta.id || folderMeta.trashed) {
    throw new Error(
      `La carpeta «${entry.parentFolderName}/${entry.name}» ya no existe o está en la papelera.`
    );
  }

  const children = await listChildren(accessToken, folderMeta.id);
  const indexFile = children.find((f) => f.name === 'index.json');
  if (indexFile) {
    return {
      status: 'hydrated_existing_vault',
      targetVaultFolderId: folderMeta.id,
      targetVaultFolderName: folderMeta.name,
      parentFolderId: entry.parentFolderId,
      parentFolderName: entry.parentFolderName,
      existingIndexFileId: indexFile.id,
      unindexedFiles: [],
    };
  }

  const nonFolders = children.filter(
    (f) => f.mimeType !== 'application/vnd.google-apps.folder'
  );
  if (nonFolders.length > 0) {
    return {
      status: 'has_unindexed_files',
      targetVaultFolderId: folderMeta.id,
      targetVaultFolderName: folderMeta.name,
      parentFolderId: entry.parentFolderId,
      parentFolderName: entry.parentFolderName,
      unindexedFiles: nonFolders,
    };
  }

  return {
    status: 'empty_or_new',
    targetVaultFolderId: folderMeta.id,
    targetVaultFolderName: folderMeta.name,
    parentFolderId: entry.parentFolderId,
    parentFolderName: entry.parentFolderName,
    unindexedFiles: [],
  };
}

export async function discoverExistingVaultsInDrive(
  accessToken: string
): Promise<RecentVaultEntry[]> {
  try {
    const q = `name = 'index.json' and trashed = false`;
    const url = `${DRIVE_API}/files?q=${encodeURIComponent(
      q
    )}&orderBy=modifiedTime desc&fields=files(id,name,parents,modifiedTime)&pageSize=12`;
    const res = await driveFetch(url, accessToken);
    const data = (await res.json()) as {
      files?: Array<{ id: string; parents?: string[]; modifiedTime?: string }>;
    };

    const files = data.files ?? [];
    const seenFolderIds = new Set<string>();
    const discovered: RecentVaultEntry[] = [];

    for (const file of files) {
      const folderId = file.parents?.[0];
      if (!folderId || seenFolderIds.has(folderId)) continue;
      seenFolderIds.add(folderId);

      try {
        const folderRes = await driveFetch(
          `${DRIVE_API}/files/${folderId}?fields=id,name,parents,trashed`,
          accessToken
        );
        const folderMeta = (await folderRes.json()) as {
          id?: string;
          name?: string;
          parents?: string[];
          trashed?: boolean;
        };
        if (!folderMeta.id || !folderMeta.name || folderMeta.trashed) continue;

        let parentFolderId = 'root';
        let parentFolderName = 'Mi unidad';
        const grandParentId = folderMeta.parents?.[0];
        if (grandParentId && grandParentId !== 'root') {
          try {
            const parentRes = await driveFetch(
              `${DRIVE_API}/files/${grandParentId}?fields=id,name,trashed`,
              accessToken
            );
            const parentMeta = (await parentRes.json()) as {
              id?: string;
              name?: string;
              trashed?: boolean;
            };
            if (parentMeta.id && parentMeta.name && !parentMeta.trashed) {
              parentFolderId = parentMeta.id;
              parentFolderName = parentMeta.name;
            }
          } catch {
            // Keep default label if grandparent metadata is unreadable (e.g. My Drive root)
          }
        }

        discovered.push({
          rootFolderId: folderMeta.id,
          name: folderMeta.name,
          parentFolderId,
          parentFolderName,
          lastUsedAt: file.modifiedTime ?? new Date().toISOString(),
        });
      } catch {
        // Skip inaccessible folder
      }

      if (discovered.length >= 6) break;
    }

    return discovered;
  } catch {
    return [];
  }
}

export async function initializeOrHydrateVault(
  accessToken: string,
  inspection: DirectoryInspectionResult,
  userEmail: string,
  indexExistingFilesIfNeeded = false
): Promise<{
  workspace: WorkspaceRef;
  index: WikiIndex;
  indexFileId: string;
  schemaFileId: string;
  indexMdFileId: string;
}> {
  const rootFolder = inspection.targetVaultFolderId
    ? { id: inspection.targetVaultFolderId, name: inspection.targetVaultFolderName }
    : await ensureFolder(accessToken, 'Synapse-Wiki', inspection.parentFolderId);

  const sourcesFolder = await ensureFolder(accessToken, 'sources', rootFolder.id);
  const seedbedFolder = await ensureFolder(accessToken, 'semillero', sourcesFolder.id);
  const wikiFolder = await ensureFolder(accessToken, 'wiki', rootFolder.id);
  const notebooksFolder = await ensureFolder(accessToken, 'notebooks-export', rootFolder.id);

  // If vault already has index.json, hydrate non-destructively!
  if (inspection.status === 'hydrated_existing_vault' && inspection.existingIndexFileId) {
    const { content } = await readDriveTextFile(accessToken, inspection.existingIndexFileId);
    const rawParsed = JSON.parse(content) as WikiIndex;
    const mergedProfileState = getEffectiveLLMProfiles(rawParsed.schemaConfig);
    const parsedIndex: WikiIndex = {
      ...rawParsed,
      schemaConfig: {
        ...createDefaultSchemaConfig(),
        ...rawParsed.schemaConfig,
        activeLlmProfileId: mergedProfileState.activeLlmProfileId,
        llmProfiles: mergedProfileState.llmProfiles,
        llmPreferences: getEffectiveLLMPreferences(rawParsed.schemaConfig),
      },
    };
    const schemaMeta = await findChildByName(accessToken, rootFolder.id, 'SCHEMA.md');
    const indexMdMeta = await findChildByName(accessToken, rootFolder.id, 'INDEX.md');

    const schemaFile =
      schemaMeta ??
      (await upsertDriveTextFile(accessToken, {
        name: 'SCHEMA.md',
        parentId: rootFolder.id,
        content: renderSchemaMarkdown(parsedIndex.schemaConfig),
      }));
    const indexMdFile =
      indexMdMeta ??
      (await upsertDriveTextFile(accessToken, {
        name: 'INDEX.md',
        parentId: rootFolder.id,
        content: renderIndexMarkdown(parsedIndex),
      }));

    return {
      workspace: {
        workspaceId: rootFolder.id,
        name: rootFolder.name,
        rootFolderId: rootFolder.id,
        parentFolderId: inspection.parentFolderId,
        parentFolderName: inspection.parentFolderName,
        type: 'personal',
        hydratedFromExisting: true,
        sourcesFolderId: sourcesFolder.id,
        seedbedFolderId: seedbedFolder.id,
        wikiFolderId: wikiFolder.id,
        notebooksFolderId: notebooksFolder.id,
      },
      index: parsedIndex,
      indexFileId: inspection.existingIndexFileId,
      schemaFileId: schemaFile.id,
      indexMdFileId: indexMdFile.id,
    };
  }

  // Otherwise build new initial WikiIndex (optionally cataloging existing unindexed files non-destructively)
  const defaultSchema: SchemaConfig = createDefaultSchemaConfig();
  const initialIndex: WikiIndex = {
    version: 1,
    updatedAt: new Date().toISOString(),
    workspaceName: rootFolder.name,
    sources: [],
    wikiPages: [],
    schemaConfig: defaultSchema,
  };

  if (indexExistingFilesIfNeeded && inspection.unindexedFiles.length > 0) {
    for (const f of inspection.unindexedFiles) {
      const lower = f.name.toLowerCase();
      if (f.name === 'INDEX.md' || f.name === 'SCHEMA.md' || f.name === 'index.json') continue;
      if (lower.endsWith('.md') || lower.endsWith('.txt')) {
        initialIndex.wikiPages.push({
          id: `wiki_${f.id}`,
          slug: f.name.replace(/\.[^.]+$/, '').toLowerCase(),
          title: f.name.replace(/\.[^.]+$/, ''),
          domainIds: [],
          domainNames: ['Importado'],
          oneLineSummary: `Archivo existente indexado desde ${inspection.parentFolderName}`,
          tags: ['importado'],
          entities: [],
          wikilinks: [],
          sourceIds: [],
          driveFileId: f.id,
          filePath: f.name,
          modifiedTime: f.modifiedTime,
          updatedAt: f.modifiedTime ?? new Date().toISOString(),
        });
      } else {
        initialIndex.sources.push({
          id: `src_${f.id}`,
          kind: lower.endsWith('.pdf') ? 'pdf' : 'text',
          origin: f.name,
          mimeType: f.mimeType,
          dedupeKey: `drive:${f.id}`,
          title: f.name,
          author: userEmail,
          capturedAt: f.modifiedTime ?? new Date().toISOString(),
          addedBy: userEmail,
          triageStatus: 'seedbed',
          domainId: null,
          domainName: null,
          affinityScore: 0,
          decisionReason: 'Archivo preexistente indexado en Semillero para tu clasificación.',
          suggestedCandidates: [],
          tags: ['preexistente'],
          entities: [],
          oneLineSummary: `Documento existente en Drive (${f.name})`,
          fullSummary: `Documento detectado automáticamente al conectar la carpeta "${inspection.parentFolderName}".`,
          keyTakeaways: [],
          wikilinks: [],
          sourceMarkdownFileId: f.id,
          sourceMarkdownPath: f.name,
          sourceMarkdownModifiedTime: f.modifiedTime,
          attachmentFileId: f.id,
          attachmentFileName: f.name,
        });
      }
    }
  }

  const schemaFile = await upsertDriveTextFile(accessToken, {
    name: 'SCHEMA.md',
    parentId: rootFolder.id,
    content: renderSchemaMarkdown(defaultSchema),
  });
  const indexMdFile = await upsertDriveTextFile(accessToken, {
    name: 'INDEX.md',
    parentId: rootFolder.id,
    content: renderIndexMarkdown(initialIndex),
  });
  const indexJsonFile = await upsertDriveTextFile(accessToken, {
    name: 'index.json',
    parentId: rootFolder.id,
    content: JSON.stringify(initialIndex, null, 2),
    mimeType: 'application/json',
  });

  return {
    workspace: {
      workspaceId: rootFolder.id,
      name: rootFolder.name,
      rootFolderId: rootFolder.id,
      parentFolderId: inspection.parentFolderId,
      parentFolderName: inspection.parentFolderName,
      type: 'personal',
      hydratedFromExisting: indexExistingFilesIfNeeded && inspection.unindexedFiles.length > 0,
      sourcesFolderId: sourcesFolder.id,
      seedbedFolderId: seedbedFolder.id,
      wikiFolderId: wikiFolder.id,
      notebooksFolderId: notebooksFolder.id,
    },
    index: initialIndex,
    indexFileId: indexJsonFile.id,
    schemaFileId: schemaFile.id,
    indexMdFileId: indexMdFile.id,
  };
}

declare global {
  interface Window {
    gapi?: {
      load: (api: string, cb: () => void) => void;
    };
    google?: {
      picker?: {
        PickerBuilder: new () => {
          addView: (view: unknown) => unknown;
          setOAuthToken: (token: string) => unknown;
          setCallback: (cb: (data: { action: string; docs?: Array<{ id: string; name: string }> }) => void) => unknown;
          setOrigin: (origin: string) => unknown;
          setTitle: (title: string) => unknown;
          build: () => { setVisible: (visible: boolean) => void };
        };
        DocsView: new (viewId: unknown) => {
          setIncludeFolders: (v: boolean) => unknown;
          setSelectFolderEnabled: (v: boolean) => unknown;
          setMimeTypes: (m: string) => unknown;
        };
        ViewId: { FOLDERS: unknown; DOCS: unknown };
        Action: { PICKED: string; CANCEL: string };
      };
    };
  }
}

export async function openDriveFolderPicker(
  accessToken: string
): Promise<{ id: string; name: string } | null> {
  if (!window.gapi) {
    throw new Error(
      'El selector Google Picker aún está cargando. Espera un segundo e inténtalo de nuevo.'
    );
  }

  return new Promise((resolve, reject) => {
    window.gapi!.load('picker', () => {
      try {
        const pickerLib = window.google?.picker;
        if (!pickerLib) {
          reject(new Error('No se pudo inicializar Google Picker en el navegador.'));
          return;
        }

        const pickerOrigin =
          window.location.ancestorOrigins && window.location.ancestorOrigins.length > 0
            ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
            : window.location.origin;

        const folderView = new pickerLib.DocsView(pickerLib.ViewId.FOLDERS);
        folderView.setIncludeFolders(true);
        folderView.setSelectFolderEnabled(true);
        folderView.setMimeTypes('application/vnd.google-apps.folder');

        const builder = new pickerLib.PickerBuilder();
        builder.addView(folderView);
        builder.setOAuthToken(accessToken);
        builder.setOrigin(pickerOrigin);
        builder.setTitle('Elige la carpeta de Google Drive para Synapse Wiki');
        builder.setCallback((data) => {
          if (data.action === pickerLib.Action.PICKED && data.docs?.[0]) {
            resolve({ id: data.docs[0].id, name: data.docs[0].name });
          } else if (data.action === pickerLib.Action.CANCEL) {
            resolve(null);
          }
        });

        const picker = builder.build();
        picker.setVisible(true);
      } catch (err) {
        reject(err);
      }
    });
  });
}
