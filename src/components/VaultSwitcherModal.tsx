import { useEffect } from 'react';
import {
  Check,
  FolderOpen,
  FolderPlus,
  HardDrive,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { DirectoryInspectionResult } from '../services/googleDrive.ts';
import type { RecentVaultEntry, WorkspaceRef } from '../types.ts';

interface VaultSwitcherModalProps {
  isOpen: boolean;
  currentWorkspace: WorkspaceRef;
  recentVaults: RecentVaultEntry[];
  autoReconnectEnabled: boolean;
  pendingQueueCount: number;
  isDiscovering: boolean;
  isSwitching: boolean;
  pendingInspection: DirectoryInspectionResult | null;
  errorMessage: string | null;
  onClose: () => void;
  onSelectVault: (entry: RecentVaultEntry) => void;
  onRemoveRecentVault: (rootFolderId: string) => void;
  onRefreshDiscovery: () => void;
  onOpenFolderPicker: () => void;
  onSelectRootFolder: () => void;
  onConfirmInitialize: (indexExisting: boolean) => void;
  onCancelInspection: () => void;
  onToggleAutoReconnect: (enabled: boolean) => void;
}

function formatLastUsed(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(isoDate));
  } catch {
    return isoDate.slice(0, 10);
  }
}

export function VaultSwitcherModal({
  isOpen,
  currentWorkspace,
  recentVaults,
  autoReconnectEnabled,
  pendingQueueCount,
  isDiscovering,
  isSwitching,
  pendingInspection,
  errorMessage,
  onClose,
  onSelectVault,
  onRemoveRecentVault,
  onRefreshDiscovery,
  onOpenFolderPicker,
  onSelectRootFolder,
  onConfirmInitialize,
  onCancelInspection,
  onToggleAutoReconnect,
}: VaultSwitcherModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSwitching) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSwitching, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vault-switcher-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSwitching) onClose();
      }}
    >
      <div className="w-full max-w-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="vault-switcher-title"
              className="text-base font-semibold text-slate-950 dark:text-white"
            >
              Cambiar carpeta o bóveda de Drive
            </h2>
            <p className="mt-0.5 truncate font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              Activa: {currentWorkspace.parentFolderName}/{currentWorkspace.name}
            </p>
          </div>
          <button
            type="button"
            disabled={isSwitching}
            onClick={onClose}
            aria-label="Cerrar selector de carpetas"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-950 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[75vh] space-y-4 overflow-y-auto p-5">
          {errorMessage && (
            <div className="border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          {pendingQueueCount > 0 && (
            <div className="border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
              Tienes {pendingQueueCount} elemento(s) pendiente(s) en la cola de captura. Al cambiar a otra bóveda, esa cola temporal se vaciará.
            </div>
          )}

          {pendingInspection && pendingInspection.status === 'has_unindexed_files' ? (
            <div className="border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/20">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Se detectaron {pendingInspection.unindexedFiles.length} archivo(s) en «
                {pendingInspection.targetVaultFolderName}»
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                Esta carpeta aún no tiene un índice de Synapse Wiki. Ningún documento existente será eliminado ni sobrescrito.
              </p>
              <div className="mt-3 max-h-28 overflow-y-auto border border-amber-200/80 bg-white p-2.5 dark:border-slate-800 dark:bg-slate-950">
                <ul className="space-y-1 font-mono-tabular text-[11px] text-slate-700 dark:text-slate-300">
                  {pendingInspection.unindexedFiles.slice(0, 10).map((f) => (
                    <li key={f.id}>{f.name}</li>
                  ))}
                  {pendingInspection.unindexedFiles.length > 10 && (
                    <li className="text-slate-500">
                      ...y {pendingInspection.unindexedFiles.length - 10} archivo(s) más
                    </li>
                  )}
                </ul>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={() => onConfirmInitialize(true)}
                  className="h-9 bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {isSwitching ? 'Conectando...' : 'Indexar existentes'}
                </button>
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={() => onConfirmInitialize(false)}
                  className="h-9 border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Crear estructura vacía
                </button>
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={onCancelInspection}
                  className="h-9 px-2.5 text-xs text-slate-600 hover:text-slate-950 dark:text-slate-400"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Recent & Discovered Vaults */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Bóvedas recientes y detectadas en Drive ({recentVaults.length})
                  </p>
                  <button
                    type="button"
                    disabled={isDiscovering || isSwitching}
                    onClick={onRefreshDiscovery}
                    className="inline-flex h-8 items-center gap-1.5 px-2 text-[11px] font-medium text-slate-600 hover:text-slate-950 disabled:opacity-50 dark:text-slate-400 dark:hover:text-white"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
                    {isDiscovering ? 'Buscando...' : 'Buscar en Drive'}
                  </button>
                </div>

                {recentVaults.length === 0 ? (
                  <p className="mt-2 border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    Aún no hay otras carpetas en el historial.
                  </p>
                ) : (
                  <ul className="mt-2 divide-y divide-slate-200 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {recentVaults.map((entry) => {
                      const isActive = entry.rootFolderId === currentWorkspace.rootFolderId;
                      return (
                        <li
                          key={entry.rootFolderId}
                          className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                            isActive
                              ? 'bg-blue-50/50 dark:bg-blue-950/20'
                              : 'bg-white hover:bg-slate-50 dark:bg-slate-950 dark:hover:bg-slate-900'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={isActive || isSwitching}
                            onClick={() => onSelectVault(entry)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
                          >
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center border ${
                                isActive
                                  ? 'border-blue-600/40 bg-blue-100/70 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950 dark:text-blue-300'
                                  : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                              }`}
                            >
                              {isActive ? (
                                <Check className="h-4 w-4" />
                              ) : (
                                <HardDrive className="h-4 w-4" />
                              )}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                {entry.parentFolderName}/{entry.name}
                              </span>
                              <span className="mt-0.5 block font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                                {isActive ? 'Bóveda activa ahora' : `Último acceso: ${formatLastUsed(entry.lastUsedAt)}`}
                              </span>
                            </span>
                          </button>

                          {!isActive && (
                            <button
                              type="button"
                              disabled={isSwitching}
                              onClick={() => onRemoveRecentVault(entry.rootFolderId)}
                              aria-label={`Quitar ${entry.name} del historial`}
                              title="Quitar del historial (no borra archivos en Drive)"
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-slate-400 hover:text-red-700 disabled:opacity-50 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Actions to open/create another folder directly */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={onOpenFolderPicker}
                  className="flex min-h-[44px] items-center justify-center gap-2 border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
                >
                  <FolderOpen className="h-4 w-4 shrink-0" />
                  <span>Elegir otra carpeta (Google Picker)</span>
                </button>

                <button
                  type="button"
                  disabled={isSwitching}
                  onClick={onSelectRootFolder}
                  className="flex min-h-[44px] items-center justify-center gap-2 border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:bg-white disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
                >
                  <FolderPlus className="h-4 w-4 shrink-0" />
                  <span>Usar raíz de Mi unidad</span>
                </button>
              </div>
            </>
          )}

          {/* Auto-reconnect preference */}
          <label className="flex cursor-pointer items-center gap-2.5 border-t border-slate-200 pt-3.5 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
            <input
              type="checkbox"
              checked={autoReconnectEnabled}
              onChange={(e) => onToggleAutoReconnect(e.target.checked)}
              className="h-4 w-4 accent-blue-700"
            />
            <span>Recordar y abrir automáticamente mi última carpeta al volver a iniciar sesión</span>
          </label>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs dark:border-slate-800 dark:bg-slate-950">
          <span className="text-slate-500 dark:text-slate-400">
            {isSwitching ? 'Conectando y cargando bóveda...' : 'Cambio directo sin cerrar tu espacio de trabajo.'}
          </span>
          <button
            type="button"
            disabled={isSwitching}
            onClick={onClose}
            className="h-8 border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
}
