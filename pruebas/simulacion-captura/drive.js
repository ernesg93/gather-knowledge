import { createDefaultSchemaConfig } from '../../src/services/markdownUtils.ts';

export const state = { writes: [], trackingWrites: 0, analysisRequests: [], status: 'pending', original: '# Ficha de prueba\n\nCaptura: ficticia\n\nContenido:\nhttps://example.invalid/articulo\n\nNota:\nNota ficticia\n', failure: new URLSearchParams(location.search).get('fail') };
export const clearDriveContentCache = () => {};
export const discoverExistingVaultsInDrive = async () => [];
export const inspectKnownVaultFolder = async () => ({ status: 'existing' });
export const inspectDirectoryForVault = inspectKnownVaultFolder;
export const openDriveFolderPicker = async () => ({ id: 'inbox', name: 'Capturas ficticias' });
export async function initializeOrHydrateVault() {
  return { workspace: { workspaceId: 'workspace', name: 'Bóveda ficticia', rootFolderId: 'root', parentFolderId: 'parent', parentFolderName: 'Simulación', type: 'personal', hydratedFromExisting: true, sourcesFolderId: 'sources', wikiFolderId: 'wiki', notebooksFolderId: 'notebooks', seedbedFolderId: 'seed' }, index: { version: 1, updatedAt: '2024-01-01T00:00:00.000Z', workspaceName: 'Bóveda ficticia', sources: [], wikiPages: [], schemaConfig: createDefaultSchemaConfig() }, indexFileId: 'index', indexMdFileId: 'index-md', schemaFileId: 'schema' };
}
export async function upsertDriveTextFile(_token, file) {
  state.writes.push({ ...file });
  if (state.failure === 'save' || (state.failure === 'metadata' && file.name === 'index.json')) throw new Error('Fallo ficticio de guardado');
  return { id: file.fileId || `file-${state.writes.length}`, name: file.name, modifiedTime: '2024-01-01T00:00:00.000Z' };
}
export async function readDriveTextFile() { throw new Error('Lectura no implementada en simulación'); }
export async function appendVaultLogToDrive() {}
export async function readVaultLogFromDrive() { return { content: '' }; }
export async function restoreDriveFile() { throw new Error('Operación no implementada en simulación'); }
export async function trashDriveFile() { throw new Error('Operación no implementada en simulación'); }
export async function uploadDriveBinaryFile() { throw new Error('Operación no implementada en simulación'); }
export async function upsertCategoryGoogleDoc() { throw new Error('Operación no implementada en simulación'); }
