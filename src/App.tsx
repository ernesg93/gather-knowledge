import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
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
import { KnowledgeGraphView } from './components/KnowledgeGraphView.tsx';
import { LandingPageView } from './components/LandingPageView.tsx';
import { NotebookBridgeView } from './components/NotebookBridgeView.tsx';
import { QAConsultantView } from './components/QAConsultantView.tsx';
import { SeedbedView } from './components/SeedbedView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { VaultSwitcherModal } from './components/VaultSwitcherModal.tsx';
import { type SelectedWikiItem, WikiExplorerView } from './components/WikiExplorerView.tsx';
import { getAccessToken, googleSignIn, initAuth, logout } from './services/firebaseAuth.ts';
import {
  clearDriveContentCache,
  deleteDriveFile,
  discoverExistingVaultsInDrive,
  type DirectoryInspectionResult,
  initializeOrHydrateVault,
  inspectDirectoryForVault,
  inspectKnownVaultFolder,
  openDriveFolderPicker,
  readDriveTextFile,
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
  renderIndexMarkdown,
  renderNotebookCategoryHtml,
  renderSchemaMarkdown,
  renderSourceMarkdown,
  slugifyText,
} from './services/markdownUtils.ts';
import type {
  AnalysisProfile,
  AnalyzeRequest,
  AnalyzeResult,
  AnalyzeUploadPayload,
  ClusterProposal,
  DomainCategory,
  ProviderStatusInfo,
  RawSource,
  RecentVaultEntry,
  SchemaConfig,
  WikiIndex,
  WikiPage,
  WorkspaceRef,
} from './types.ts';

