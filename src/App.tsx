import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  FileSpreadsheet,
  FolderSync,
  HelpCircle,
  Inbox,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Network,
  Plus,
  Search,
  Settings,
  Sun,
  Undo2,
  X,
} from 'lucide-react';
import {
  type BatchQueueItem,
  buildPendingReviewFromResult,
  CaptureWorkspace,
  type PendingReviewItem,
} from './components/CaptureWorkspace.tsx';
import { CommandPalette } from './components/CommandPalette.tsx';
import {
  type ConfirmActionItem,
  ConfirmDriveActionModal,
} from './components/ConfirmDriveActionModal.tsx';
import { DocumentationView } from './components/DocumentationView.tsx';
import { DriveSetupView } from './components/DriveSetupView.tsx';
import { ExampleInboxView } from './components/ExampleInboxView.tsx';
import { CaptureInboxView } from './components/CaptureInboxView.tsx';
import { buildCaptureAnalyzeRequest, markCaptureProcessed, trackConfirmedCaptures, validateCaptureSaveSelection } from './services/captureInbox.ts';
import { KnowledgeGraphView } from './components/KnowledgeGraphView.tsx';
import { LandingPageView } from './components/LandingPageView.tsx';
import { NotebookBridgeView } from './components/NotebookBridgeView.tsx';
import { type ArchiveQAToWikiPayload, QAConsultantView } from './components/QAConsultantView.tsx';
import { SeedbedView } from './components/SeedbedView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { VaultSwitcherModal } from './components/VaultSwitcherModal.tsx';
import {
  type SelectedWikiItem,
  type WikiConsolidationExecutePayload,
  type WikiConsolidationPreview,
  WikiExplorerView,
  type WikiRefactorExecutePayload,
} from './components/WikiExplorerView.tsx';
import { getAccessToken, googleSignIn, initAuth, logout } from './services/firebaseAuth.ts';
import {
  appendVaultLogToDrive,
  clearDriveContentCache,
  discoverExistingVaultsInDrive,
  type DirectoryInspectionResult,
  initializeOrHydrateVault,
  inspectDirectoryForVault,
  inspectKnownVaultFolder,
  openDriveFolderPicker,
  readDriveTextFile,
  readVaultLogFromDrive,
  restoreDriveFile,
  trashDriveFile,
  upsertCategoryGoogleDoc,
  upsertDriveTextFile,
  uploadDriveBinaryFile,
} from './services/googleDrive.ts';
import {
  getAutoReconnectEnabled,
  getHasConnectedBefore,
  getRecentVaults,
  mergeDiscoveredVaults,
  recordRecentVault,
  removeRecentVault,
  setAutoReconnectEnabled,
  setHasConnectedBefore,
} from './services/vaultPreferences.ts';
import {
  buildMergedWikiPageMarkdown,
  buildSourceFromAnalyzeResult,
  fetchApiJsonWithRetry,
  inferVaultLogEntryFromDiff,
  renderConsciousMergedWikiPageMarkdown,
  renderIndexMarkdown,
  renderNewWikiStubMarkdown,
  renderNotebookCategoryHtml,
  renderSchemaMarkdown,
  renderSourceMarkdown,
  rewriteWikilinksInMarkdown,
  slugifyText,
  stripYamlFrontmatter,
} from './services/markdownUtils.ts';
import { applySimpleWikiAuditFlags, type WikiAuditResult } from './services/wikiLint.ts';
import type {
  AnalysisProfile,
  AnalyzeResult,
  AnalyzeUploadPayload,
  ClusterProposal,
  DomainCategory,
  ProviderStatusInfo,
  RawSource,
  RecentVaultEntry,
  SchemaConfig,
  VaultPersistLogContext,
  VaultUndoFileBackup,
  VaultUndoSnapshot,
  WikiIndex,
  WikiMergeRequest,
  WikiMergeResult,
  WikiPage,
  WikiUpdateDraft,
  WorkspaceRef,
} from './types.ts';

type ActiveTab =
  | 'capture'
  | 'exampleInbox'
  | 'wiki'
  | 'graph'
  | 'seedbed'
  | 'qa'
  | 'notebooklm'
  | 'settings'
  | 'doc';

function isDocPathname(pathname: string): boolean {
  return /^\/docs?\/?$/i.test(pathname);
}

interface ConfirmModalState {
  title: string;
  description: string;
  affectedItems: ConfirmActionItem[];
  confirmLabel: string;
  isDestructive?: boolean;
  onConfirm: () => Promise<void>;
}

