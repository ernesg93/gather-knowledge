const entry = { rootFolderId: 'root', name: 'Bóveda ficticia', parentFolderId: 'parent', parentFolderName: 'Simulación', lastUsedAt: '2024-01-01T00:00:00.000Z' };
export const getHasConnectedBefore = () => true;
export const getAutoReconnectEnabled = () => true;
export const getRecentVaults = () => [entry];
export const mergeDiscoveredVaults = (local) => local;
export const recordRecentVault = () => [entry];
export const removeRecentVault = () => [];
export const setAutoReconnectEnabled = () => {};
export const setHasConnectedBefore = () => {};
