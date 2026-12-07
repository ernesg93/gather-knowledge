import type { User } from 'firebase/auth';
import { ExampleInboxPreview } from './ExampleInboxView';
import {
  BookOpen,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DirectoryInspectionResult } from '../services/googleDrive.ts';
import type { RecentVaultEntry } from '../types.ts';

interface DriveSetupViewProps {
  user: User | null;
  hasToken: boolean;
  isLoggingIn: boolean;
  isAutoReconnecting: boolean;
  autoReconnectTargetLabel: string | null;
  isInspecting: boolean;
  isInitializing: boolean;
  isDiscoveringVaults: boolean;
  recentVaults: RecentVaultEntry[];
  autoReconnectEnabled: boolean;
  pendingInspection: DirectoryInspectionResult | null;
  errorMessage: string | null;
  onGoogleLogin: () => void;
  onLogout: () => void;
  onCancelAutoReconnect: () => void;
  onSelectRecentVault: (entry: RecentVaultEntry) => void;
  onRemoveRecentVault: (rootFolderId: string) => void;
  onRefreshDiscovery: () => void;
  onToggleAutoReconnect: (enabled: boolean) => void;
  onSelectRootFolder: () => void;
  onOpenFolderPicker: () => void;
  onConfirmInitialize: (indexExisting: boolean) => void;
  onCancelInspection: () => void;
  onOpenDoc?: () => void;
  onBackToLanding?: () => void;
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

export function DriveSetupView({
  user,
  hasToken,
  isLoggingIn,
  isAutoReconnecting,
  autoReconnectTargetLabel,
  isInspecting,
  isInitializing,
  isDiscoveringVaults,
  recentVaults,
  autoReconnectEnabled,
  pendingInspection,
  errorMessage,
  onGoogleLogin,
  onLogout,
  onCancelAutoReconnect,
  onSelectRecentVault,
  onRemoveRecentVault,
  onRefreshDiscovery,
  onToggleAutoReconnect,
  onSelectRootFolder,
  onOpenFolderPicker,
  onConfirmInitialize,
  onCancelInspection,
  onOpenDoc,
  onBackToLanding,
}: DriveSetupViewProps) {
  const rememberedTopVault = recentVaults[0] ?? null;

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 px-4 py-6 text-slate-900 sm:px-6 sm:py-12 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-4xl">
        <div className="border border-slate-200 bg-white p-5 sm:p-8 md:p-10 dark:border-slate-800 dark:bg-slate-900">
          {!user && <ExampleInboxPreview />}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6 dark:border-slate-800">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Espacio personal en Google Drive · Wiki estilo Karpathy · Puente NotebookLM
              </p>
              <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                Synapse Wiki
              </h1>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              {!user && onBackToLanding && (
                <button
                  type="button"
                  onClick={onBackToLanding}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 border border-slate-200 bg-white px-3 font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  ← Ver portada
                </button>
              )}
              {onOpenDoc && (
                <button
                  type="button"
                  onClick={onOpenDoc}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 border border-slate-200 bg-slate-50 px-3 font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Guía de uso (/doc)
                </button>
              )}
              {user && (
                <>
                  <span className="max-w-full truncate">{user.email}</span>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={onLogout}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 font-medium text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Cerrar sesión
                  </button>
                </>
              )}
            </div>
          </div>

          {errorMessage && (
            <div className="mt-6 break-words border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMessage}
            </div>
          )}

          {!user || !hasToken ? (
            <div className="mt-8 grid gap-8 md:grid-cols-12 md:items-center">
              <div className="min-w-0 md:col-span-7">
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {user
                    ? 'Renueva la conexión con tu Google Drive'
                    : 'Conecta tu Google Drive para empezar'}
                </h2>
                <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-400">
                  {user
                    ? 'Tu sesión sigue iniciada, solo hace falta renovar el permiso temporal de lectura y escritura para sincronizar con Drive.'
                    : 'Cada cuenta mantiene su propia carpeta privada en Google Drive con separación total de datos. Al conectar, recordaremos tu última carpeta para entrar directo la próxima vez.'}
                </p>

                {user && rememberedTopVault && (
                  <div className="mt-4 break-all border border-blue-200 bg-blue-50/60 px-3.5 py-2.5 text-xs text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-slate-200">
                    {autoReconnectEnabled ? 'Se abrirá automáticamente: ' : 'Última carpeta usada: '}
                    <span className="font-mono-tabular font-semibold">
                      {rememberedTopVault.parentFolderName}/{rememberedTopVault.name}
                    </span>
                  </div>
                )}

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  {user ? (
                    <button
                      type="button"
                      onClick={onGoogleLogin}
                      disabled={isLoggingIn}
                      className="inline-flex h-11 items-center gap-2 bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                    >
                      <HardDrive className="h-4 w-4" />
                      {isLoggingIn
                        ? 'Reconectando...'
                        : rememberedTopVault && autoReconnectEnabled
                          ? `Reconectar y abrir ${rememberedTopVault.name}`
                          : 'Reconectar Google Drive'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onGoogleLogin}
                      disabled={isLoggingIn}
                      className="gsi-material-button"
                    >
                      <div className="gsi-material-button-state" />
                      <div className="gsi-material-button-content-wrapper">
                        <div className="gsi-material-button-icon">
                          <svg
                            version="1.1"
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 48 48"
                            style={{ display: 'block' }}
                          >
                            <path
                              fill="#EA4335"
                              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                            />
                            <path
                              fill="#4285F4"
                              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                            />
                            <path
                              fill="#34A853"
                              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                            />
                            <path fill="none" d="M0 0h48v48H0z" />
                          </svg>
                        </div>
                        <span className="gsi-material-button-contents">
                          {isLoggingIn ? 'Conectando...' : 'Sign in with Google'}
                        </span>
                      </div>
                    </button>
                  )}
                </div>
              </div>

              <div className="min-w-0 border border-slate-200 bg-slate-50 p-5 md:col-span-5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Qué crea la aplicación en tu Drive
                </p>
                <ul className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  <li>
                    <span className="font-mono-tabular font-medium text-slate-800 dark:text-slate-200">
                      SCHEMA.md / INDEX.md
                    </span>{' '}
                    · Reglas de compilación y catálogo compacto.
                  </li>
                  <li>
                    <span className="font-mono-tabular font-medium text-slate-800 dark:text-slate-200">
                      sources/ + semillero/
                    </span>{' '}
                    · Fichas inmutables y PDFs o documentos subidos.
                  </li>
                  <li>
                    <span className="font-mono-tabular font-medium text-slate-800 dark:text-slate-200">
                      wiki/
                    </span>{' '}
                    · Páginas Markdown con enlaces transversales compatibles con Obsidian.
                  </li>
                  <li>
                    <span className="font-mono-tabular font-medium text-slate-800 dark:text-slate-200">
                      notebooks-export/
                    </span>{' '}
                    · Google Docs consolidados por ámbito para NotebookLM.
                  </li>
                </ul>
              </div>
            </div>
          ) : isAutoReconnecting ? (
            <div className="mt-8 border border-slate-200 bg-slate-50 p-6 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3">
                  <RefreshCw className="h-5 w-5 shrink-0 animate-spin text-blue-700 dark:text-blue-400" />
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                      Reconectando automáticamente con tu bóveda...
                    </h2>
                    {autoReconnectTargetLabel && (
                      <p className="mt-0.5 break-all font-mono-tabular text-xs text-slate-600 dark:text-slate-400">
                        {autoReconnectTargetLabel}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onCancelAutoReconnect}
                  className="h-9 border border-slate-300 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Elegir otra carpeta
                </button>
              </div>
            </div>
          ) : pendingInspection && pendingInspection.status === 'has_unindexed_files' ? (
            <div className="mt-8 border border-amber-200 bg-amber-50/70 p-6 dark:border-amber-900/60 dark:bg-amber-950/20">
              <h2 className="break-words text-lg font-semibold text-slate-900 dark:text-slate-100">
                Se detectaron {pendingInspection.unindexedFiles.length} archivo(s) existentes en «{pendingInspection.targetVaultFolderName}»
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                Esta carpeta ya contiene documentos previos sin un índice de Synapse Wiki. Ningún archivo existente será modificado ni eliminado. Elige cómo proceder:
              </p>
              <div className="mt-3 max-h-36 overflow-y-auto border border-amber-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
                <ul className="space-y-1 text-xs font-mono-tabular text-slate-700 dark:text-slate-300">
                  {pendingInspection.unindexedFiles.slice(0, 15).map((f) => (
                    <li key={f.id} className="truncate">{f.name}</li>
                  ))}
                  {pendingInspection.unindexedFiles.length > 15 && (
                    <li className="text-slate-500">
                      ...y {pendingInspection.unindexedFiles.length - 15} archivo(s) más
                    </li>
                  )}
                </ul>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onConfirmInitialize(true)}
                  disabled={isInitializing}
                  className="h-10 bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60"
                >
                  {isInitializing ? 'Indexando...' : 'Indexar archivos existentes sin modificarlos'}
                </button>
                <button
                  type="button"
                  onClick={() => onConfirmInitialize(false)}
                  disabled={isInitializing}
                  className="h-10 border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Crear estructura vacía junto a ellos
                </button>
                <button
                  type="button"
                  onClick={onCancelInspection}
                  disabled={isInitializing}
                  className="h-10 px-3 text-sm text-slate-600 hover:text-slate-900 dark:text-slate-400"
                >
                  Elegir otra carpeta
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-8 space-y-6">
              {(recentVaults.length > 0 || isDiscoveringVaults) && (
                <div className="border border-slate-200 bg-slate-50 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                        Bóvedas recientes y detectadas en tu Drive
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        Abre cualquiera en un clic sin repetir la configuración.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isDiscoveringVaults || isInspecting || isInitializing}
                      onClick={onRefreshDiscovery}
                      className="inline-flex h-8 items-center gap-1.5 border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isDiscoveringVaults ? 'animate-spin' : ''}`} />
                      {isDiscoveringVaults ? 'Buscando...' : 'Actualizar lista'}
                    </button>
                  </div>

                  {recentVaults.length > 0 && (
                    <ul className="mt-3 divide-y divide-slate-200 border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                      {recentVaults.map((entry) => (
                        <li
                          key={entry.rootFolderId}
                          className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                        >
                          <button
                            type="button"
                            disabled={isInspecting || isInitializing}
                            onClick={() => onSelectRecentVault(entry)}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-50"
                          >
                            <HardDrive className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                                {entry.parentFolderName}/{entry.name}
                              </span>
                              <span className="block font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                                Último uso: {formatLastUsed(entry.lastUsedAt)}
                              </span>
                            </span>
                            <span className="shrink-0 text-xs font-semibold text-blue-700 dark:text-blue-400">
                              Abrir →
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isInspecting || isInitializing}
                            onClick={() => onRemoveRecentVault(entry.rootFolderId)}
                            aria-label={`Quitar ${entry.name} del historial`}
                            title="Quitar del historial"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center text-slate-400 hover:text-red-700 disabled:opacity-50 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                  Elige dónde ubicar o hidratar tu carpeta en Google Drive
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Si la ubicación elegida ya contiene una estructura de Synapse Wiki, la aplicación cargará tus datos existentes sin sobrescribir nada.
                </p>

                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <button
                    type="button"
                    onClick={onSelectRootFolder}
                    disabled={isInspecting || isInitializing}
                    className="flex min-w-0 flex-col items-start border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-700 hover:bg-slate-50/70 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-500"
                  >
                    <div className="flex h-10 w-10 items-center justify-center border border-slate-200 bg-slate-50 text-blue-700 dark:border-slate-800 dark:bg-slate-900 dark:text-blue-400">
                      <FolderPlus className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                      Usar raíz de Mi unidad
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      Crea o reconecta automáticamente la carpeta <span className="font-mono-tabular">Synapse-Wiki/</span> en la raíz de tu Google Drive.
                    </p>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400">
                      <HardDrive className="h-3.5 w-3.5" />
                      {isInspecting || isInitializing ? 'Verificando Drive...' : 'Conectar en raíz'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenFolderPicker}
                    disabled={isInspecting || isInitializing}
                    className="flex min-w-0 flex-col items-start border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-700 hover:bg-slate-50/70 disabled:opacity-60 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-blue-500"
                  >
                    <div className="flex h-10 w-10 items-center justify-center border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                      <FolderOpen className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-slate-100">
                      Elegir carpeta existente (Google Picker)
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                      Selecciona cualquier directorio personal o carpeta compartida donde quieras ubicar o recuperar tu Wiki.
                    </p>
                    <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      Abrir selector de carpetas →
                    </span>
                  </button>
                </div>

                <label className="mt-5 flex cursor-pointer items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={autoReconnectEnabled}
                    onChange={(e) => onToggleAutoReconnect(e.target.checked)}
                    className="h-4 w-4 accent-blue-700"
                  />
                  <span>
                    Recordar mi última carpeta y abrirla automáticamente al iniciar sesión
                  </span>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