type ActiveTab =
  | 'capture'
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
  wiki: 'Explorador Wiki',
  graph: 'Mapa de Conocimiento',
  seedbed: 'Semillero',
  qa: 'Consultor Q&A',
  notebooklm: 'Puente NotebookLM',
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
  const [noticeBanner, setNoticeBanner] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);

  // Fetch server LLM provider status
  useEffect(() => {
    fetch('/api/provider-status')
      .then((res) => (res.ok ? res.json() : null))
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

  const showNotice = useCallback((type: 'success' | 'info' | 'error', text: string) => {
    setNoticeBanner({ type, text });
  }, []);

  useEffect(() => {
    if (!noticeBanner || noticeBanner.type === 'error') return;
    const timer = window.setTimeout(() => {
      setNoticeBanner(null);
    }, 7000);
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
    async (nextIndex: WikiIndex, updateSchemaFile = false) => {
      if (!accessToken || !workspace || !indexFileId || !indexMdFileId) {
        throw new Error('La sesión de Google Drive no está inicializada.');
      }

      const stampedIndex: WikiIndex = {
        ...nextIndex,
        updatedAt: new Date().toISOString(),
      };

      const savedIndex = await upsertDriveTextFile(accessToken, {
        fileId: indexFileId,
        name: 'index.json',
        parentId: workspace.rootFolderId,
        content: JSON.stringify(stampedIndex, null, 2),
        mimeType: 'application/json',
      });
      setIndexFileId(savedIndex.id);

      const savedIndexMd = await upsertDriveTextFile(accessToken, {
        fileId: indexMdFileId,
        name: 'INDEX.md',
        parentId: workspace.rootFolderId,
        content: renderIndexMarkdown(stampedIndex),
      });
      setIndexMdFileId(savedIndexMd.id);

      if (updateSchemaFile && schemaFileId) {
        const savedSchema = await upsertDriveTextFile(accessToken, {
          fileId: schemaFileId,
          name: 'SCHEMA.md',
          parentId: workspace.rootFolderId,
          content: renderSchemaMarkdown(stampedIndex.schemaConfig),
        });
        setSchemaFileId(savedSchema.id);
      }

      setWikiIndex(stampedIndex);
      return stampedIndex;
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
          const requestBody: AnalyzeRequest = {
            inputType: snapshotItem.inputType,
            url: snapshotItem.url,
            file: snapshotItem.filePayload,
            focusPrompt: effectiveFocus || undefined,
            manualTranscript: snapshotItem.manualTranscript.trim() || undefined,
            schemaConfig: { ...latestIndex.schemaConfig, analysisProfile: profile },
            existingWikiSummaries: latestIndex.wikiPages.slice(0, 60).map((w) => ({
              slug: w.slug,
              title: w.title,
              domainNames: w.domainNames,
              oneLineSummary: w.oneLineSummary,
            })),
            seedbedCount: latestIndex.sources.filter((s) => s.triageStatus === 'seedbed').length,
          };

          const res = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
          });
          const data = await res.json();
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

          setQueueItems((prev) =>
            prev.map((q) =>
              q.id === itemId
                ? { ...q, status: 'ready', errorMessage: undefined, review }
                : q
            )
          );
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

  const executeSavePendingReviews = async (reviewsToSave: PendingReviewItem[]) => {
    if (reviewsToSave.length === 0 || !wikiIndex || !workspace || !accessToken || !user) return;
    setIsSavingCapture(true);

    let workingSchema = { ...wikiIndex.schemaConfig, domains: [...wikiIndex.schemaConfig.domains] };
    let workingSources = [...wikiIndex.sources];
    let workingWikiPages = [...wikiIndex.wikiPages];
    let anySchemaChanged = false;
    const savedTempIds: string[] = [];
    let lastSavedLabel = '';
    let lastSavedStatus: 'assigned' | 'seedbed' = 'assigned';
    let lastSavedDomain: string | null = null;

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

        const finalizedSource: RawSource = {
          ...tempSource,
          sourceMarkdownFileId: savedSourceMd.id,
          sourceMarkdownModifiedTime: savedSourceMd.modifiedTime,
        };

        // 3. Create or merge /wiki/*.md pages
        for (const draft of item.analysis.wikiUpdates) {
          const cleanSlug = slugifyText(draft.slug || draft.title);
          const existingIdx = workingWikiPages.findIndex(
            (p) => p.slug === cleanSlug || p.title.toLowerCase() === draft.title.toLowerCase()
          );
          const existingPage = existingIdx >= 0 ? workingWikiPages[existingIdx] : null;

          let existingContent: string | null = null;
          if (existingPage) {
            const loaded = await readDriveTextFile(
              accessToken,
              existingPage.driveFileId,
              existingPage.modifiedTime
            );
            existingContent = loaded.content;
          }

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

          const mergedTags = Array.from(
            new Set([...(existingPage?.tags ?? []), ...draft.tags, ...item.editedTags])
          );

          const mergedLinks = Array.from(
            new Set([
              ...(existingPage?.wikilinks ?? []),
              ...draft.wikilinks,
              ...item.editedWikilinks,
            ])
          );

          const mergedContent = buildMergedWikiPageMarkdown(
            existingContent,
            existingPage?.title ?? draft.title,
            existingPage?.oneLineSummary ?? draft.oneLineSummary,
            mergedDomains,
            mergedTags,
            mergedLinks,
            draft.markdownSectionToAppend || draft.fullDraftMarkdown,
            finalizedSource.title,
            workingSchema.includeObsidianFrontmatter
          );

          const savedWikiFile = await upsertDriveTextFile(accessToken, {
            fileId: existingPage?.driveFileId,
            name: `${existingPage?.slug ?? cleanSlug}.md`,
            parentId: workspace.wikiFolderId,
            content: mergedContent,
          });

          const nextWikiRecord: WikiPage = {
            id: existingPage?.id ?? `wiki_${cleanSlug}_${Date.now().toString().slice(-4)}`,
            slug: existingPage?.slug ?? cleanSlug,
            title: existingPage?.title ?? draft.title,
            domainIds: mergedDomainIds,
            domainNames: mergedDomains,
            oneLineSummary: existingPage?.oneLineSummary ?? draft.oneLineSummary,
            tags: mergedTags,
            entities: Array.from(new Set([...(existingPage?.entities ?? []), ...draft.entities])),
            wikilinks: mergedLinks,
            sourceIds: Array.from(new Set([...(existingPage?.sourceIds ?? []), finalizedSource.id])),
            driveFileId: savedWikiFile.id,
            filePath: `wiki/${existingPage?.slug ?? cleanSlug}.md`,
            modifiedTime: savedWikiFile.modifiedTime,
            updatedAt: new Date().toISOString(),
          };

          if (existingIdx >= 0) {
            workingWikiPages[existingIdx] = nextWikiRecord;
          } else {
            workingWikiPages.push(nextWikiRecord);
          }
        }

        workingSources = [finalizedSource, ...workingSources];
        savedTempIds.push(item.tempId);
        lastSavedLabel = finalizedSource.title;
        lastSavedStatus = triageStatus;
        lastSavedDomain = domainName;
      }
    } catch (err) {
      showNotice(
        'error',
        err instanceof Error ? err.message : 'No se pudo guardar la captura en Google Drive.'
      );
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
            anySchemaChanged
          );
          const savedSet = new Set(savedTempIds);
          setQueueItems((prev) => prev.filter((q) => !savedSet.has(q.id)));

          if (savedTempIds.length === 1) {
            showNotice(
              'success',
              lastSavedStatus === 'seedbed'
                ? `Fuente "${lastSavedLabel}" guardada en Semillero (/sources/semillero) y compilada en Drive.`
                : `Fuente "${lastSavedLabel}" guardada en "${lastSavedDomain}" y enlazada en tu Wiki.`
            );
          } else {
            showNotice(
              'success',
              `${savedTempIds.length} fuentes guardadas y compiladas en Google Drive.`
            );
          }
        } catch (persistErr) {
          showNotice(
            'error',
            persistErr instanceof Error
              ? persistErr.message
              : 'Se guardaron archivos pero falló la actualización de index.json.'
          );
        }
      }
      setIsSavingCapture(false);
    }
  };

  const handleRequestSaveReviews = (reviews: PendingReviewItem[]) => {
    if (reviews.length === 0 || !wikiIndex) return;

    const existingWikiMap = new Map<string, string>();
    for (const rev of reviews) {
      for (const wu of rev.analysis.wikiUpdates) {
        const cleanSlug = slugifyText(wu.slug || wu.title);
        const match = wikiIndex.wikiPages.find(
          (p) => p.slug === cleanSlug || p.title.toLowerCase() === wu.title.toLowerCase()
        );
        if (match) {
          existingWikiMap.set(`wiki/${match.slug}.md`, 'Se añadirá nueva sección');
        }
      }
    }

    if (existingWikiMap.size > 0) {
      const affectedItems: ConfirmActionItem[] = [
        ...Array.from(existingWikiMap.entries()).map(([label, detail]) => ({ label, detail })),
        { label: 'INDEX.md / index.json', detail: 'Actualizar catálogo' },
      ];
      setConfirmModal({
        title:
          reviews.length > 1
            ? `Guardar lote (${reviews.length} fuentes) y actualizar Wiki`
            : 'Actualizar páginas existentes en tu Wiki',
        description:
          'Esta operación enriquecerá páginas Markdown que ya existen en Google Drive e indexará las nuevas fuentes en INDEX.md e index.json.',
        affectedItems,
        confirmLabel:
          reviews.length > 1
            ? `Confirmar lote (${reviews.length})`
            : 'Confirmar actualización en Drive',
        onConfirm: () => executeSavePendingReviews(reviews),
      });
    } else {
      void executeSavePendingReviews(reviews);
    }
  };

  const handleRequestSaveWikiEdit = (page: WikiPage, newContent: string) => {
    if (!wikiIndex || !workspace || !accessToken) return;
    setConfirmModal({
      title: `Guardar cambios en «${page.title}»`,
      description:
        'Se sobrescribirá el contenido de este archivo Markdown en tu carpeta /wiki de Google Drive.',
      affectedItems: [{ label: page.filePath, detail: 'Sobrescribir Markdown' }],
      confirmLabel: 'Guardar cambios en Drive',
      onConfirm: async () => {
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
        await persistVaultMetadata({ ...wikiIndex, wikiPages: nextPages });
        showNotice('success', `Página "${page.title}" actualizada en Google Drive.`);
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
      title: `Eliminar «${item.title}» de Google Drive`,
      description:
        'Esta acción eliminará el archivo Markdown de tu carpeta de Drive y lo retirará de INDEX.md e index.json.',
      affectedItems: [
        { label: item.title, detail: item.docType === 'wiki' ? 'Página Wiki' : 'Ficha de fuente' },
        { label: 'INDEX.md / index.json', detail: 'Eliminar referencia' },
      ],
      confirmLabel: 'Eliminar permanentemente',
      isDestructive: true,
      onConfirm: async () => {
        await deleteDriveFile(accessToken, item.driveFileId);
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
        await persistVaultMetadata(nextIndex);
        setSelectedWikiItem(null);
        showNotice('info', `"${item.title}" eliminado de Google Drive.`);
      },
    });
  };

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
        `El concepto «[[${title}]]» aún no tiene página propia en /wiki; se creará al capturar otra fuente relacionada.`
      );
    }
  };

  const handleDetectClusters = async () => {
    if (!wikiIndex) return;
    const seedbedSources = wikiIndex.sources.filter((s) => s.triageStatus === 'seedbed');
    if (seedbedSources.length < 2) return;
    setIsDetectingClusters(true);
    try {
      const res = await fetch('/api/seedbed/clusters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seedbedSources,
          schemaConfig: wikiIndex.schemaConfig,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error detectando clústeres.');
      setClusterProposals((data.clusters as ClusterProposal[]) || []);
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
          isNewDomain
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
        true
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
          await persistVaultMetadata({ ...wikiIndex, schemaConfig: nextSchema }, true);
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
    const nextIndex: WikiIndex = {
      ...wikiIndex,
      schemaConfig: {
        ...wikiIndex.schemaConfig,
        activeLlmProfileId: profileId,
      },
    };
    setWikiIndex(nextIndex);
    void persistVaultMetadata(nextIndex, true).catch(() => {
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
            className={`flex items-center justify-between gap-4 border-b px-4 sm:px-6 py-2.5 text-xs ${
              noticeBanner.type === 'error'
                ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                : noticeBanner.type === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <span>{noticeBanner.text}</span>
            <button
              type="button"
              onClick={() => setNoticeBanner(null)}
              className="min-h-[32px] px-1 font-semibold underline shrink-0"
            >
              Cerrar
            </button>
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
            />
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