const TAB_LABELS: Record<ActiveTab, string> = {
  capture: 'Captura Multimodal',
  exampleInbox: 'Capturas y ejemplos',
  wiki: 'Explorador Wiki',
  graph: 'Mapa de Conocimiento',
  seedbed: 'Semillero',
  qa: 'Consultor Q&A',
  notebooklm: 'Puente NotebookLM (Exportación manual)',
  settings: 'Esquema y Taxonomía',
  doc: 'Guía de uso (/doc)',
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [isInspectingDrive, setIsInspectingDrive] = useState(false);
  const [isInitializingVault, setIsInitializingVault] = useState(false);
  const [pendingInspection, setPendingInspection] = useState<DirectoryInspectionResult | null>(null);

  const [recentVaults, setRecentVaults] = useState<RecentVaultEntry[]>([]);
  const [autoReconnectEnabled, setAutoReconnectEnabledState] = useState(true);
  const [isAutoReconnecting, setIsAutoReconnecting] = useState(false);
  const [autoReconnectTargetLabel, setAutoReconnectTargetLabel] = useState<string | null>(null);
  const [isDiscoveringVaults, setIsDiscoveringVaults] = useState(false);

  const [isVaultSwitcherOpen, setIsVaultSwitcherOpen] = useState(false);
  const [isSwitchingVaultInPlace, setIsSwitchingVaultInPlace] = useState(false);
  const [switcherPendingInspection, setSwitcherPendingInspection] =
    useState<DirectoryInspectionResult | null>(null);
  const [switcherError, setSwitcherError] = useState<string | null>(null);

  const autoReconnectAttemptedUidRef = useRef<string | null>(null);
  const autoReconnectCancelledRef = useRef(false);

  const [workspace, setWorkspace] = useState<WorkspaceRef | null>(null);
  const [wikiIndex, setWikiIndex] = useState<WikiIndex | null>(null);
  const [indexFileId, setIndexFileId] = useState<string | null>(null);
  const [schemaFileId, setSchemaFileId] = useState<string | null>(null);
  const [indexMdFileId, setIndexMdFileId] = useState<string | null>(null);

  const [providerStatus, setProviderStatus] = useState<ProviderStatusInfo | null>(null);
  const [isDocRoute, setIsDocRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isDocPathname(window.location.pathname) : false
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    typeof window !== 'undefined' && isDocPathname(window.location.pathname) ? 'doc' : 'capture'
  );
  const [selectedWikiItem, setSelectedWikiItem] = useState<SelectedWikiItem>(null);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(false);
  const [hasConnectedBefore, setHasConnectedBeforeState] = useState<boolean>(() =>
    getHasConnectedBefore()
  );
  const [showDriveSetupFromLanding, setShowDriveSetupFromLanding] = useState(false);

  const navigateTab = useCallback((nextTab: ActiveTab) => {
    setActiveTab(nextTab);
    if (typeof window === 'undefined') return;
    if (nextTab === 'doc') {
      setIsDocRoute(true);
      if (!isDocPathname(window.location.pathname)) {
        window.history.pushState({ tab: 'doc' }, '', '/doc');
      }
    } else {
      setIsDocRoute(false);
      if (isDocPathname(window.location.pathname)) {
        window.history.pushState({ tab: nextTab }, '', '/');
      }
    }
  }, []);

  const openStandaloneDoc = useCallback(() => {
    setIsDocRoute(true);
    setActiveTab('doc');
    if (typeof window !== 'undefined' && !isDocPathname(window.location.pathname)) {
      window.history.pushState({ tab: 'doc' }, '', '/doc');
    }
  }, []);

  const exitStandaloneDoc = useCallback(() => {
    setIsDocRoute(false);
    setActiveTab('capture');
    if (typeof window !== 'undefined' && isDocPathname(window.location.pathname)) {
      window.history.pushState({ tab: 'capture' }, '', '/');
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const onDoc = isDocPathname(window.location.pathname);
      setIsDocRoute(onDoc);
      setActiveTab((prev) => (onDoc ? 'doc' : prev === 'doc' ? 'capture' : prev));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const [queueItems, setQueueItems] = useState<BatchQueueItem[]>([]);
  const [isRunningBatch, setIsRunningBatch] = useState(false);
  const [isSavingCapture, setIsSavingCapture] = useState(false);
  const captureSaveInProgressRef = useRef(false);
  const captureSaveAttemptedRef = useRef(new Set<string>());

  const wikiIndexRef = useRef<WikiIndex | null>(null);
  wikiIndexRef.current = wikiIndex;
  const queueItemsRef = useRef<BatchQueueItem[]>([]);
  queueItemsRef.current = queueItems;

  const [isDetectingClusters, setIsDetectingClusters] = useState(false);
  const [clusterProposals, setClusterProposals] = useState<ClusterProposal[]>([]);
  const [isSyncingDomainId, setIsSyncingDomainId] = useState<string | null>(null);
  const [isSavingSchema, setIsSavingSchema] = useState(false);

  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [isConfirmSubmitting, setIsConfirmSubmitting] = useState(false);
  const [undoHistory, setUndoHistory] = useState<VaultUndoSnapshot[]>([]);
  const [isUndoing, setIsUndoing] = useState(false);
  const [noticeBanner, setNoticeBanner] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
    undoSnapshotId?: string;
  } | null>(null);
  const [wikiAuditAlert, setWikiAuditAlert] = useState<WikiAuditResult | null>(null);
  const [requestedLintNav, setRequestedLintNav] = useState<{
    subView: 'lint';
    lintFilter?: 'all' | 'broken_wikilink' | 'orphan_page' | 'duplicates' | 'semantic';
    nonce: number;
  } | null>(null);

  // Fetch server LLM provider status
  useEffect(() => {
    fetch('/api/provider-status')
      .then((res) =>
        res.ok && res.headers.get('content-type')?.includes('application/json')
          ? res.json()
          : null
      )
      .then((data) => {
        if (data) setProviderStatus(data as ProviderStatusInfo);
      })
      .catch(() => {
        // Non-fatal
      });
  }, []);

  // Auth listener (in-memory token only)
  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser, token) => {
        setUser(authedUser);
        setAccessToken(token);
      },
      (maybeUser) => {
        setUser(maybeUser);
        setAccessToken(getAccessToken());
      }
    );
    return unsubscribe;
  }, []);

  // Load saved vault preferences when user authenticates
  useEffect(() => {
    if (!user) {
      setRecentVaults([]);
      setAutoReconnectEnabledState(true);
      autoReconnectAttemptedUidRef.current = null;
      return;
    }
    setHasConnectedBefore(true);
    setHasConnectedBeforeState(true);
    setRecentVaults(getRecentVaults(user.uid));
    setAutoReconnectEnabledState(getAutoReconnectEnabled(user.uid));
  }, [user]);

  const refreshDiscoveredVaults = useCallback(async (token: string, uid: string) => {
    setIsDiscoveringVaults(true);
    try {
      const discovered = await discoverExistingVaultsInDrive(token);
      const local = getRecentVaults(uid);
      setRecentVaults(mergeDiscoveredVaults(local, discovered));
    } finally {
      setIsDiscoveringVaults(false);
    }
  }, []);

  const handleToggleAutoReconnect = useCallback(
    (enabled: boolean) => {
      setAutoReconnectEnabledState(enabled);
      if (user) {
        setAutoReconnectEnabled(user.uid, enabled);
      }
    },
    [user]
  );

  const handleRemoveRecentVaultEntry = useCallback(
    (rootFolderId: string) => {
      if (!user) return;
      const updatedLocal = removeRecentVault(user.uid, rootFolderId);
      setRecentVaults((prev) => {
        const remainingDiscovered = prev.filter(
          (item) =>
            item.rootFolderId !== rootFolderId &&
            !updatedLocal.some((u) => u.rootFolderId === item.rootFolderId)
        );
        return mergeDiscoveredVaults(updatedLocal, remainingDiscovered);
      });
    },
    [user]
  );

  // Command palette shortcut Ctrl/Cmd + K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (workspace && wikiIndex) {
          setIsCommandPaletteOpen((v) => !v);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [workspace, wikiIndex]);

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  const showNotice = useCallback(
    (type: 'success' | 'info' | 'error', text: string, undoSnapshotId?: string) => {
      setNoticeBanner({ type, text, undoSnapshotId });
    },
    []
  );

  const pushUndoSnapshot = useCallback(
    (snapshot: Omit<VaultUndoSnapshot, 'id' | 'createdAt'>): string => {
      const id = `undo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const fullSnapshot: VaultUndoSnapshot = {
        ...snapshot,
        id,
        createdAt: new Date().toISOString(),
      };
      setUndoHistory((prev) => [fullSnapshot, ...prev].slice(0, 8));
      return id;
    },
    []
  );

  useEffect(() => {
    if (!noticeBanner || noticeBanner.type === 'error') return;
    const timeoutMs = noticeBanner.undoSnapshotId ? 14000 : 7000;
    const timer = window.setTimeout(() => {
      setNoticeBanner(null);
    }, timeoutMs);
    return () => window.clearTimeout(timer);
  }, [noticeBanner]);

  const handleGoogleLogin = async () => {
    setSetupError(null);
    setIsLoggingIn(true);
    try {
      const { user: signedUser, accessToken: token } = await googleSignIn(user?.email ?? undefined);
      setUser(signedUser);
      setAccessToken(token);
      setHasConnectedBefore(true);
      setHasConnectedBeforeState(true);
      setShowDriveSetupFromLanding(true);
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'No se pudo completar el inicio de sesión con Google.'
      );
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    clearDriveContentCache();
    autoReconnectAttemptedUidRef.current = null;
    autoReconnectCancelledRef.current = false;
    await logout();
    setHasConnectedBefore(false);
    setHasConnectedBeforeState(false);
    setShowDriveSetupFromLanding(false);
    setUser(null);
    setAccessToken(null);
    setWorkspace(null);
    setWikiIndex(null);
    setPendingInspection(null);
    setIsVaultSwitcherOpen(false);
    setQueueItems([]);
    setUndoHistory([]);
    setNoticeBanner(null);
    setWikiAuditAlert(null);
    setRequestedLintNav(null);
  };

  const rememberConnectedWorkspace = useCallback((uid: string, ws: WorkspaceRef) => {
    const updatedLocal = recordRecentVault(uid, ws);
    setRecentVaults((prev) => mergeDiscoveredVaults(updatedLocal, prev));
  }, []);

  const finalizeVaultSetup = useCallback(
    async (
      inspection: DirectoryInspectionResult,
      indexExisting: boolean,
      tokenOverride?: string,
      userOverride?: User
    ) => {
      const activeToken = tokenOverride ?? accessToken;
      const activeUser = userOverride ?? user;
      if (!activeToken || !activeUser) return;
      setIsInitializingVault(true);
      setSetupError(null);
      try {
        const result = await initializeOrHydrateVault(
          activeToken,
          inspection,
          activeUser.email || 'usuario',
          indexExisting
        );
        setWorkspace(result.workspace);
        setWikiIndex(result.index);
        setIndexFileId(result.indexFileId);
        setSchemaFileId(result.schemaFileId);
        setIndexMdFileId(result.indexMdFileId);
        setPendingInspection(null);
        rememberConnectedWorkspace(activeUser.uid, result.workspace);
        showNotice(
          'success',
          result.workspace.hydratedFromExisting
            ? `Bóveda conectada e hidratada desde "${result.workspace.parentFolderName}/${result.workspace.name}".`
            : `Estructura de Synapse Wiki creada en "${result.workspace.parentFolderName}/${result.workspace.name}".`
        );
      } catch (err) {
        setSetupError(
          err instanceof Error ? err.message : 'Error inicializando la carpeta en Google Drive.'
        );
      } finally {
        setIsInitializingVault(false);
      }
    },
    [accessToken, user, rememberConnectedWorkspace, showNotice]
  );

  // Automatic reconnection to last vault (or background Drive vault discovery) on login
  useEffect(() => {
    if (!user || !accessToken || workspace || pendingInspection) return;
    if (autoReconnectAttemptedUidRef.current === user.uid) return;

    autoReconnectAttemptedUidRef.current = user.uid;
    autoReconnectCancelledRef.current = false;

    const autoEnabled = getAutoReconnectEnabled(user.uid);
    const savedVaults = getRecentVaults(user.uid);

    if (!autoEnabled || savedVaults.length === 0) {
      void refreshDiscoveredVaults(accessToken, user.uid);
      return;
    }

    const lastVault = savedVaults[0];
    let isCancelled = false;

    const runAutoReconnect = async () => {
      setIsAutoReconnecting(true);
      setAutoReconnectTargetLabel(`${lastVault.parentFolderName}/${lastVault.name}`);
      setSetupError(null);
      try {
        const inspection = await inspectKnownVaultFolder(accessToken, lastVault);
        if (isCancelled || autoReconnectCancelledRef.current) return;
        if (inspection.status === 'has_unindexed_files') {
          setPendingInspection(inspection);
        } else {
          await finalizeVaultSetup(inspection, false, accessToken, user);
        }
      } catch (err) {
        if (isCancelled || autoReconnectCancelledRef.current) return;
        setSetupError(
          err instanceof Error
            ? `No se pudo reconectar automáticamente con "${lastVault.name}": ${err.message}`
            : `No se pudo reconectar automáticamente con "${lastVault.name}". Elige una carpeta.`
        );
        void refreshDiscoveredVaults(accessToken, user.uid);
      } finally {
        if (!isCancelled) {
          setIsAutoReconnecting(false);
          setAutoReconnectTargetLabel(null);
        }
      }
    };

    void runAutoReconnect();

    return () => {
      isCancelled = true;
    };
  }, [
    user,
    accessToken,
    workspace,
    pendingInspection,
    finalizeVaultSetup,
    refreshDiscoveredVaults,
  ]);

  const handleCancelAutoReconnect = () => {
    autoReconnectCancelledRef.current = true;
    setIsAutoReconnecting(false);
    setAutoReconnectTargetLabel(null);
    if (user && accessToken) {
      void refreshDiscoveredVaults(accessToken, user.uid);
    }
  };

  const inspectAndConnectDirectory = async (parentId: string, parentName: string) => {
    if (!accessToken) return;
    setSetupError(null);
    setIsInspectingDrive(true);
    try {
      const inspection = await inspectDirectoryForVault(accessToken, parentId, parentName);
      if (inspection.status === 'has_unindexed_files') {
        setPendingInspection(inspection);
      } else {
        await finalizeVaultSetup(inspection, false);
      }
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'No se pudo inspeccionar la carpeta de Google Drive.'
      );
    } finally {
      setIsInspectingDrive(false);
    }
  };

  const handleConnectKnownVaultSetup = async (entry: RecentVaultEntry) => {
    if (!accessToken) return;
    setSetupError(null);
    setIsInspectingDrive(true);
    try {
      const inspection = await inspectKnownVaultFolder(accessToken, entry);
      if (inspection.status === 'has_unindexed_files') {
        setPendingInspection(inspection);
      } else {
        await finalizeVaultSetup(inspection, false);
      }
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'No se pudo abrir la carpeta seleccionada.'
      );
    } finally {
      setIsInspectingDrive(false);
    }
  };

  const handleOpenFolderPicker = async () => {
    if (!accessToken) return;
    setSetupError(null);
    try {
      const picked = await openDriveFolderPicker(accessToken);
      if (picked) {
        await inspectAndConnectDirectory(picked.id, picked.name);
      }
    } catch (err) {
      setSetupError(
        err instanceof Error ? err.message : 'No se pudo abrir el selector de carpetas.'
      );
    }
  };

  const persistVaultMetadata = useCallback(
    async (
      nextIndex: WikiIndex,
      updateSchemaFile = false,
      logContext?: VaultPersistLogContext
    ) => {
      if (!accessToken || !workspace || !indexFileId || !indexMdFileId) {
        throw new Error('La sesión de Google Drive no está inicializada.');
      }

      const previousIndexSnapshot = wikiIndexRef.current;
      const prevWikiMap = new Map(
        (previousIndexSnapshot?.wikiPages ?? []).map((page) => [page.id, page])
      );
      const changedWikiIds = nextIndex.wikiPages
        .filter((page) => {
          const prev = prevWikiMap.get(page.id);
          if (!prev) return true;
          return (
            prev.updatedAt !== page.updatedAt ||
            prev.modifiedTime !== page.modifiedTime ||
            prev.driveFileId !== page.driveFileId ||
            prev.title !== page.title ||
            prev.oneLineSummary !== page.oneLineSummary ||
            prev.tags.join('|') !== page.tags.join('|') ||
            prev.entities.join('|') !== page.entities.join('|') ||
            prev.sourceIds.join('|') !== page.sourceIds.join('|')
          );
        })
        .map((page) => page.id);
      const wikiPagesChanged =
        changedWikiIds.length > 0 ||
        (previousIndexSnapshot
          ? previousIndexSnapshot.wikiPages.length !== nextIndex.wikiPages.length
          : nextIndex.wikiPages.length > 0);

      const stampedIndex: WikiIndex = {
        ...nextIndex,
        updatedAt: new Date().toISOString(),
      };
      const { index: auditedIndex, audit } = applySimpleWikiAuditFlags(
        stampedIndex,
        changedWikiIds
      );

      const savedIndex = await upsertDriveTextFile(accessToken, {
        fileId: indexFileId,
        name: 'index.json',
        parentId: workspace.rootFolderId,
        content: JSON.stringify(auditedIndex, null, 2),
        mimeType: 'application/json',
      });
      setIndexFileId(savedIndex.id);

      const savedIndexMd = await upsertDriveTextFile(accessToken, {
        fileId: indexMdFileId,
        name: 'INDEX.md',
        parentId: workspace.rootFolderId,
        content: renderIndexMarkdown(auditedIndex),
      });
      setIndexMdFileId(savedIndexMd.id);

      if (updateSchemaFile && schemaFileId) {
        const savedSchema = await upsertDriveTextFile(accessToken, {
          fileId: schemaFileId,
          name: 'SCHEMA.md',
          parentId: workspace.rootFolderId,
          content: renderSchemaMarkdown(auditedIndex.schemaConfig),
        });
        setSchemaFileId(savedSchema.id);
      }

      wikiIndexRef.current = auditedIndex;
      setWikiIndex(auditedIndex);

      if (wikiPagesChanged) {
        if (audit.stubPageIds.length > 0 || audit.redundantPageIds.length > 0) {
          setWikiAuditAlert(audit);
        } else {
          setWikiAuditAlert(null);
        }
      }

      // Automatically record every write or merge operation chronologically in log.md
      const autoLogEntry = inferVaultLogEntryFromDiff(
        previousIndexSnapshot,
        auditedIndex,
        logContext
      );
      if (autoLogEntry) {
        try {
          await appendVaultLogToDrive(accessToken, workspace.rootFolderId, autoLogEntry);
        } catch {
          // Non-fatal so primary Drive mutations/index saves are never lost
        }
      }

      return auditedIndex;
    },
    [accessToken, workspace, indexFileId, indexMdFileId, schemaFileId]
  );

  const handleLoadDocumentContent = useCallback(
    async (fileId: string, knownModifiedTime?: string) => {
      if (!accessToken) {
        throw new Error('Tu sesión de Google Drive expiró. Vuelve a iniciar sesión.');
      }
      return readDriveTextFile(accessToken, fileId, knownModifiedTime);
    },
    [accessToken]
  );

  const handleLoadVaultLog = useCallback(async () => {
    if (!accessToken || !workspace) {
      throw new Error('La sesión de Google Drive no está inicializada.');
    }
    const { content } = await readVaultLogFromDrive(accessToken, workspace.rootFolderId);
    return content;
  }, [accessToken, workspace]);

  const handleUndoSnapshot = useCallback(
    async (snapshotId?: string) => {
      if (!accessToken || !workspace || !wikiIndexRef.current) return;
      const target = snapshotId
        ? undoHistory.find((s) => s.id === snapshotId)
        : undoHistory[0];
      if (!target) return;

      setIsUndoing(true);
      try {
        const updatedModTimes = new Map<string, string>();
        for (const backup of target.fileBackups) {
          const restored = await upsertDriveTextFile(accessToken, {
            fileId: backup.fileId,
            name: backup.name,
            parentId: backup.parentId,
            content: backup.previousContent,
          });
          if (restored.modifiedTime) {
            updatedModTimes.set(backup.fileId, restored.modifiedTime);
          }
        }

        if (target.trashedFilesToRestore.length > 0) {
          await Promise.all(
            target.trashedFilesToRestore.map((fileId) => restoreDriveFile(accessToken, fileId))
          );
        }

        if (target.filesToTrashOnUndo.length > 0) {
          await Promise.all(
            target.filesToTrashOnUndo.map((fileId) => trashDriveFile(accessToken, fileId))
          );
        }

        const currentIndex = wikiIndexRef.current;
        const restoredWikiPages = target.previousIndex.wikiPages.map((p) => {
          const mod = updatedModTimes.get(p.driveFileId);
          return mod ? { ...p, modifiedTime: mod } : p;
        });

        const restoredIndex: WikiIndex = {
          ...currentIndex,
          sources: target.previousIndex.sources,
          wikiPages: restoredWikiPages,
        };

        const logTargets = Array.from(
          new Set([
            ...target.fileBackups.map((b) => b.name),
            ...target.trashedFilesToRestore.map(() => 'Restaurado de Papelera'),
            ...target.filesToTrashOnUndo.map(() => 'Enviado a Papelera'),
          ])
        ).slice(0, 5);

        await persistVaultMetadata(restoredIndex, false, {
          operation: 'UNDO',
          summary: `Operación revertida: ${target.label}`,
          targets: logTargets.length > 0 ? logTargets : ['index.json'],
        });

        setUndoHistory((prev) => prev.filter((s) => s.id !== target.id));

        if (target.restoreSelection !== undefined) {
          setSelectedWikiItem(target.restoreSelection);
        } else {
          setSelectedWikiItem((prevSel) => {
            if (!prevSel) return null;
            const stillExists =
              prevSel.docType === 'wiki'
                ? restoredWikiPages.some((p) => p.id === prevSel.id)
                : target.previousIndex.sources.some((s) => s.id === prevSel.id);
            return stillExists ? prevSel : null;
          });
        }

        showNotice('success', `Se deshizo «${target.label}» en Google Drive.`);
      } catch (err) {
        showNotice(
          'error',
          err instanceof Error
            ? `No se pudo deshacer la operación: ${err.message}`
            : 'No se pudo deshacer la operación.'
        );
      } finally {
        setIsUndoing(false);
      }
    },
    [accessToken, workspace, undoHistory, persistVaultMetadata, showNotice]
  );

  const runConsciousWikiMerge = useCallback(
    async (params: {
      existingPage: WikiPage;
      incomingSourceTitle: string;
      incomingOneLineSummary: string;
      incomingSectionMarkdown: string;
      incomingTags: string[];
      incomingEntities: string[];
      incomingWikilinks: string[];
      schemaConfig: SchemaConfig;
    }): Promise<WikiMergeResult> => {
      if (!accessToken) {
        throw new Error('Tu sesión de Google Drive expiró. Vuelve a iniciar sesión.');
      }
      const loaded = await readDriveTextFile(
        accessToken,
        params.existingPage.driveFileId,
        params.existingPage.modifiedTime
      );
      const payload: WikiMergeRequest = {
        targetTitle: params.existingPage.title,
        targetSlug: params.existingPage.slug,
        existingMarkdown: loaded.content,
        incomingSourceTitle: params.incomingSourceTitle,
        incomingOneLineSummary: params.incomingOneLineSummary,
        incomingSectionMarkdown: params.incomingSectionMarkdown,
        incomingTags: params.incomingTags,
        incomingEntities: params.incomingEntities,
        incomingWikilinks: params.incomingWikilinks,
        schemaConfig: params.schemaConfig,
      };
      const { res, data } = await fetchApiJsonWithRetry<WikiMergeResult & { error?: string }>(
        '/api/wiki/merge',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        'Error sintetizando fusión consciente de la página Wiki.'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Error sintetizando fusión consciente de la página Wiki.');
      }
      return data as WikiMergeResult;
    },
    [accessToken]
  );

  const hydrateMergePreviewForDraft = useCallback(
    async (
      queueItemId: string,
      draft: WikiUpdateDraft,
      existingPage: WikiPage,
      sourceTitle: string,
      sourceOneLineSummary: string,
      extraTags: string[],
      extraWikilinks: string[],
      schemaConfig: SchemaConfig
    ) => {
      try {
        const result = await runConsciousWikiMerge({
          existingPage,
          incomingSourceTitle: sourceTitle,
          incomingOneLineSummary: draft.oneLineSummary || sourceOneLineSummary,
          incomingSectionMarkdown: draft.markdownSectionToAppend || draft.fullDraftMarkdown,
          incomingTags: Array.from(new Set([...draft.tags, ...extraTags])),
          incomingEntities: draft.entities,
          incomingWikilinks: Array.from(new Set([...draft.wikilinks, ...extraWikilinks])),
          schemaConfig,
        });
        setQueueItems((prev) =>
          prev.map((q) => {
            if (q.id !== queueItemId || !q.review) return q;
            return {
              ...q,
              review: {
                ...q.review,
                analysis: {
                  ...q.review.analysis,
                  wikiUpdates: q.review.analysis.wikiUpdates.map((wu) =>
                    wu.slug === draft.slug
                      ? {
                          ...wu,
                          isExisting: true,
                          mergeStatus: 'ready',
                          mergedPreviewMarkdown: result.mergedMarkdown,
                          mergeChangeSummary: result.changeSummary,
                          mergeContradictions: result.contradictions,
                          mergeError: undefined,
                          oneLineSummary: result.oneLineSummary || wu.oneLineSummary,
                          tags: result.tags.length > 0 ? result.tags : wu.tags,
                          entities: result.entities.length > 0 ? result.entities : wu.entities,
                          wikilinks: result.wikilinks.length > 0 ? result.wikilinks : wu.wikilinks,
                        }
                      : wu
                  ),
                },
              },
            };
          })
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Error preparando fusión';
        setQueueItems((prev) =>
          prev.map((q) => {
            if (q.id !== queueItemId || !q.review) return q;
            return {
              ...q,
              review: {
                ...q.review,
                analysis: {
                  ...q.review.analysis,
                  wikiUpdates: q.review.analysis.wikiUpdates.map((wu) =>
                    wu.slug === draft.slug
                      ? { ...wu, isExisting: true, mergeStatus: 'error', mergeError: msg }
                      : wu
                  ),
                },
              },
            };
          })
        );
      }
    },
    [runConsciousWikiMerge]
  );

  const handleRecomputeWikiMerge = useCallback(
    (queueItemId: string, wuSlug: string) => {
      const latestIndex = wikiIndexRef.current;
      const queueItem = queueItemsRef.current.find((q) => q.id === queueItemId);
      if (!latestIndex || !queueItem?.review) return;
      const draft = queueItem.review.analysis.wikiUpdates.find((wu) => wu.slug === wuSlug);
      if (!draft) return;

      const cleanSlug = slugifyText(draft.slug || draft.title);
      const existingPage = latestIndex.wikiPages.find(
        (p) => p.slug === cleanSlug || p.title.toLowerCase() === draft.title.toLowerCase()
      );
      if (!existingPage) return;

      setQueueItems((prev) =>
        prev.map((q) => {
          if (q.id !== queueItemId || !q.review) return q;
          return {
            ...q,
            review: {
              ...q.review,
              analysis: {
                ...q.review.analysis,
                wikiUpdates: q.review.analysis.wikiUpdates.map((wu) =>
                  wu.slug === wuSlug
                    ? { ...wu, isExisting: true, mergeStatus: 'pending', mergeError: undefined }
                    : wu
                ),
              },
            },
          };
        })
      );

      void hydrateMergePreviewForDraft(
        queueItemId,
        draft,
        existingPage,
        queueItem.review.editedTitle,
        queueItem.review.editedSummary,
        queueItem.review.editedTags,
        queueItem.review.editedWikilinks,
        latestIndex.schemaConfig
      );
    },
    [hydrateMergePreviewForDraft]
  );

  // Sequential isolated analysis runner: 1 request per source, continues on failure
  const handleRunBatchItems = async (
    targetItems: BatchQueueItem[],
    globalFocus: string,
    profile: AnalysisProfile
  ) => {
    if (!wikiIndexRef.current || targetItems.length === 0) return;

    if (wikiIndexRef.current.schemaConfig.analysisProfile !== profile) {
      setWikiIndex((prev) =>
        prev
          ? {
              ...prev,
              schemaConfig: { ...prev.schemaConfig, analysisProfile: profile },
            }
          : prev
      );
    }

    setIsRunningBatch(true);
    try {
      for (const fallbackItem of targetItems) {
        const snapshotItem =
          queueItemsRef.current.find((q) => q.id === fallbackItem.id) ?? fallbackItem;
        const latestIndex = wikiIndexRef.current;
        if (!snapshotItem || !latestIndex) continue;
        const itemId = snapshotItem.id;

        setQueueItems((prev) =>
          prev.map((q) =>
            q.id === itemId ? { ...q, status: 'analyzing', errorMessage: undefined } : q
          )
        );

        const effectiveFocus = snapshotItem.customFocus.trim() || globalFocus.trim();
        try {
          const requestBody = buildCaptureAnalyzeRequest(snapshotItem, globalFocus, profile, latestIndex);

          const { res, data } = await fetchApiJsonWithRetry<AnalyzeResult & { error?: string }>(
            '/api/analyze',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(requestBody),
            },
            'Error analizando la fuente.'
          );
          if (!res.ok) {
            throw new Error(data.error || 'Error analizando la fuente.');
          }

          const review = buildPendingReviewFromResult(
            latestIndex,
            snapshotItem.inputType,
            effectiveFocus,
            data as AnalyzeResult,
            snapshotItem.filePayload,
            snapshotItem.id
          );

          const mergeTasks: Array<{ draft: WikiUpdateDraft; existingPage: WikiPage }> = [];
          const annotatedWikiUpdates = review.analysis.wikiUpdates.map((wu) => {
            const cleanSlug = slugifyText(wu.slug || wu.title);
            const matched = latestIndex.wikiPages.find(
              (p) => p.slug === cleanSlug || p.title.toLowerCase() === wu.title.toLowerCase()
            );
            if (matched && accessToken) {
              const markedDraft: WikiUpdateDraft = {
                ...wu,
                isExisting: true,
                mergeStatus: 'pending',
              };
              mergeTasks.push({ draft: markedDraft, existingPage: matched });
              return markedDraft;
            }
            return wu;
          });

          const preparedReview: PendingReviewItem = {
            ...review,
            analysis: {
              ...review.analysis,
              wikiUpdates: annotatedWikiUpdates,
            },
          };

          setQueueItems((prev) =>
            prev.map((q) =>
              q.id === itemId
                ? { ...q, status: 'ready', errorMessage: undefined, review: preparedReview }
                : q
            )
          );

          if (mergeTasks.length > 0) {
            void (async () => {
              for (const task of mergeTasks) {
                await hydrateMergePreviewForDraft(
                  itemId,
                  task.draft,
                  task.existingPage,
                  preparedReview.editedTitle,
                  preparedReview.analysis.oneLineSummary,
                  preparedReview.editedTags,
                  preparedReview.editedWikilinks,
                  { ...latestIndex.schemaConfig, analysisProfile: profile }
                );
              }
            })();
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'No se pudo analizar el recurso.';
          setQueueItems((prev) =>
            prev.map((q) =>
              q.id === itemId ? { ...q, status: 'error', errorMessage: msg } : q
            )
          );
        }
      }
    } finally {
      setIsRunningBatch(false);
    }
  };

  const executeSavePendingReviews = async (reviewsToSave: PendingReviewItem[], suppressSuccess = false) => {
    if (reviewsToSave.length === 0 || !wikiIndex || !workspace || !accessToken || !user) return [];
    setIsSavingCapture(true);

    let workingSchema = { ...wikiIndex.schemaConfig, domains: [...wikiIndex.schemaConfig.domains] };
    let workingSources = [...wikiIndex.sources];
    let workingWikiPages = [...wikiIndex.wikiPages];
    let anySchemaChanged = false;
    const savedTempIds: string[] = [];
    let completedIds: string[] = [];
    let saveError: unknown;
    let hasSaveError = false;
    let lastSavedLabel = '';
    let lastSavedStatus: 'assigned' | 'seedbed' = 'assigned';
    let lastSavedDomain: string | null = null;
    const loggedSourceNames: string[] = [];
    const loggedWikiPaths: string[] = [];
    const createdFileIds: string[] = [];
    const fileBackups: VaultUndoFileBackup[] = [];
    const backedUpFileIds = new Set<string>();

    try {
      for (const item of reviewsToSave) {
        let domainId: string | null = null;
        let domainName: string | null = null;
        let triageStatus: 'assigned' | 'seedbed' = 'seedbed';

        if (item.chosenAction === 'assigned') {
          const found = workingSchema.domains.find((d) => d.id === item.selectedDomainId);
          if (found) {
            domainId = found.id;
            domainName = found.name;
            triageStatus = 'assigned';
          }
        } else if (item.chosenAction === 'new_domain') {
          const cleanName = item.newDomainName.trim() || 'Nuevo Ámbito';
          const existingByName = workingSchema.domains.find(
            (d) => d.name.toLowerCase() === cleanName.toLowerCase()
          );
          if (existingByName) {
            domainId = existingByName.id;
            domainName = existingByName.name;
            triageStatus = 'assigned';
          } else {
            const newDomain: DomainCategory = {
              id: `dom_${slugifyText(cleanName)}_${Date.now().toString().slice(-4)}`,
              name: cleanName,
              slug: slugifyText(cleanName),
              description:
                item.newDomainDescription.trim() || `Fuentes y conceptos sobre ${cleanName}.`,
              keywords: item.analysis.proposedNewDomain?.keywords ?? item.editedTags,
              notebookName:
                item.analysis.proposedNewDomain?.notebookName || `NotebookLM — ${cleanName}`,
              createdAt: new Date().toISOString(),
            };
            workingSchema = {
              ...workingSchema,
              domains: [...workingSchema.domains, newDomain],
            };
            domainId = newDomain.id;
            domainName = newDomain.name;
            triageStatus = 'assigned';
            anySchemaChanged = true;
          }
        }

        // 1. Optional binary attachment upload for uploaded files
        let attachmentFileId: string | undefined;
        let attachmentFileName: string | undefined;
        if (item.inputType === 'file' && item.filePayload?.base64Data) {
          const targetParent =
            triageStatus === 'seedbed' ? workspace.seedbedFolderId : workspace.sourcesFolderId;
          const uploaded = await uploadDriveBinaryFile(accessToken, {
            name: item.filePayload.fileName,
            parentId: targetParent,
            mimeType: item.filePayload.mimeType,
            base64Data: item.filePayload.base64Data,
          });
          attachmentFileId = uploaded.id;
          attachmentFileName = uploaded.name;
          createdFileIds.push(uploaded.id);
        }

        // 2. Create immutable source Markdown in /sources or /sources/semillero
        const sourceId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        const sourceSlug = `${slugifyText(item.editedTitle)}-${sourceId.slice(-4)}`;
        const sourceFileName = `${sourceSlug}.md`;
        const sourceParentId =
          triageStatus === 'seedbed' ? workspace.seedbedFolderId : workspace.sourcesFolderId;
        const sourceRelativePath =
          triageStatus === 'seedbed' ? `sources/semillero/${sourceFileName}` : `sources/${sourceFileName}`;

        const tempSource = buildSourceFromAnalyzeResult(
          {
            ...item.analysis,
            title: item.editedTitle,
            tags: item.editedTags,
            fullSummary: item.editedSummary,
            wikilinks: item.editedWikilinks,
          },
          {
            id: sourceId,
            addedBy: user.email || 'usuario',
            focusPrompt: item.focusPrompt,
            triageStatus,
            domainId,
            domainName,
            sourceMarkdownFileId: '',
            sourceMarkdownPath: sourceRelativePath,
            attachmentFileId,
            attachmentFileName,
          }
        );

        const sourceBodyMd = [
          `# ${tempSource.title}`,
          '',
          `**Tipo:** ${tempSource.kind} · **Origen:** ${tempSource.origin} · **Autor:** ${tempSource.author}`,
          tempSource.focusPrompt ? `**Foco indicado:** ${tempSource.focusPrompt}` : '',
          '',
          '## Resumen',
          tempSource.fullSummary,
          '',
          tempSource.keyTakeaways.length > 0
            ? `## Puntos Clave\n${tempSource.keyTakeaways.map((k) => `- ${k}`).join('\n')}`
            : '',
          '',
          tempSource.wikilinks.length > 0
            ? `## Enlaces Conceptuales\n${tempSource.wikilinks.map((l) => `- [[${l}]]`).join('\n')}`
            : '',
          '',
          '## Notas de Fuente',
          item.analysis.sourceMarkdownBody,
        ]
          .filter(Boolean)
          .join('\n');

        const sourceMdContent = renderSourceMarkdown(
          tempSource,
          sourceBodyMd,
          workingSchema.includeObsidianFrontmatter
        );

        const savedSourceMd = await upsertDriveTextFile(accessToken, {
          name: sourceFileName,
          parentId: sourceParentId,
          content: sourceMdContent,
        });
        createdFileIds.push(savedSourceMd.id);

        const finalizedSource: RawSource = {
          ...tempSource,
          sourceMarkdownFileId: savedSourceMd.id,
          sourceMarkdownModifiedTime: savedSourceMd.modifiedTime,
        };

        // 3. Create or consciously merge /wiki/*.md pages
        for (const draft of item.analysis.wikiUpdates) {
          const cleanSlug = slugifyText(draft.slug || draft.title);
          const existingIdx = workingWikiPages.findIndex(
            (p) => p.slug === cleanSlug || p.title.toLowerCase() === draft.title.toLowerCase()
          );
          const existingPage = existingIdx >= 0 ? workingWikiPages[existingIdx] : null;

          const mergedDomains = Array.from(
            new Set([
              ...(existingPage?.domainNames ?? []),
              ...(domainName ? [domainName] : []),
              ...draft.domainNames,
            ])
          ).filter(Boolean);

          const mergedDomainIds = Array.from(
            new Set([...(existingPage?.domainIds ?? []), ...(domainId ? [domainId] : [])])
          );

          let mergedTags = Array.from(
            new Set([...(existingPage?.tags ?? []), ...draft.tags, ...item.editedTags])
          );

          let mergedLinks = Array.from(
            new Set([
              ...(existingPage?.wikilinks ?? []),
              ...draft.wikilinks,
              ...item.editedWikilinks,
            ])
          );

          let mergedEntities = Array.from(
            new Set([...(existingPage?.entities ?? []), ...draft.entities])
          );

          let mergedSummary = existingPage?.oneLineSummary ?? draft.oneLineSummary;
          let mergedContent: string;

          if (existingPage) {
            if (!backedUpFileIds.has(existingPage.driveFileId)) {
              try {
                const prevDoc = await readDriveTextFile(
                  accessToken,
                  existingPage.driveFileId,
                  existingPage.modifiedTime
                );
                fileBackups.push({
                  fileId: existingPage.driveFileId,
                  name: `${existingPage.slug}.md`,
                  parentId: workspace.wikiFolderId,
                  previousContent: prevDoc.content,
                });
                backedUpFileIds.add(existingPage.driveFileId);
              } catch {
                // Non-fatal backup read
              }
            }

            if (draft.mergeStatus === 'ready' && draft.mergedPreviewMarkdown) {
              mergedContent = renderConsciousMergedWikiPageMarkdown(
                draft.mergedPreviewMarkdown,
                existingPage.title,
                mergedDomains,
                mergedTags,
                workingSchema.includeObsidianFrontmatter
              );
            } else {
              try {
                const mergeRes = await runConsciousWikiMerge({
                  existingPage,
                  incomingSourceTitle: finalizedSource.title,
                  incomingOneLineSummary: draft.oneLineSummary || finalizedSource.oneLineSummary,
                  incomingSectionMarkdown:
                    draft.markdownSectionToAppend || draft.fullDraftMarkdown,
                  incomingTags: mergedTags,
                  incomingEntities: mergedEntities,
                  incomingWikilinks: mergedLinks,
                  schemaConfig: workingSchema,
                });
                mergedTags = Array.from(new Set([...mergedTags, ...mergeRes.tags]));
                mergedEntities = Array.from(new Set([...mergedEntities, ...mergeRes.entities]));
                mergedLinks = Array.from(new Set([...mergedLinks, ...mergeRes.wikilinks]));
                mergedSummary = mergeRes.oneLineSummary || mergedSummary;
                mergedContent = renderConsciousMergedWikiPageMarkdown(
                  mergeRes.mergedMarkdown,
                  existingPage.title,
                  mergedDomains,
                  mergedTags,
                  workingSchema.includeObsidianFrontmatter
                );
              } catch {
                const loaded = await readDriveTextFile(
                  accessToken,
                  existingPage.driveFileId,
                  existingPage.modifiedTime
                );
                mergedContent = buildMergedWikiPageMarkdown(
                  loaded.content,
                  existingPage.title,
                  mergedSummary,
                  mergedDomains,
                  mergedTags,
                  mergedLinks,
                  draft.markdownSectionToAppend || draft.fullDraftMarkdown,
                  finalizedSource.title,
                  workingSchema.includeObsidianFrontmatter
                );
              }
            }
          } else {
            mergedContent = buildMergedWikiPageMarkdown(
              null,
              draft.title,
              draft.oneLineSummary,
              mergedDomains,
              mergedTags,
              mergedLinks,
              draft.markdownSectionToAppend || draft.fullDraftMarkdown,
              finalizedSource.title,
              workingSchema.includeObsidianFrontmatter
            );
          }

          const resolvedSlug = existingPage?.slug ?? cleanSlug;
          const savedWikiFile = await upsertDriveTextFile(accessToken, {
            fileId: existingPage?.driveFileId,
            name: `${resolvedSlug}.md`,
            parentId: workspace.wikiFolderId,
            content: mergedContent,
          });
          if (!existingPage) {
            createdFileIds.push(savedWikiFile.id);
          }

          const nextWikiRecord: WikiPage = {
            id: existingPage?.id ?? `wiki_${cleanSlug}_${Date.now().toString().slice(-4)}`,
            slug: resolvedSlug,
            title: existingPage?.title ?? draft.title,
            domainIds: mergedDomainIds,
            domainNames: mergedDomains,
            oneLineSummary: mergedSummary,
            tags: mergedTags,
            entities: mergedEntities,
            wikilinks: mergedLinks,
            sourceIds: Array.from(new Set([...(existingPage?.sourceIds ?? []), finalizedSource.id])),
            driveFileId: savedWikiFile.id,
            filePath: `wiki/${resolvedSlug}.md`,
            modifiedTime: savedWikiFile.modifiedTime,
            updatedAt: new Date().toISOString(),
          };

          loggedWikiPaths.push(nextWikiRecord.filePath);

          if (existingIdx >= 0) {
            workingWikiPages[existingIdx] = nextWikiRecord;
          } else {
            workingWikiPages.push(nextWikiRecord);
          }
        }

        workingSources = [finalizedSource, ...workingSources];
        savedTempIds.push(item.tempId);
        loggedSourceNames.push(finalizedSource.title);
        lastSavedLabel = finalizedSource.title;
        lastSavedStatus = triageStatus;
        lastSavedDomain = domainName;
      }
    } catch (err) {
      saveError = err;
      hasSaveError = true;
    } finally {
      if (savedTempIds.length > 0) {
        try {
          await persistVaultMetadata(
            {
              ...wikiIndex,
              schemaConfig: workingSchema,
              sources: workingSources,
              wikiPages: workingWikiPages,
            },
            anySchemaChanged,
            {
              operation: 'INGEST',
              summary:
                savedTempIds.length === 1
                  ? `Ingesta de «${lastSavedLabel}» (${lastSavedDomain ?? 'Semillero'})`
                  : `Ingesta en lote de ${savedTempIds.length} fuentes`,
              targets: Array.from(
                new Set([...loggedSourceNames.slice(0, 3), ...loggedWikiPaths.slice(0, 5)])
              ),
            }
          );
          completedIds = [...savedTempIds];
          const savedSet = new Set(savedTempIds);
          setQueueItems((prev) => prev.filter((q) => !savedSet.has(q.id)));

          const undoId = pushUndoSnapshot({
            label:
              savedTempIds.length === 1
                ? `Ingesta de «${lastSavedLabel}»`
                : `Ingesta en lote (${savedTempIds.length} fuentes)`,
            kind: 'ingest',
            fileBackups,
            filesToTrashOnUndo: createdFileIds,
            trashedFilesToRestore: [],
            previousIndex: wikiIndex,
          });

          if (!suppressSuccess && !hasSaveError && savedTempIds.length === 1) {
            showNotice(
              'success',
              lastSavedStatus === 'seedbed'
                ? `Fuente "${lastSavedLabel}" guardada en Semillero (/sources/semillero) y compilada en Drive.`
                : `Fuente "${lastSavedLabel}" guardada en "${lastSavedDomain}" y enlazada en tu Wiki.`,
              undoId
            );
          } else if (!suppressSuccess && !hasSaveError) {
            showNotice(
              'success',
              `${savedTempIds.length} fuentes guardadas y compiladas en Google Drive.`,
              undoId
            );
          }
        } catch (persistErr) {
          saveError = persistErr;
          hasSaveError = true;
        }
      }
      if (hasSaveError) {
        const detail = saveError instanceof Error ? ` ${saveError.message}` : '';
        showNotice('error', `No se pudo completar el guardado.${detail} Pueden existir archivos parciales en Drive; revisa antes de volver a guardar.`);
      }
    }
    return completedIds;
  };

  const selectedCaptureItems = (reviews: PendingReviewItem[]) => reviews.map(review => ({
    id: review.tempId,
    captureInbox: queueItemsRef.current.find(item => item.id === review.tempId)?.captureInbox,
  }));

  const saveReviewsAndTrackCaptures = async (reviews: PendingReviewItem[]) => {
    if (captureSaveInProgressRef.current || !accessToken) return;
    const selected = selectedCaptureItems(reviews);
    try {
      validateCaptureSaveSelection(selected);
    } catch (error) {
      showNotice('error', (error as Error).message);
      return;
    }
    const captures = selected.filter(item => item.captureInbox);
    if (captures.some(item => captureSaveAttemptedRef.current.has(item.id))) {
      showNotice('error', 'Esta captura ya tuvo un intento de guardado. Pueden existir archivos en Drive; revisalos antes de volver a procesarla.');
      return;
    }
    captureSaveInProgressRef.current = true;
    captures.forEach(item => captureSaveAttemptedRef.current.add(item.id));
    setIsSavingCapture(true);
    try {
      let completed: string[] = [];
      const failures = await trackConfirmedCaptures(selected, async () => {
        completed = await executeSavePendingReviews(reviews, captures.length > 0);
        return completed;
      }, (folderId, fileId) => markCaptureProcessed(accessToken, folderId, fileId));
      if (failures.length) {
        const uncertain = failures.some(failure => failure.outcome === 'uncertain');
        showNotice('error', uncertain
          ? 'El guardado terminó, pero no se pudo confirmar el seguimiento: podría estar procesada o pendiente. Los archivos ya pueden existir en Drive; revisá antes de volver a procesar.'
          : 'El guardado terminó, pero se rechazó la actualización del seguimiento antes de escribir. Los archivos ya pueden existir en Drive; revisá antes de volver a procesar.');
      } else if (captures.length && completed.length === reviews.length) {
        showNotice('success', 'Guardado y seguimiento de la captura confirmados en Drive.');
      }
    } finally {
      captureSaveInProgressRef.current = false;
      setIsSavingCapture(false);
    }
  };

  const handleRequestSaveReviews = (reviews: PendingReviewItem[]) => {
    if (reviews.length === 0 || !wikiIndex) return;
    try {
      validateCaptureSaveSelection(selectedCaptureItems(reviews));
    } catch (error) {
      showNotice('error', (error as Error).message);
      return;
    }

    const existingWikiMap = new Map<string, string>();
    for (const rev of reviews) {
      for (const wu of rev.analysis.wikiUpdates) {
        const cleanSlug = slugifyText(wu.slug || wu.title);
        const match = wikiIndex.wikiPages.find(
          (p) => p.slug === cleanSlug || p.title.toLowerCase() === wu.title.toLowerCase()
        );
        if (match) {
          existingWikiMap.set(
            `wiki/${match.slug}.md`,
            'Fusión consciente leyendo contenido previo'
          );
        }
      }
    }

    if (existingWikiMap.size > 0) {
      const affectedItems: ConfirmActionItem[] = [
        ...Array.from(existingWikiMap.entries()).map(([label, detail]) => ({ label, detail })),
        { label: 'INDEX.md / index.json / log.md', detail: 'Actualizar catálogo y bitácora' },
      ];
      setConfirmModal({
        title:
          reviews.length > 1
            ? `Guardar lote (${reviews.length} fuentes) y fusionar Wiki`
            : 'Fusionar páginas existentes en tu Wiki',
        description:
          'Esta operación leerá y consolidará conscientemente páginas Markdown existentes en Google Drive e indexará las nuevas fuentes en INDEX.md, index.json y log.md.',
        affectedItems,
        confirmLabel:
          reviews.length > 1
            ? `Confirmar lote (${reviews.length})`
            : 'Confirmar fusión en Drive',
        onConfirm: async () => { await saveReviewsAndTrackCaptures(reviews); },
      });
    } else {
      void saveReviewsAndTrackCaptures(reviews);
    }
  };

  const handleRequestSaveWikiEdit = (page: WikiPage, newContent: string) => {
    if (!wikiIndex || !workspace || !accessToken) return;
    setConfirmModal({
      title: `Guardar cambios en «${page.title}»`,
      description:
        'Se sobrescribirá el contenido de este archivo Markdown en tu carpeta /wiki de Google Drive (podrás deshacerlo si cambias de opinión).',
      affectedItems: [{ label: page.filePath, detail: 'Sobrescribir Markdown' }],
      confirmLabel: 'Guardar cambios en Drive',
      onConfirm: async () => {
        const previousLoaded = await readDriveTextFile(
          accessToken,
          page.driveFileId,
          page.modifiedTime
        );
        const saved = await upsertDriveTextFile(accessToken, {
          fileId: page.driveFileId,
          name: `${page.slug}.md`,
          parentId: workspace.wikiFolderId,
          content: newContent,
        });
        const linkMatches = Array.from(newContent.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) =>
          m[1].trim()
        );
        const nextPages = wikiIndex.wikiPages.map((p) =>
          p.id === page.id
            ? {
                ...p,
                wikilinks: Array.from(new Set([...p.wikilinks, ...linkMatches])),
                modifiedTime: saved.modifiedTime,
                updatedAt: new Date().toISOString(),
              }
            : p
        );
        await persistVaultMetadata({ ...wikiIndex, wikiPages: nextPages }, false, {
          operation: 'WIKI_EDIT',
          summary: `Edición manual en «${page.title}»`,
          targets: [page.filePath],
        });
        const undoId = pushUndoSnapshot({
          label: `Edición de «${page.title}»`,
          kind: 'wiki_edit',
          fileBackups: [
            {
              fileId: page.driveFileId,
              name: `${page.slug}.md`,
              parentId: workspace.wikiFolderId,
              previousContent: previousLoaded.content,
            },
          ],
          filesToTrashOnUndo: [],
          trashedFilesToRestore: [],
          previousIndex: wikiIndex,
        });
        showNotice('success', `Página "${page.title}" actualizada en Google Drive.`, undoId);
      },
    });
  };

  const handleRequestDeleteItem = (item: {
    docType: 'wiki' | 'source';
    id: string;
    title: string;
    driveFileId: string;
  }) => {
    if (!wikiIndex || !accessToken) return;
    setConfirmModal({
      title: `Mover «${item.title}» a la Papelera de Drive`,
      description:
        'El archivo Markdown se moverá a la Papelera de Google Drive (recuperable) y se retirará de INDEX.md e index.json.',
      affectedItems: [
        { label: item.title, detail: item.docType === 'wiki' ? 'Página Wiki → Papelera' : 'Ficha de fuente → Papelera' },
        { label: 'INDEX.md / index.json', detail: 'Retirar referencia' },
      ],
      confirmLabel: 'Mover a la Papelera',
      isDestructive: true,
      onConfirm: async () => {
        await trashDriveFile(accessToken, item.driveFileId);
        const nextIndex: WikiIndex =
          item.docType === 'wiki'
            ? {
                ...wikiIndex,
                wikiPages: wikiIndex.wikiPages.filter((p) => p.id !== item.id),
              }
            : {
                ...wikiIndex,
                sources: wikiIndex.sources.filter((s) => s.id !== item.id),
              };
        await persistVaultMetadata(nextIndex, false, {
          operation: 'DELETE',
          summary: `Movido a la Papelera: «${item.title}» (${item.docType === 'wiki' ? 'Página Wiki' : 'Fuente'})`,
          targets: [item.title],
        });
        const undoId = pushUndoSnapshot({
          label: `Envío a Papelera de «${item.title}»`,
          kind: 'trash',
          fileBackups: [],
          filesToTrashOnUndo: [],
          trashedFilesToRestore: [item.driveFileId],
          previousIndex: wikiIndex,
          restoreSelection: { docType: item.docType, id: item.id },
        });
        setSelectedWikiItem(null);
        showNotice('info', `"${item.title}" movido a la Papelera de Google Drive.`, undoId);
      },
    });
  };

  const handleCreateStubWikiPage = useCallback(
    async (
      title: string,
      referencingTitles: string[],
      relatedWikiIds: string[],
      relatedSourceIds: string[]
    ): Promise<void> => {
      if (!wikiIndex || !workspace || !accessToken) return;
      const cleanTitle = title.trim();
      if (!cleanTitle) return;

      const existing = wikiIndex.wikiPages.find(
        (p) => p.title.toLowerCase() === cleanTitle.toLowerCase()
      );
      if (existing) {
        return;
      }

      const baseSlug = slugifyText(cleanTitle) || `concepto-${Date.now().toString().slice(-4)}`;
      const slugInUse = wikiIndex.wikiPages.some((p) => p.slug === baseSlug);
      const finalSlug = slugInUse ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;

      const relatedPages = wikiIndex.wikiPages.filter((p) => relatedWikiIds.includes(p.id));
      const relatedSources = wikiIndex.sources.filter((s) => relatedSourceIds.includes(s.id));
      const domainIds = Array.from(
        new Set([
          ...relatedPages.flatMap((p) => p.domainIds),
          ...relatedSources.map((s) => s.domainId).filter((id): id is string => Boolean(id)),
        ])
      );
      const domainNames = Array.from(
        new Set([
          ...relatedPages.flatMap((p) => p.domainNames),
          ...relatedSources
            .map((s) => s.domainName)
            .filter((name): name is string => Boolean(name)),
        ])
      );

      const stubMarkdown = renderNewWikiStubMarkdown(
        cleanTitle,
        domainNames.length > 0 ? domainNames : ['Transversal'],
        referencingTitles,
        wikiIndex.schemaConfig.includeObsidianFrontmatter
      );

      const savedFile = await upsertDriveTextFile(accessToken, {
        name: `${finalSlug}.md`,
        parentId: workspace.wikiFolderId,
        content: stubMarkdown,
      });

      const newPage: WikiPage = {
        id: `wiki_${finalSlug}_${Date.now().toString().slice(-4)}`,
        slug: finalSlug,
        title: cleanTitle,
        domainIds,
        domainNames: domainNames.length > 0 ? domainNames : ['Transversal'],
        oneLineSummary: 'Página puente creada desde Salud y Lint para resolver enlaces existentes.',
        tags: ['pendiente-desarrollo'],
        entities: [],
        wikilinks: referencingTitles,
        sourceIds: relatedSourceIds,
        driveFileId: savedFile.id,
        filePath: `wiki/${finalSlug}.md`,
        modifiedTime: savedFile.modifiedTime,
        updatedAt: new Date().toISOString(),
      };

      await persistVaultMetadata(
        {
          ...wikiIndex,
          wikiPages: [...wikiIndex.wikiPages, newPage],
        },
        false,
        {
          operation: 'LINT_FIX',
          summary: `Página puente «${cleanTitle}» creada desde Salud y Lint`,
          targets: [newPage.filePath],
        }
      );

      const undoId = pushUndoSnapshot({
        label: `Creación de «${cleanTitle}»`,
        kind: 'wiki_edit',
        fileBackups: [],
        filesToTrashOnUndo: [savedFile.id],
        trashedFilesToRestore: [],
        previousIndex: wikiIndex,
      });
      showNotice('success', `Página puente "${cleanTitle}" creada en ${newPage.filePath}.`, undoId);
    },
    [wikiIndex, workspace, accessToken, persistVaultMetadata, pushUndoSnapshot, showNotice]
  );

  const handlePreviewWikiConsolidation = useCallback(
    async (params: {
      targetPage: WikiPage;
      absorbPages: WikiPage[];
      useAi: boolean;
    }): Promise<WikiConsolidationPreview> => {
      if (!accessToken || !wikiIndex) {
        throw new Error('Tu sesión de Google Drive no está lista.');
      }

      const targetLoaded = await readDriveTextFile(
        accessToken,
        params.targetPage.driveFileId,
        params.targetPage.modifiedTime
      );
      const absorbedLoaded = await Promise.all(
        params.absorbPages.map(async (page) => {
          const loaded = await readDriveTextFile(accessToken, page.driveFileId, page.modifiedTime);
          return { page, rawContent: loaded.content };
        })
      );

      const absorbTitleLowerSet = new Set(
        params.absorbPages.map((p) => p.title.trim().toLowerCase())
      );
      const targetTitleLower = params.targetPage.title.trim().toLowerCase();

      const incomingSections = absorbedLoaded.map(({ page, rawContent }) => {
        const cleanBody = stripYamlFrontmatter(rawContent);
        return [
          `### Contenido proveniente de [[${page.title}]] (${page.filePath})`,
          page.oneLineSummary ? `> ${page.oneLineSummary}` : '',
          cleanBody || '(Sin cuerpo adicional)',
        ]
          .filter(Boolean)
          .join('\n\n');
      });

      const combinedIncoming = incomingSections.join('\n\n---\n\n').slice(0, 14000);

      const collectedTags = Array.from(
        new Set([
          ...params.targetPage.tags,
          ...params.absorbPages.flatMap((p) => p.tags),
        ])
      ).filter((t) => t !== 'pendiente-desarrollo');

      const collectedEntities = Array.from(
        new Set([
          ...params.targetPage.entities,
          ...params.absorbPages.flatMap((p) => p.entities),
        ])
      );

      const collectedWikilinks = Array.from(
        new Set([
          ...params.targetPage.wikilinks,
          ...params.absorbPages.flatMap((p) => p.wikilinks),
        ])
      ).filter((link) => {
        const lower = link.trim().toLowerCase();
        return Boolean(lower) && lower !== targetTitleLower && !absorbTitleLowerSet.has(lower);
      });

      if (!params.useAi) {
        const targetCleanBody = stripYamlFrontmatter(targetLoaded.content);
        const nonStubAbsorbed = absorbedLoaded
          .map(({ page, rawContent }) => {
            const cleanBody = stripYamlFrontmatter(rawContent)
              .replace(
                /^>\s*Página puente creada desde Salud y Lint.*$/gim,
                ''
              )
              .trim();
            return cleanBody
              ? `### Contenido consolidado de ${page.title}\n\n${cleanBody}`
              : '';
          })
          .filter(Boolean);

        const mergedBodyMarkdown = [targetCleanBody, ...nonStubAbsorbed]
          .filter(Boolean)
          .join('\n\n---\n\n');

        const isTargetStub =
          params.targetPage.oneLineSummary.startsWith('Página puente creada') ||
          !params.targetPage.oneLineSummary.trim();
        const fallbackSummary = isTargetStub
          ? params.absorbPages.find(
              (p) =>
                p.oneLineSummary.trim() &&
                !p.oneLineSummary.startsWith('Página puente creada')
            )?.oneLineSummary || params.targetPage.oneLineSummary
          : params.targetPage.oneLineSummary;

        return {
          mergedBodyMarkdown: mergedBodyMarkdown || `# ${params.targetPage.title}`,
          changeSummary: `Fusión estructural directa de ${params.absorbPages.length} página(s) en «${params.targetPage.title}» (sin IA).`,
          oneLineSummary: fallbackSummary,
          tags: collectedTags,
          entities: collectedEntities,
          wikilinks: collectedWikilinks,
          contradictions: [],
          providerUsed: 'Fusión estructural (0 tokens)',
        };
      }

      const payload: WikiMergeRequest = {
        targetTitle: params.targetPage.title,
        targetSlug: params.targetPage.slug,
        existingMarkdown: targetLoaded.content,
        incomingSourceTitle: `Consolidación Wiki (${params.absorbPages.map((p) => p.title).join(', ')})`,
        incomingOneLineSummary:
          params.absorbPages
            .map((p) => p.oneLineSummary)
            .filter(Boolean)
            .join(' | ') || params.targetPage.oneLineSummary,
        incomingSectionMarkdown: combinedIncoming,
        incomingTags: collectedTags,
        incomingEntities: collectedEntities,
        incomingWikilinks: collectedWikilinks,
        schemaConfig: wikiIndex.schemaConfig,
      };

      const { res, data } = await fetchApiJsonWithRetry<WikiMergeResult & { error?: string }>(
        '/api/wiki/merge',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        'Error sintetizando consolidación de páginas Wiki.'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Error sintetizando consolidación de páginas Wiki.');
      }

      return {
        mergedBodyMarkdown: data.mergedMarkdown,
        changeSummary: data.changeSummary,
        oneLineSummary: data.oneLineSummary || params.targetPage.oneLineSummary,
        tags: (data.tags ?? []).filter((t) => t !== 'pendiente-desarrollo'),
        entities: data.entities ?? collectedEntities,
        wikilinks: (data.wikilinks ?? collectedWikilinks).filter((link) => {
          const lower = link.trim().toLowerCase();
          return Boolean(lower) && lower !== targetTitleLower && !absorbTitleLowerSet.has(lower);
        }),
        contradictions: data.contradictions ?? [],
        providerUsed: data.providerUsed,
      };
    },
    [accessToken, wikiIndex]
  );

  const handleExecuteWikiConsolidation = useCallback(
    async (payload: WikiConsolidationExecutePayload) => {
      if (!wikiIndex || !workspace || !accessToken) {
        throw new Error('La sesión de Google Drive no está inicializada.');
      }

      const {
        targetPage,
        absorbPages,
        finalMarkdownBody,
        oneLineSummary,
        tags,
        entities,
        wikilinks,
        rewriteBacklinks,
      } = payload;

      const absorbIdSet = new Set(absorbPages.map((p) => p.id));
      const absorbTitles = absorbPages.map((p) => p.title);
      const absorbTitleLowerSet = new Set(absorbTitles.map((t) => t.trim().toLowerCase()));
      const targetTitleLower = targetPage.title.trim().toLowerCase();

      const mergedDomainIds = Array.from(
        new Set([...targetPage.domainIds, ...absorbPages.flatMap((p) => p.domainIds)])
      );
      const rawDomainNames = Array.from(
        new Set([...targetPage.domainNames, ...absorbPages.flatMap((p) => p.domainNames)])
      );
      const mergedDomainNames =
        rawDomainNames.length > 1
          ? rawDomainNames.filter((n) => n !== 'Transversal')
          : rawDomainNames.length > 0
            ? rawDomainNames
            : ['Transversal'];

      const mergedSourceIds = Array.from(
        new Set([...targetPage.sourceIds, ...absorbPages.flatMap((p) => p.sourceIds)])
      );
      const rawTags = Array.from(
        new Set([...targetPage.tags, ...absorbPages.flatMap((p) => p.tags), ...tags])
      );
      const mergedTags =
        finalMarkdownBody.trim().length > 120 || rawTags.length > 1
          ? rawTags.filter((t) => t !== 'pendiente-desarrollo')
          : rawTags;

      const mergedEntities = Array.from(
        new Set([...targetPage.entities, ...absorbPages.flatMap((p) => p.entities), ...entities])
      );

      const cleanedBody = rewriteWikilinksInMarkdown(
        finalMarkdownBody,
        absorbTitles,
        targetPage.title
      ).updated;

      const bodyLinks = Array.from(cleanedBody.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) =>
        m[1].trim()
      );

      const mergedWikilinks = Array.from(
        new Set([
          ...targetPage.wikilinks,
          ...absorbPages.flatMap((p) => p.wikilinks),
          ...wikilinks,
          ...bodyLinks,
        ])
      ).filter((link) => {
        const lower = link.trim().toLowerCase();
        return Boolean(lower) && lower !== targetTitleLower && !absorbTitleLowerSet.has(lower);
      });

      const finalTargetMarkdown = renderConsciousMergedWikiPageMarkdown(
        cleanedBody,
        targetPage.title,
        mergedDomainNames,
        mergedTags,
        wikiIndex.schemaConfig.includeObsidianFrontmatter
      );

      const targetPrevious = await readDriveTextFile(
        accessToken,
        targetPage.driveFileId,
        targetPage.modifiedTime
      );
      const fileBackups: VaultUndoFileBackup[] = [
        {
          fileId: targetPage.driveFileId,
          name: `${targetPage.slug}.md`,
          parentId: workspace.wikiFolderId,
          previousContent: targetPrevious.content,
        },
      ];

      const savedTarget = await upsertDriveTextFile(accessToken, {
        fileId: targetPage.driveFileId,
        name: `${targetPage.slug}.md`,
        parentId: workspace.wikiFolderId,
        content: finalTargetMarkdown,
      });

      // Optionally rewrite [[wikilinks]] in remaining pages & sources before trashing absorbed files
      let workingPages = wikiIndex.wikiPages.filter((p) => !absorbIdSet.has(p.id));
      let workingSources = wikiIndex.sources;
      let rewrittenPageCount = 0;

      if (rewriteBacklinks) {
        const updatedOtherPages: WikiPage[] = [];
        for (const p of workingPages) {
          if (p.id === targetPage.id) {
            updatedOtherPages.push(p);
            continue;
          }
          const referencesAbsorbed = p.wikilinks.some((link) =>
            absorbTitleLowerSet.has(link.trim().toLowerCase())
          );
          if (!referencesAbsorbed) {
            updatedOtherPages.push(p);
            continue;
          }

          let nextModTime = p.modifiedTime;
          try {
            const loaded = await readDriveTextFile(accessToken, p.driveFileId, p.modifiedTime);
            const rewritten = rewriteWikilinksInMarkdown(
              loaded.content,
              absorbTitles,
              targetPage.title
            );
            if (rewritten.changed) {
              fileBackups.push({
                fileId: p.driveFileId,
                name: `${p.slug}.md`,
                parentId: workspace.wikiFolderId,
                previousContent: loaded.content,
              });
              const savedOther = await upsertDriveTextFile(accessToken, {
                fileId: p.driveFileId,
                name: `${p.slug}.md`,
                parentId: workspace.wikiFolderId,
                content: rewritten.updated,
              });
              nextModTime = savedOther.modifiedTime;
              rewrittenPageCount++;
            }
          } catch {
            // Non-fatal if a single secondary file fails to update in Drive
          }

          const nextLinks = Array.from(
            new Set(
              p.wikilinks.map((link) =>
                absorbTitleLowerSet.has(link.trim().toLowerCase()) ? targetPage.title : link
              )
            )
          ).filter((link) => link.trim().toLowerCase() !== p.title.trim().toLowerCase());

          updatedOtherPages.push({
            ...p,
            wikilinks: nextLinks,
            modifiedTime: nextModTime,
            updatedAt: new Date().toISOString(),
          });
        }
        workingPages = updatedOtherPages;

        workingSources = wikiIndex.sources.map((s) => {
          const referencesAbsorbed = s.wikilinks.some((link) =>
            absorbTitleLowerSet.has(link.trim().toLowerCase())
          );
          if (!referencesAbsorbed) return s;
          return {
            ...s,
            wikilinks: Array.from(
              new Set(
                s.wikilinks.map((link) =>
                  absorbTitleLowerSet.has(link.trim().toLowerCase()) ? targetPage.title : link
                )
              )
            ),
          };
        });
      }

      workingPages = workingPages.map((p) =>
        p.id === targetPage.id
          ? {
              ...p,
              domainIds: mergedDomainIds,
              domainNames: mergedDomainNames,
              sourceIds: mergedSourceIds,
              oneLineSummary: oneLineSummary.trim() || p.oneLineSummary,
              tags: mergedTags,
              entities: mergedEntities,
              wikilinks: mergedWikilinks,
              modifiedTime: savedTarget.modifiedTime,
              updatedAt: new Date().toISOString(),
            }
          : p
      );

      await Promise.all(absorbPages.map((p) => trashDriveFile(accessToken, p.driveFileId)));

      await persistVaultMetadata(
        {
          ...wikiIndex,
          sources: workingSources,
          wikiPages: workingPages,
        },
        false,
        {
          operation: 'LINT_FIX',
          summary: `Consolidación automática: «${targetPage.title}» absorbió ${absorbPages.map((p) => `«${p.title}»`).join(', ')}`,
          targets: [targetPage.filePath, ...absorbPages.map((p) => p.filePath)],
        }
      );

      const undoId = pushUndoSnapshot({
        label: `Fusión en «${targetPage.title}»`,
        kind: 'consolidation',
        fileBackups,
        filesToTrashOnUndo: [],
        trashedFilesToRestore: absorbPages.map((p) => p.driveFileId),
        previousIndex: wikiIndex,
      });

      setSelectedWikiItem({ docType: 'wiki', id: targetPage.id });
      showNotice(
        'success',
        `Consolidación completada en «${targetPage.title}»: ${absorbPages.length} página(s) absorbida(s) y movida(s) a la Papelera de Drive${
          rewrittenPageCount > 0 ? ` (${rewrittenPageCount} enlace(s) redirigido(s))` : ''
        }.`,
        undoId
      );
    },
    [wikiIndex, workspace, accessToken, persistVaultMetadata, pushUndoSnapshot, showNotice]
  );

  const handlePreviewWikiRefactor = useCallback(
    async (params: {
      targetPage: WikiPage;
      referencePages: WikiPage[];
      issueTitle: string;
      issueDescription: string;
      customInstruction?: string;
    }): Promise<WikiConsolidationPreview> => {
      if (!accessToken || !wikiIndex) {
        throw new Error('Tu sesión de Google Drive no está lista.');
      }

      const targetLoaded = await readDriveTextFile(
        accessToken,
        params.targetPage.driveFileId,
        params.targetPage.modifiedTime
      );
      const refLoaded = await Promise.all(
        params.referencePages.map(async (p) => {
          const loaded = await readDriveTextFile(accessToken, p.driveFileId, p.modifiedTime);
          return { page: p, body: stripYamlFrontmatter(loaded.content).slice(0, 4000) };
        })
      );

      const referenceBlock =
        refLoaded.length > 0
          ? refLoaded
              .map(
                ({ page, body }) =>
                  `### Página relacionada de referencia: [[${page.title}]]\n${body || '(Vacía)'}`
              )
              .join('\n\n')
          : '';

      const refactorDirective = [
        `HALLAZGO DE AUDITORÍA SEMÁNTICA (LINT): ${params.issueTitle}`,
        `DESCRIPCIÓN DEL PROBLEMA DETECTADO: ${params.issueDescription}`,
        params.customInstruction?.trim()
          ? `INSTRUCCIÓN EDITORIAL DEL USUARIO (PRIORIDAD ALTA): ${params.customInstruction.trim()}`
          : '',
        '',
        'DIRECTRIZ DE REFACTORIZACIÓN:',
        'Reorganiza, limpia y actualiza el contenido completo de la página destino para resolver este hallazgo de auditoría de forma coherente, preservando las fuentes y citas válidas y eliminando redundancias o afirmaciones desfasadas.',
        referenceBlock,
      ]
        .filter(Boolean)
        .join('\n');

      const payload: WikiMergeRequest = {
        targetTitle: params.targetPage.title,
        targetSlug: params.targetPage.slug,
        existingMarkdown: targetLoaded.content,
        incomingSourceTitle: `Auditoría IA (Salud y Lint): ${params.issueTitle}`,
        incomingOneLineSummary: params.issueDescription,
        incomingSectionMarkdown: refactorDirective,
        incomingTags: params.targetPage.tags,
        incomingEntities: params.targetPage.entities,
        incomingWikilinks: params.targetPage.wikilinks,
        schemaConfig: wikiIndex.schemaConfig,
      };

      const { res, data } = await fetchApiJsonWithRetry<WikiMergeResult & { error?: string }>(
        '/api/wiki/merge',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
        'Error generando la refactorización asistida de la página Wiki.'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Error generando la refactorización asistida.');
      }

      const targetTitleLower = params.targetPage.title.trim().toLowerCase();
      return {
        mergedBodyMarkdown: data.mergedMarkdown,
        changeSummary: data.changeSummary,
        oneLineSummary: data.oneLineSummary || params.targetPage.oneLineSummary,
        tags: (data.tags ?? params.targetPage.tags).filter((t) => t !== 'pendiente-desarrollo'),
        entities: data.entities ?? params.targetPage.entities,
        wikilinks: (data.wikilinks ?? params.targetPage.wikilinks).filter(
          (link) => link.trim() && link.trim().toLowerCase() !== targetTitleLower
        ),
        contradictions: data.contradictions ?? [],
        providerUsed: data.providerUsed,
      };
    },
    [accessToken, wikiIndex]
  );

  const handleExecuteWikiRefactor = useCallback(
    async (payload: WikiRefactorExecutePayload) => {
      if (!wikiIndex || !workspace || !accessToken) {
        throw new Error('La sesión de Google Drive no está inicializada.');
      }

      const { targetPage, finalMarkdownBody, oneLineSummary, tags, entities, wikilinks, issueTitle } =
        payload;
      const targetTitleLower = targetPage.title.trim().toLowerCase();

      const mergedTags = Array.from(new Set([...targetPage.tags, ...tags])).filter(
        (t) => t !== 'pendiente-desarrollo'
      );
      const mergedEntities = Array.from(new Set([...targetPage.entities, ...entities]));
      const bodyLinks = Array.from(finalMarkdownBody.matchAll(/\[\[([^\]]+)\]\]/g)).map((m) =>
        m[1].trim()
      );
      const mergedWikilinks = Array.from(
        new Set([...targetPage.wikilinks, ...wikilinks, ...bodyLinks])
      ).filter((link) => link.trim() && link.trim().toLowerCase() !== targetTitleLower);

      const finalMarkdown = renderConsciousMergedWikiPageMarkdown(
        finalMarkdownBody,
        targetPage.title,
        targetPage.domainNames,
        mergedTags,
        wikiIndex.schemaConfig.includeObsidianFrontmatter
      );

      const previousTarget = await readDriveTextFile(
        accessToken,
        targetPage.driveFileId,
        targetPage.modifiedTime
      );

      const saved = await upsertDriveTextFile(accessToken, {
        fileId: targetPage.driveFileId,
        name: `${targetPage.slug}.md`,
        parentId: workspace.wikiFolderId,
        content: finalMarkdown,
      });

      const nextPages = wikiIndex.wikiPages.map((p) =>
        p.id === targetPage.id
          ? {
              ...p,
              oneLineSummary: oneLineSummary.trim() || p.oneLineSummary,
              tags: mergedTags,
              entities: mergedEntities,
              wikilinks: mergedWikilinks,
              modifiedTime: saved.modifiedTime,
              updatedAt: new Date().toISOString(),
            }
          : p
      );

      await persistVaultMetadata({ ...wikiIndex, wikiPages: nextPages }, false, {
        operation: 'LINT_FIX',
        summary: `Refactorización IA en «${targetPage.title}»: ${issueTitle}`,
        targets: [targetPage.filePath],
      });

      const undoId = pushUndoSnapshot({
        label: `Refactorización de «${targetPage.title}»`,
        kind: 'refactor',
        fileBackups: [
          {
            fileId: targetPage.driveFileId,
            name: `${targetPage.slug}.md`,
            parentId: workspace.wikiFolderId,
            previousContent: previousTarget.content,
          },
        ],
        filesToTrashOnUndo: [],
        trashedFilesToRestore: [],
        previousIndex: wikiIndex,
      });

      setSelectedWikiItem({ docType: 'wiki', id: targetPage.id });
      showNotice('success', `Página «${targetPage.title}» refactorizada y guardada en Drive.`, undoId);
    },
    [wikiIndex, workspace, accessToken, persistVaultMetadata, pushUndoSnapshot, showNotice]
  );

  const handleArchiveAnswerToWiki = useCallback(
    async (payload: ArchiveQAToWikiPayload): Promise<string | null> => {
      if (!wikiIndex || !workspace || !accessToken) return null;

      const selectedDomain = wikiIndex.schemaConfig.domains.find((d) => d.id === payload.domainId);
      const cleanTitle = payload.title.trim() || 'Síntesis Q&A';

      if (payload.mode === 'merge' && payload.targetWikiPageId) {
        const targetPage = wikiIndex.wikiPages.find((p) => p.id === payload.targetWikiPageId);
        if (!targetPage) {
          throw new Error('No se encontró la página Wiki seleccionada para fusionar.');
        }

        const previousLoaded = await readDriveTextFile(
          accessToken,
          targetPage.driveFileId,
          targetPage.modifiedTime
        );

        const mergedDomainIds = Array.from(
          new Set([...targetPage.domainIds, ...(selectedDomain ? [selectedDomain.id] : [])])
        );
        const mergedDomainNames = Array.from(
          new Set([...targetPage.domainNames, ...(selectedDomain ? [selectedDomain.name] : [])])
        );

        let mergedTags = Array.from(new Set([...targetPage.tags, 'qa-archive']));
        let mergedEntities = [...targetPage.entities];
        let mergedLinks = Array.from(new Set([...targetPage.wikilinks, ...payload.wikilinks]));
        let mergedSummary = targetPage.oneLineSummary;
        let finalContent: string;

        try {
          const mergeResult = await runConsciousWikiMerge({
            existingPage: targetPage,
            incomingSourceTitle: `Consultor Q&A: ${cleanTitle}`,
            incomingOneLineSummary: payload.oneLineSummary,
            incomingSectionMarkdown: payload.markdownContent,
            incomingTags: mergedTags,
            incomingEntities: mergedEntities,
            incomingWikilinks: mergedLinks,
            schemaConfig: wikiIndex.schemaConfig,
          });
          mergedTags = Array.from(new Set([...mergedTags, ...mergeResult.tags]));
          mergedEntities = Array.from(new Set([...mergedEntities, ...mergeResult.entities]));
          mergedLinks = Array.from(new Set([...mergedLinks, ...mergeResult.wikilinks]));
          mergedSummary = mergeResult.oneLineSummary || mergedSummary;
          finalContent = renderConsciousMergedWikiPageMarkdown(
            mergeResult.mergedMarkdown,
            targetPage.title,
            mergedDomainNames,
            mergedTags,
            wikiIndex.schemaConfig.includeObsidianFrontmatter
          );
        } catch {
          finalContent = buildMergedWikiPageMarkdown(
            previousLoaded.content,
            targetPage.title,
            mergedSummary,
            mergedDomainNames,
            mergedTags,
            mergedLinks,
            payload.markdownContent,
            `Consultor Q&A: ${cleanTitle}`,
            wikiIndex.schemaConfig.includeObsidianFrontmatter
          );
        }

        const saved = await upsertDriveTextFile(accessToken, {
          fileId: targetPage.driveFileId,
          name: `${targetPage.slug}.md`,
          parentId: workspace.wikiFolderId,
          content: finalContent,
        });

        const updatedPage: WikiPage = {
          ...targetPage,
          domainIds: mergedDomainIds,
          domainNames: mergedDomainNames,
          oneLineSummary: mergedSummary,
          tags: mergedTags,
          entities: mergedEntities,
          wikilinks: mergedLinks,
          sourceIds: Array.from(new Set([...targetPage.sourceIds, ...payload.sourceIds])),
          modifiedTime: saved.modifiedTime,
          updatedAt: new Date().toISOString(),
        };

        await persistVaultMetadata(
          {
            ...wikiIndex,
            wikiPages: wikiIndex.wikiPages.map((p) => (p.id === updatedPage.id ? updatedPage : p)),
          },
          false,
          {
            operation: 'QA_ARCHIVE',
            summary: `Síntesis Q&A fusionada en «${updatedPage.title}»`,
            targets: [updatedPage.filePath],
          }
        );

        const undoId = pushUndoSnapshot({
          label: `Archivado Q&A en «${updatedPage.title}»`,
          kind: 'qa_archive',
          fileBackups: [
            {
              fileId: targetPage.driveFileId,
              name: `${targetPage.slug}.md`,
              parentId: workspace.wikiFolderId,
              previousContent: previousLoaded.content,
            },
          ],
          filesToTrashOnUndo: [],
          trashedFilesToRestore: [],
          previousIndex: wikiIndex,
        });
        showNotice('success', `Respuesta Q&A fusionada en "${updatedPage.title}".`, undoId);
        return updatedPage.id;
      }

      const baseSlug = slugifyText(cleanTitle) || `qa-${Date.now().toString().slice(-4)}`;
      const slugInUse = wikiIndex.wikiPages.some((p) => p.slug === baseSlug);
      const finalSlug = slugInUse ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
      const domainNames = selectedDomain ? [selectedDomain.name] : ['Transversal'];
      const domainIds = selectedDomain ? [selectedDomain.id] : [];

      const pageContent = buildMergedWikiPageMarkdown(
        null,
        cleanTitle,
        payload.oneLineSummary,
        domainNames,
        ['qa-archive'],
        payload.wikilinks,
        payload.markdownContent,
        'Consultor Q&A',
        wikiIndex.schemaConfig.includeObsidianFrontmatter
      );

      const savedFile = await upsertDriveTextFile(accessToken, {
        name: `${finalSlug}.md`,
        parentId: workspace.wikiFolderId,
        content: pageContent,
      });

      const newPage: WikiPage = {
        id: `wiki_${finalSlug}_${Date.now().toString().slice(-4)}`,
        slug: finalSlug,
        title: cleanTitle,
        domainIds,
        domainNames,
        oneLineSummary: payload.oneLineSummary,
        tags: ['qa-archive'],
        entities: [],
        wikilinks: payload.wikilinks,
        sourceIds: payload.sourceIds,
        driveFileId: savedFile.id,
        filePath: `wiki/${finalSlug}.md`,
        modifiedTime: savedFile.modifiedTime,
        updatedAt: new Date().toISOString(),
      };

      await persistVaultMetadata(
        {
          ...wikiIndex,
          wikiPages: [...wikiIndex.wikiPages, newPage],
        },
        false,
        {
          operation: 'QA_ARCHIVE',
          summary: `Respuesta Q&A archivada como «${cleanTitle}»`,
          targets: [newPage.filePath],
        }
      );

      const undoId = pushUndoSnapshot({
        label: `Archivado Q&A «${cleanTitle}»`,
        kind: 'qa_archive',
        fileBackups: [],
        filesToTrashOnUndo: [savedFile.id],
        trashedFilesToRestore: [],
        previousIndex: wikiIndex,
      });
      showNotice('success', `Respuesta Q&A archivada en ${newPage.filePath}.`, undoId);
      return newPage.id;
    },
    [
      wikiIndex,
      workspace,
      accessToken,
      runConsciousWikiMerge,
      persistVaultMetadata,
      pushUndoSnapshot,
      showNotice,
    ]
  );

  const handleOpenWikiByTitle = (title: string) => {
    if (!wikiIndex) return;
    const match = wikiIndex.wikiPages.find(
      (p) => p.title.toLowerCase() === title.trim().toLowerCase()
    );
    if (match) {
      setSelectedWikiItem({ docType: 'wiki', id: match.id });
      setActiveTab('wiki');
    } else {
      showNotice(
        'info',
        `El concepto «[[${title}]]» aún no tiene página propia en /wiki; puedes crearla desde Salud y Lint o al capturar otra fuente.`
      );
    }
  };

  const handleDetectClusters = async () => {
    if (!wikiIndex) return;
    const seedbedSources = wikiIndex.sources.filter((s) => s.triageStatus === 'seedbed');
    if (seedbedSources.length < 2) return;
    setIsDetectingClusters(true);
    try {
      const { res, data } = await fetchApiJsonWithRetry<{
        clusters?: ClusterProposal[];
        error?: string;
      }>(
        '/api/seedbed/clusters',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seedbedSources,
            schemaConfig: wikiIndex.schemaConfig,
          }),
        },
        'Error detectando clústeres.'
      );
      if (!res.ok) throw new Error(data.error || 'Error detectando clústeres.');
      setClusterProposals(data.clusters || []);
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudieron agrupar las fuentes del Semillero.'
      );
    } finally {
      setIsDetectingClusters(false);
    }
  };

  const promoteSourcesToDomain = (
    sourceIds: string[],
    targetDomain: DomainCategory,
    isNewDomain: boolean
  ) => {
    if (!wikiIndex) return;
    setConfirmModal({
      title: `Promover ${sourceIds.length} fuente(s) a «${targetDomain.name}»`,
      description:
        'Se actualizará la clasificación de las fuentes en index.json, INDEX.md y la taxonomía en SCHEMA.md.',
      affectedItems: [
        ...sourceIds.map((sid) => ({
          label: wikiIndex.sources.find((s) => s.id === sid)?.title ?? sid,
          detail: `→ ${targetDomain.name}`,
        })),
        { label: 'INDEX.md / index.json', detail: 'Actualizar catálogo' },
      ],
      confirmLabel: 'Promover y guardar en Drive',
      onConfirm: async () => {
        const nextDomains = isNewDomain
          ? [...wikiIndex.schemaConfig.domains, targetDomain]
          : wikiIndex.schemaConfig.domains;

        const nextSources: RawSource[] = wikiIndex.sources.map((s) =>
          sourceIds.includes(s.id)
            ? {
                ...s,
                triageStatus: 'assigned',
                domainId: targetDomain.id,
                domainName: targetDomain.name,
                decisionReason: `Promovida desde Semillero hacia "${targetDomain.name}".`,
              }
            : s
        );

        await persistVaultMetadata(
          {
            ...wikiIndex,
            sources: nextSources,
            schemaConfig: { ...wikiIndex.schemaConfig, domains: nextDomains },
          },
          isNewDomain,
          {
            operation: 'SEEDBED_PROMOTE',
            summary: `${sourceIds.length} fuente(s) promovidas al ámbito «${targetDomain.name}»`,
            targets: sourceIds.map((sid) => wikiIndex.sources.find((s) => s.id === sid)?.title ?? sid),
          }
        );
        setClusterProposals((prev) =>
          prev.filter((c) => !c.sourceIds.some((id) => sourceIds.includes(id)))
        );
        showNotice('success', `Fuentes promovidas al ámbito "${targetDomain.name}".`);
      },
    });
  };

  const handleAssignSeedbedSource = (source: RawSource, domainId: string) => {
    if (!wikiIndex) return;
    const domain = wikiIndex.schemaConfig.domains.find((d) => d.id === domainId);
    if (!domain) return;
    promoteSourcesToDomain([source.id], domain, false);
  };

  const handleCreateDomainAndAssign = (
    source: RawSource,
    newDomainName: string,
    description: string
  ) => {
    const newDom: DomainCategory = {
      id: `dom_${slugifyText(newDomainName)}_${Date.now().toString().slice(-4)}`,
      name: newDomainName,
      slug: slugifyText(newDomainName),
      description: description || `Fuentes sobre ${newDomainName}.`,
      keywords: source.tags,
      notebookName: `NotebookLM — ${newDomainName}`,
      createdAt: new Date().toISOString(),
    };
    promoteSourcesToDomain([source.id], newDom, true);
  };

  const handlePromoteClusterToNewDomain = (proposal: ClusterProposal) => {
    const newDom: DomainCategory = {
      id: `dom_${slugifyText(proposal.proposedDomainName)}_${Date.now().toString().slice(-4)}`,
      name: proposal.proposedDomainName,
      slug: slugifyText(proposal.proposedDomainName),
      description: proposal.description,
      keywords: proposal.keywords,
      notebookName: `NotebookLM — ${proposal.proposedDomainName}`,
      createdAt: new Date().toISOString(),
    };
    promoteSourcesToDomain(proposal.sourceIds, newDom, true);
  };

  const executeSyncNotebookDoc = async (domain: DomainCategory) => {
    if (!wikiIndex || !workspace || !accessToken) return;
    setIsSyncingDomainId(domain.id);
    try {
      const domainSources = wikiIndex.sources
        .filter((s) => s.triageStatus === 'assigned' && s.domainId === domain.id)
        .slice(0, wikiIndex.schemaConfig.maxSourcesPerNotebookDoc || 40);
      const domainWiki = wikiIndex.wikiPages.filter((w) => w.domainIds.includes(domain.id));

      const html = renderNotebookCategoryHtml(domain, domainSources, domainWiki);
      const savedDoc = await upsertCategoryGoogleDoc(accessToken, {
        existingDocId: domain.notebookDocId,
        title: domain.notebookName,
        parentId: workspace.notebooksFolderId,
        htmlContent: html,
      });

      const nextDomains = wikiIndex.schemaConfig.domains.map((d) =>
        d.id === domain.id
          ? {
              ...d,
              notebookDocId: savedDoc.id,
              notebookDocUpdatedAt: new Date().toISOString(),
            }
          : d
      );

      await persistVaultMetadata(
        {
          ...wikiIndex,
          schemaConfig: { ...wikiIndex.schemaConfig, domains: nextDomains },
        },
        true,
        {
          operation: 'SCHEMA_UPDATE',
          summary: `Exportación manual a Google Doc «${domain.notebookName}» (${domainSources.length} fuentes)`,
          targets: [domain.notebookName],
        }
      );
      showNotice(
        'success',
        `Google Doc "${domain.notebookName}" sincronizado en /notebooks-export/.`
      );
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'Error generando el Google Doc para NotebookLM.'
      );
    } finally {
      setIsSyncingDomainId(null);
    }
  };

  const handleRequestSyncNotebookDoc = (domain: DomainCategory) => {
    if (domain.notebookDocId) {
      setConfirmModal({
        title: `Actualizar Google Doc «${domain.notebookName}»`,
        description:
          'Este ámbito ya tiene un Google Doc generado en /notebooks-export/. Se sobrescribirá con las fuentes actuales para que NotebookLM sincronice las novedades.',
        affectedItems: [{ label: domain.notebookName, detail: 'Sobrescribir Google Doc' }],
        confirmLabel: 'Actualizar Google Doc',
        onConfirm: () => executeSyncNotebookDoc(domain),
      });
    } else {
      void executeSyncNotebookDoc(domain);
    }
  };

  const handleRequestSaveSchema = (nextSchema: SchemaConfig) => {
    if (!wikiIndex) return;
    setConfirmModal({
      title: 'Guardar reglas de SCHEMA.md en Google Drive',
      description:
        'Se actualizarán SCHEMA.md, INDEX.md e index.json en tu carpeta de Google Drive con la nueva taxonomía y parámetros de rigor.',
      affectedItems: [
        { label: 'SCHEMA.md', detail: 'Sobrescribir constitución' },
        { label: 'INDEX.md / index.json', detail: 'Actualizar catálogo' },
      ],
      confirmLabel: 'Guardar en Drive',
      onConfirm: async () => {
        setIsSavingSchema(true);
        try {
          await persistVaultMetadata({ ...wikiIndex, schemaConfig: nextSchema }, true, {
            operation: 'SCHEMA_UPDATE',
            summary: `Reglas de SCHEMA.md y taxonomía actualizadas (${nextSchema.domains.length} ámbitos)`,
            targets: ['SCHEMA.md'],
          });
          showNotice('success', 'SCHEMA.md y taxonomía guardados en Google Drive.');
        } finally {
          setIsSavingSchema(false);
        }
      },
    });
  };

  const openVaultSwitcher = () => {
    setSwitcherError(null);
    setSwitcherPendingInspection(null);
    setIsVaultSwitcherOpen(true);
    if (accessToken && user && recentVaults.length <= 1) {
      void refreshDiscoveredVaults(accessToken, user.uid);
    }
  };

  const finalizeInPlaceVaultSwitch = async (
    inspection: DirectoryInspectionResult,
    indexExisting: boolean
  ) => {
    if (!accessToken || !user) return;
    setIsSwitchingVaultInPlace(true);
    setSwitcherError(null);
    try {
      clearDriveContentCache();
      const result = await initializeOrHydrateVault(
        accessToken,
        inspection,
        user.email || 'usuario',
        indexExisting
      );
      setWorkspace(result.workspace);
      setWikiIndex(result.index);
      setIndexFileId(result.indexFileId);
      setSchemaFileId(result.schemaFileId);
      setIndexMdFileId(result.indexMdFileId);
      setSelectedWikiItem(null);
      setClusterProposals([]);
      setQueueItems([]);
      setUndoHistory([]);
      setNoticeBanner(null);
      setWikiAuditAlert(null);
      setRequestedLintNav(null);
      setSwitcherPendingInspection(null);
      setIsVaultSwitcherOpen(false);
      rememberConnectedWorkspace(user.uid, result.workspace);
      showNotice(
        'success',
        `Cambiaste a la bóveda "${result.workspace.parentFolderName}/${result.workspace.name}".`
      );
    } catch (err) {
      setSwitcherError(
        err instanceof Error ? err.message : 'No se pudo conectar la carpeta seleccionada.'
      );
    } finally {
      setIsSwitchingVaultInPlace(false);
    }
  };

  const handleInPlaceSelectKnownVault = async (entry: RecentVaultEntry) => {
    if (!accessToken) return;
    setIsSwitchingVaultInPlace(true);
    setSwitcherError(null);
    try {
      const inspection = await inspectKnownVaultFolder(accessToken, entry);
      if (inspection.status === 'has_unindexed_files') {
        setSwitcherPendingInspection(inspection);
        setIsSwitchingVaultInPlace(false);
      } else {
        await finalizeInPlaceVaultSwitch(inspection, false);
      }
    } catch (err) {
      setSwitcherError(
        err instanceof Error ? err.message : 'No se pudo abrir la bóveda seleccionada.'
      );
      setIsSwitchingVaultInPlace(false);
    }
  };

  const handleInPlaceInspectDirectory = async (parentId: string, parentName: string) => {
    if (!accessToken) return;
    setIsSwitchingVaultInPlace(true);
    setSwitcherError(null);
    try {
      const inspection = await inspectDirectoryForVault(accessToken, parentId, parentName);
      if (inspection.status === 'has_unindexed_files') {
        setSwitcherPendingInspection(inspection);
        setIsSwitchingVaultInPlace(false);
      } else {
        await finalizeInPlaceVaultSwitch(inspection, false);
      }
    } catch (err) {
      setSwitcherError(
        err instanceof Error ? err.message : 'No se pudo inspeccionar la carpeta seleccionada.'
      );
      setIsSwitchingVaultInPlace(false);
    }
  };

  const handleInPlaceOpenPicker = async () => {
    if (!accessToken) return;
    setSwitcherError(null);
    try {
      const picked = await openDriveFolderPicker(accessToken);
      if (picked) {
        await handleInPlaceInspectDirectory(picked.id, picked.name);
      }
    } catch (err) {
      setSwitcherError(
        err instanceof Error ? err.message : 'No se pudo abrir el selector de carpetas.'
      );
    }
  };

  const handleQuickSelectLlmProfile = (profileId: string) => {
    if (!wikiIndex) return;
    const chosenProfile = wikiIndex.schemaConfig.llmProfiles?.find((p) => p.id === profileId);
    const nextIndex: WikiIndex = {
      ...wikiIndex,
      schemaConfig: {
        ...wikiIndex.schemaConfig,
        activeLlmProfileId: profileId,
      },
    };
    setWikiIndex(nextIndex);
    void persistVaultMetadata(nextIndex, true, {
      operation: 'SCHEMA_UPDATE',
      summary: `Perfil LLM activo cambiado a «${chosenProfile?.name ?? profileId}»`,
      targets: ['SCHEMA.md'],
    }).catch(() => {
      // Non-fatal: already active in memory for immediate captures
    });
  };

  const seedbedCount = useMemo(
    () => wikiIndex?.sources.filter((s) => s.triageStatus === 'seedbed').length ?? 0,
    [wikiIndex]
  );

  // Onboarding / Auth Gate (still allow public /doc route directly!)
  if (!user || !accessToken || !workspace || !wikiIndex) {
    if (isDocRoute) {
      return (
        <DocumentationView
          standalone
          isAuthenticated={false}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          onExitDoc={exitStandaloneDoc}
        />
      );
    }

    if (!user && !hasConnectedBefore && !showDriveSetupFromLanding) {
      return (
        <LandingPageView
          isLoggingIn={isLoggingIn}
          errorMessage={setupError}
          isDarkMode={isDarkMode}
          onToggleDarkMode={toggleDarkMode}
          onGoogleLogin={() => void handleGoogleLogin()}
          onEnterDriveSetup={() => {
            setSetupError(null);
            setShowDriveSetupFromLanding(true);
          }}
          onOpenDoc={openStandaloneDoc}
        />
      );
    }

    return (
      <DriveSetupView
        user={user}
        hasToken={Boolean(accessToken)}
        isLoggingIn={isLoggingIn}
        isAutoReconnecting={isAutoReconnecting}
        autoReconnectTargetLabel={autoReconnectTargetLabel}
        isInspecting={isInspectingDrive}
        isInitializing={isInitializingVault}
        isDiscoveringVaults={isDiscoveringVaults}
        recentVaults={recentVaults}
        autoReconnectEnabled={autoReconnectEnabled}
        pendingInspection={pendingInspection}
        errorMessage={setupError}
        onGoogleLogin={() => void handleGoogleLogin()}
        onLogout={() => void handleLogout()}
        onCancelAutoReconnect={handleCancelAutoReconnect}
        onSelectRecentVault={(entry) => void handleConnectKnownVaultSetup(entry)}
        onRemoveRecentVault={handleRemoveRecentVaultEntry}
        onRefreshDiscovery={() => {
          if (accessToken && user) void refreshDiscoveredVaults(accessToken, user.uid);
        }}
        onToggleAutoReconnect={handleToggleAutoReconnect}
        onSelectRootFolder={() => void inspectAndConnectDirectory('root', 'Mi unidad')}
        onOpenFolderPicker={() => void handleOpenFolderPicker()}
        onConfirmInitialize={(indexExisting) => {
          if (pendingInspection) void finalizeVaultSetup(pendingInspection, indexExisting);
        }}
        onCancelInspection={() => setPendingInspection(null)}
        onOpenDoc={openStandaloneDoc}
        onBackToLanding={() => {
          setSetupError(null);
          setShowDriveSetupFromLanding(false);
        }}
      />
    );
  }

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: typeof Plus;
    badgeCount?: number;
  }> = [
    { id: 'capture', label: 'Captura rápida', icon: Plus },
    { id: 'exampleInbox', label: 'Bandeja de ejemplos', icon: Inbox },
    { id: 'wiki', label: 'Wiki y fuentes', icon: BookOpen },
    { id: 'graph', label: 'Mapa de conocimiento', icon: Network },
    { id: 'seedbed', label: 'Semillero', icon: Inbox, badgeCount: seedbedCount },
    { id: 'qa', label: 'Consultor Q&A', icon: MessageSquare },
    { id: 'notebooklm', label: 'NotebookLM', icon: FileSpreadsheet },
    { id: 'settings', label: 'Esquema y rigor', icon: Settings },
    { id: 'doc', label: 'Guía (/doc)', icon: HelpCircle },
  ];

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar (260px fixed) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <p className="text-base font-bold tracking-tight text-slate-950 dark:text-white">
            Synapse Wiki
          </p>
          <button
            type="button"
            onClick={openVaultSwitcher}
            title="Cambiar carpeta o ver bóvedas recientes"
            className="mt-1.5 flex w-full items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left font-mono-tabular text-[11px] text-slate-700 transition-colors hover:border-blue-600/50 hover:bg-white dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-blue-500/50 dark:hover:bg-slate-900"
          >
            <span className="truncate">
              {workspace.parentFolderName}/{workspace.name}
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => setIsCommandPaletteOpen(true)}
            className="flex h-9 w-full items-center justify-between border border-slate-200 bg-slate-50 px-3 text-xs text-slate-500 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              Buscar en Wiki...
            </span>
            <span className="font-mono-tabular text-[10px]">Ctrl+K</span>
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 px-3 py-1" aria-label="Navegación principal">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={`flex w-full items-center justify-between px-3 py-2.5 text-left text-sm transition-colors ${
                  isActive
                    ? 'bg-slate-100 font-semibold text-blue-700 dark:bg-slate-800 dark:text-blue-400'
                    : 'font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/50 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                  <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                    {item.badgeCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs dark:border-slate-800">
          <p className="truncate font-medium text-slate-800 dark:text-slate-200">
            {user.email}
          </p>
          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              onClick={toggleDarkMode}
              className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-white"
            >
              {isDarkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {isDarkMode ? 'Claro' : 'Oscuro'}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 text-slate-600 hover:text-red-700 dark:text-slate-400 dark:hover:text-red-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar (3 zones cleanly separated) */}
        <header className="flex h-14 items-center justify-between gap-4 sm:gap-8 border-b border-slate-200 bg-white px-3 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => setIsMobileNavOpen((v) => !v)}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center border border-slate-200 text-slate-700 lg:hidden dark:border-slate-700 dark:text-slate-300"
              aria-label="Abrir menú"
            >
              {isMobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <h1 className="truncate text-sm sm:text-base font-semibold text-slate-950 dark:text-white">
              {TAB_LABELS[activeTab]}
            </h1>
          </div>

          <div className="hidden items-center gap-3 text-xs text-slate-500 md:flex whitespace-nowrap shrink-0 dark:text-slate-400">
            <span className="font-mono-tabular">{wikiIndex.sources.length} fuentes</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{wikiIndex.wikiPages.length} páginas Wiki</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {wikiIndex.schemaConfig.domains.length} ámbitos
            </span>
          </div>

          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            {activeTab !== 'capture' ? (
              <button
                type="button"
                onClick={() => navigateTab('capture')}
                className="inline-flex h-10 items-center gap-1.5 bg-blue-700 px-3 sm:px-3.5 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Nueva captura</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsCommandPaletteOpen(true)}
                className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Explorar índice</span>
                <span className="sm:hidden">Buscar</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Drawer */}
        {isMobileNavOpen && (
          <div className="border-b border-slate-200 bg-white px-4 py-3 lg:hidden dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5 text-xs dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                  {workspace.parentFolderName}/{workspace.name}
                </p>
                <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
                  {wikiIndex.sources.length} fuentes · {wikiIndex.wikiPages.length} wiki · {wikiIndex.schemaConfig.domains.length} ámbitos
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileNavOpen(false);
                    openVaultSwitcher();
                  }}
                  className="inline-flex h-10 items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  Cambiar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileNavOpen(false);
                    setIsCommandPaletteOpen(true);
                  }}
                  className="inline-flex h-10 items-center gap-1.5 border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <Search className="h-3.5 w-3.5" />
                  Buscar
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    navigateTab(item.id);
                    setIsMobileNavOpen(false);
                  }}
                  className={`flex min-h-[44px] items-center justify-between px-3 py-2 text-left text-xs font-medium ${
                    activeTab === item.id
                      ? 'bg-slate-100 text-blue-700 dark:bg-slate-800 dark:text-blue-400'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                  {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                    <span className="ml-1.5 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                      {item.badgeCount}
                    </span>
                  )}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
              <button
                type="button"
                onClick={toggleDarkMode}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-slate-600 dark:text-slate-300"
              >
                {isDarkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                {isDarkMode ? 'Modo claro' : 'Modo oscuro'}
              </button>
              <span className="truncate px-2 text-[11px] text-slate-500 dark:text-slate-400">
                {user.email}
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-red-700 shrink-0 dark:text-red-400"
              >
                Cerrar sesión
              </button>
            </div>
          </div>
        )}

        {/* Transient Notice Banner */}
        {noticeBanner && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 border-b px-4 sm:px-6 py-2.5 text-xs ${
              noticeBanner.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                : noticeBanner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <span className="min-w-0 flex-1">{noticeBanner.text}</span>
            <div className="flex items-center gap-3 shrink-0">
              {noticeBanner.undoSnapshotId &&
                undoHistory.some((s) => s.id === noticeBanner.undoSnapshotId) && (
                  <button
                    type="button"
                    disabled={isUndoing}
                    onClick={() => void handleUndoSnapshot(noticeBanner.undoSnapshotId)}
                    className="inline-flex min-h-[32px] items-center gap-1 border border-current/30 bg-white/70 px-2.5 font-semibold hover:bg-white disabled:opacity-50 dark:bg-slate-950/40 dark:hover:bg-slate-950/70"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    <span>{isUndoing ? 'Deshaciendo...' : 'Deshacer'}</span>
                  </button>
                )}
              <button
                type="button"
                onClick={() => setNoticeBanner(null)}
                className="min-h-[32px] px-1 font-semibold underline shrink-0"
              >
                Cerrar
              </button>
            </div>
          </div>
        )}

        {/* Automatic Post-Change Wiki Audit Alert */}
        {wikiAuditAlert?.headline && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50/90 px-4 sm:px-6 py-2 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400" />
              <span className="min-w-0 truncate font-medium">{wikiAuditAlert.headline}</span>
              {wikiAuditAlert.changedPageFlaggedCount > 0 && (
                <span className="hidden sm:inline border border-amber-300 bg-white/80 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase tracking-wide text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  {wikiAuditAlert.changedPageFlaggedCount} en este cambio
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigateTab('wiki');
                  setRequestedLintNav({
                    subView: 'lint',
                    lintFilter: 'duplicates',
                    nonce: Date.now(),
                  });
                }}
                className="inline-flex min-h-[30px] items-center border border-amber-400 bg-white px-2.5 font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200 dark:hover:bg-amber-950/60"
              >
                Revisar en Salud y Lint →
              </button>
              <button
                type="button"
                onClick={() => setWikiAuditAlert(null)}
                className="min-h-[30px] px-1 font-semibold underline shrink-0"
              >
                Ignorar
              </button>
            </div>
          </div>
        )}

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-6xl min-w-0 flex-1 overflow-x-hidden p-3 sm:p-6">
          {activeTab === 'capture' && (
            <CaptureWorkspace
              index={wikiIndex}
              queueItems={queueItems}
              onChangeQueueItems={setQueueItems}
              isRunningBatch={isRunningBatch}
              isSaving={isSavingCapture}
              onRunBatchItems={(items, globalFocus, prof) =>
                void handleRunBatchItems(items, globalFocus, prof)
              }
              onRequestSaveReviews={handleRequestSaveReviews}
              onSelectLlmProfile={handleQuickSelectLlmProfile}
              onRecomputeWikiMerge={handleRecomputeWikiMerge}
            />
          )}

          {activeTab === 'exampleInbox' && (
            <div className="space-y-6">
              <CaptureInboxView accessToken={accessToken} onQueueCapture={(item) => {
                if (isRunningBatch || isSavingCapture || captureSaveInProgressRef.current || captureSaveAttemptedRef.current.has(item.id) || queueItemsRef.current.some((queued) => queued.captureInbox)) return false;
                queueItemsRef.current = [...queueItemsRef.current, item];
                setQueueItems(queueItemsRef.current);
                setActiveTab('capture');
                return true;
              }} />
              <ExampleInboxView />
            </div>
          )}

          {activeTab === 'wiki' && (
            <WikiExplorerView
              index={wikiIndex}
              selectedItem={selectedWikiItem}
              onSelectItem={setSelectedWikiItem}
              onLoadDocumentContent={handleLoadDocumentContent}
              onRequestSaveWikiEdit={handleRequestSaveWikiEdit}
              onRequestDeleteItem={handleRequestDeleteItem}
              onOpenWikiByTitle={handleOpenWikiByTitle}
              onCreateStubWikiPage={handleCreateStubWikiPage}
              onLoadVaultLog={handleLoadVaultLog}
              onPreviewWikiConsolidation={handlePreviewWikiConsolidation}
              onExecuteWikiConsolidation={handleExecuteWikiConsolidation}
              onPreviewWikiRefactor={handlePreviewWikiRefactor}
              onExecuteWikiRefactor={handleExecuteWikiRefactor}
              recentUndo={
                undoHistory[0] ? { id: undoHistory[0].id, label: undoHistory[0].label } : null
              }
              isUndoing={isUndoing}
              onUndoRecent={(id) => handleUndoSnapshot(id)}
              requestedLintNav={requestedLintNav}
            />
          )}

          {activeTab === 'graph' && (
            <KnowledgeGraphView
              index={wikiIndex}
              onOpenWikiPage={(pageId) => {
                setSelectedWikiItem({ docType: 'wiki', id: pageId });
                setActiveTab('wiki');
              }}
              onOpenSource={(sourceId) => {
                setSelectedWikiItem({ docType: 'source', id: sourceId });
                setActiveTab('wiki');
              }}
            />
          )}

          {activeTab === 'seedbed' && (
            <SeedbedView
              index={wikiIndex}
              isDetectingClusters={isDetectingClusters}
              clusterProposals={clusterProposals}
              onDetectClusters={() => void handleDetectClusters()}
              onAssignSeedbedSource={handleAssignSeedbedSource}
              onPromoteClusterToNewDomain={handlePromoteClusterToNewDomain}
              onCreateDomainAndAssign={handleCreateDomainAndAssign}
              onOpenSource={(sourceId) => {
                setSelectedWikiItem({ docType: 'source', id: sourceId });
                setActiveTab('wiki');
              }}
            />
          )}

          {activeTab === 'qa' && (
            <QAConsultantView
              index={wikiIndex}
              onLoadDocumentContent={handleLoadDocumentContent}
              onOpenWikiPage={(pageId) => {
                setSelectedWikiItem({ docType: 'wiki', id: pageId });
                setActiveTab('wiki');
              }}
              onOpenSource={(sourceId) => {
                setSelectedWikiItem({ docType: 'source', id: sourceId });
                setActiveTab('wiki');
              }}
              onArchiveAnswerToWiki={handleArchiveAnswerToWiki}
              lastUndoableArchive={(() => {
                const hit = undoHistory.find((s) => s.kind === 'qa_archive');
                return hit ? { id: hit.id, label: hit.label } : null;
              })()}
              isUndoing={isUndoing}
              onUndoArchive={(id) => handleUndoSnapshot(id)}
            />
          )}

          {activeTab === 'notebooklm' && (
            <NotebookBridgeView
              index={wikiIndex}
              isSyncingDomainId={isSyncingDomainId}
              onRequestSyncNotebookDoc={handleRequestSyncNotebookDoc}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              workspace={workspace}
              schemaConfig={wikiIndex.schemaConfig}
              providerStatus={providerStatus}
              isSavingSchema={isSavingSchema}
              onRequestSaveSchema={handleRequestSaveSchema}
              onSwitchWorkspaceDirectory={openVaultSwitcher}
            />
          )}

          {activeTab === 'doc' && (
            <DocumentationView
              isAuthenticated
              onNavigateTab={(target) => navigateTab(target)}
            />
          )}
        </main>
      </div>

      {/* In-workspace Vault Switcher Modal */}
      <VaultSwitcherModal
        isOpen={isVaultSwitcherOpen}
        currentWorkspace={workspace}
        recentVaults={recentVaults}
        autoReconnectEnabled={autoReconnectEnabled}
        pendingQueueCount={queueItems.length}
        isDiscovering={isDiscoveringVaults}
        isSwitching={isSwitchingVaultInPlace}
        pendingInspection={switcherPendingInspection}
        errorMessage={switcherError}
        onClose={() => {
          setIsVaultSwitcherOpen(false);
          setSwitcherPendingInspection(null);
          setSwitcherError(null);
        }}
        onSelectVault={(entry) => void handleInPlaceSelectKnownVault(entry)}
        onRemoveRecentVault={handleRemoveRecentVaultEntry}
        onRefreshDiscovery={() => {
          if (accessToken && user) void refreshDiscoveredVaults(accessToken, user.uid);
        }}
        onOpenFolderPicker={() => void handleInPlaceOpenPicker()}
        onSelectRootFolder={() => void handleInPlaceInspectDirectory('root', 'Mi unidad')}
        onConfirmInitialize={(indexExisting) => {
          if (switcherPendingInspection) {
            void finalizeInPlaceVaultSwitch(switcherPendingInspection, indexExisting);
          }
        }}
        onCancelInspection={() => setSwitcherPendingInspection(null)}
        onToggleAutoReconnect={handleToggleAutoReconnect}
      />

      {/* Command Palette */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        index={wikiIndex}
        onClose={() => setIsCommandPaletteOpen(false)}
        onOpenWikiPage={(pageId) => {
          setSelectedWikiItem({ docType: 'wiki', id: pageId });
          navigateTab('wiki');
        }}
        onOpenSource={(sourceId) => {
          setSelectedWikiItem({ docType: 'source', id: sourceId });
          navigateTab('wiki');
        }}
        onNavigateTab={(tab) => navigateTab(tab)}
      />

      {/* Explicit Confirmation Modal for Drive Overwrites / Mutations */}
      <ConfirmDriveActionModal
        isOpen={Boolean(confirmModal)}
        title={confirmModal?.title ?? ''}
        description={confirmModal?.description ?? ''}
        affectedItems={confirmModal?.affectedItems ?? []}
        confirmLabel={confirmModal?.confirmLabel ?? 'Confirmar'}
        isDestructive={confirmModal?.isDestructive}
        isSubmitting={isConfirmSubmitting}
        onCancel={() => {
          if (!isConfirmSubmitting) setConfirmModal(null);
        }}
        onConfirm={() => {
          if (!confirmModal) return;
          setIsConfirmSubmitting(true);
          confirmModal
            .onConfirm()
            .then(() => {
              setConfirmModal(null);
            })
            .catch((err) => {
              showNotice(
                'error',
                err instanceof Error ? err.message : 'Error ejecutando la acción en Google Drive.'
              );
              setConfirmModal(null);
            })
            .finally(() => {
              setIsConfirmSubmitting(false);
            });
        }}
      />
    </div>
  );
}

export default App;
