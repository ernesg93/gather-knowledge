import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  GitMerge,
  History,
  Info,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  computeBacklinksForPage,
  fetchApiJsonWithRetry,
  getActiveLLMProfile,
  parseVaultLogEntries,
} from '../services/markdownUtils.ts';
import { runSimpleWikiChangeAudit, runStructuralWikiLint } from '../services/wikiLint.ts';
import type {
  RawSource,
  SemanticLintResponse,
  VaultLogOperation,
  WikiAuditFlag,
  WikiIndex,
  WikiLintIssue,
  WikiMergeContradiction,
  WikiPage,
} from '../types.ts';
import { MarkdownView } from './MarkdownView.tsx';

export type SelectedWikiItem =
  | { docType: 'wiki'; id: string }
  | { docType: 'source'; id: string }
  | null;

type WikiSubView = 'explorer' | 'lint' | 'log';

export interface WikiConsolidationPreview {
  mergedBodyMarkdown: string;
  changeSummary: string;
  oneLineSummary: string;
  tags: string[];
  entities: string[];
  wikilinks: string[];
  contradictions: WikiMergeContradiction[];
  providerUsed: string;
}

export interface WikiConsolidationExecutePayload {
  targetPage: WikiPage;
  absorbPages: WikiPage[];
  finalMarkdownBody: string;
  oneLineSummary: string;
  tags: string[];
  entities: string[];
  wikilinks: string[];
  rewriteBacklinks: boolean;
  issueTitle?: string;
}

export interface WikiRefactorExecutePayload {
  targetPage: WikiPage;
  finalMarkdownBody: string;
  oneLineSummary: string;
  tags: string[];
  entities: string[];
  wikilinks: string[];
  issueTitle: string;
}

interface WikiExplorerViewProps {
  index: WikiIndex;
  selectedItem: SelectedWikiItem;
  onSelectItem: (item: SelectedWikiItem) => void;
  onLoadDocumentContent: (
    fileId: string,
    knownModifiedTime?: string
  ) => Promise<{ content: string; modifiedTime: string }>;
  onRequestSaveWikiEdit: (page: WikiPage, newContent: string) => void;
  onRequestDeleteItem: (item: {
    docType: 'wiki' | 'source';
    id: string;
    title: string;
    driveFileId: string;
  }) => void;
  onOpenWikiByTitle: (title: string) => void;
  onCreateStubWikiPage: (
    title: string,
    referencingTitles: string[],
    relatedWikiIds: string[],
    relatedSourceIds: string[]
  ) => Promise<void>;
  onLoadVaultLog: () => Promise<string>;
  onPreviewWikiConsolidation: (params: {
    targetPage: WikiPage;
    absorbPages: WikiPage[];
    useAi: boolean;
  }) => Promise<WikiConsolidationPreview>;
  onExecuteWikiConsolidation: (payload: WikiConsolidationExecutePayload) => Promise<void>;
  onPreviewWikiRefactor: (params: {
    targetPage: WikiPage;
    referencePages: WikiPage[];
    issueTitle: string;
    issueDescription: string;
    customInstruction?: string;
  }) => Promise<WikiConsolidationPreview>;
  onExecuteWikiRefactor: (payload: WikiRefactorExecutePayload) => Promise<void>;
  recentUndo?: { id: string; label: string } | null;
  isUndoing?: boolean;
  onUndoRecent?: (snapshotId: string) => Promise<void>;
  requestedLintNav?: {
    subView: WikiSubView;
    lintFilter?: 'all' | 'broken_wikilink' | 'orphan_page' | 'duplicates' | 'semantic';
    nonce: number;
  } | null;
}

const LOG_OP_LABELS: Record<VaultLogOperation, string> = {
  INGEST: 'INGESTA',
  SEEDBED_PROMOTE: 'PROMOCIÓN',
  WIKI_EDIT: 'EDICIÓN',
  QA_ARCHIVE: 'ARCHIVO Q&A',
  LINT_FIX: 'LINT FIX',
  DELETE: 'PAPELERA',
  SCHEMA_UPDATE: 'ESQUEMA',
  UNDO: 'DESHACER',
};

export function WikiExplorerView({
  index,
  selectedItem,
  onSelectItem,
  onLoadDocumentContent,
  onRequestSaveWikiEdit,
  onRequestDeleteItem,
  onOpenWikiByTitle,
  onCreateStubWikiPage,
  onLoadVaultLog,
  onPreviewWikiConsolidation,
  onExecuteWikiConsolidation,
  onPreviewWikiRefactor,
  onExecuteWikiRefactor,
  recentUndo,
  isUndoing = false,
  onUndoRecent,
  requestedLintNav,
}: WikiExplorerViewProps) {
  const [subView, setSubView] = useState<WikiSubView>('explorer');

  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [listMode, setListMode] = useState<'all' | 'wiki' | 'sources'>('all');
  const [loadedMarkdown, setLoadedMarkdown] = useState<string>('');
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftMarkdown, setDraftMarkdown] = useState('');

  // Lint state
  const [lintFilter, setLintFilter] = useState<
    'all' | 'broken_wikilink' | 'orphan_page' | 'duplicates' | 'semantic'
  >('all');
  const [dismissedLintIds, setDismissedLintIds] = useState<Set<string>>(new Set());
  const [creatingStubKey, setCreatingStubKey] = useState<string | null>(null);
  const [lintDomainScope, setLintDomainScope] = useState<string>('all');
  const [isRunningSemanticLint, setIsRunningSemanticLint] = useState(false);
  const [semanticLintResult, setSemanticLintResult] = useState<SemanticLintResponse | null>(null);
  const [semanticLintError, setSemanticLintError] = useState<string | null>(null);

  // Automated consolidation modal state
  const [consolidationModal, setConsolidationModal] = useState<{
    issue?: WikiLintIssue;
    candidateIds: string[];
    targetId: string;
    absorbIds: string[];
    rewriteBacklinks: boolean;
    isPreviewLoading: boolean;
    previewError: string | null;
    preview: WikiConsolidationPreview | null;
    editedBodyMarkdown: string;
    showRawPreviewEditor: boolean;
    isExecuting: boolean;
    executeError: string | null;
  } | null>(null);
  const [extraMergeCandidateId, setExtraMergeCandidateId] = useState('');

  // Automated AI refactor / contradiction fix modal state
  const [refactorModal, setRefactorModal] = useState<{
    issue: WikiLintIssue;
    affectedIds: string[];
    targetId: string;
    customInstruction: string;
    isPreviewLoading: boolean;
    previewError: string | null;
    preview: WikiConsolidationPreview | null;
    editedBodyMarkdown: string;
    showRawPreviewEditor: boolean;
    isExecuting: boolean;
    executeError: string | null;
  } | null>(null);

  // Log viewer state
  const [logMarkdown, setLogMarkdown] = useState<string>('');
  const [isLoadingLog, setIsLoadingLog] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const [logOpFilter, setLogOpFilter] = useState<'all' | VaultLogOperation>('all');
  const [showRawLog, setShowRawLog] = useState(false);

  const selectedWikiPage = useMemo(
    () =>
      selectedItem?.docType === 'wiki'
        ? index.wikiPages.find((p) => p.id === selectedItem.id) ?? null
        : null,
    [index.wikiPages, selectedItem]
  );

  const selectedSource = useMemo(
    () =>
      selectedItem?.docType === 'source'
        ? index.sources.find((s) => s.id === selectedItem.id) ?? null
        : null,
    [index.sources, selectedItem]
  );

  useEffect(() => {
    setIsEditing(false);
    setDocError(null);
    const fileId = selectedWikiPage?.driveFileId ?? selectedSource?.sourceMarkdownFileId;
    const modTime = selectedWikiPage?.modifiedTime ?? selectedSource?.sourceMarkdownModifiedTime;

    if (!fileId) {
      setLoadedMarkdown('');
      return;
    }

    let cancelled = false;
    setIsLoadingDoc(true);
    onLoadDocumentContent(fileId, modTime)
      .then((res) => {
        if (cancelled) return;
        setLoadedMarkdown(res.content);
        setDraftMarkdown(res.content);
      })
      .catch((err) => {
        if (cancelled) return;
        setDocError(
          err instanceof Error ? err.message : 'No se pudo cargar el archivo desde Drive.'
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDoc(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedWikiPage, selectedSource, onLoadDocumentContent]);

  const loadLogContent = async () => {
    setIsLoadingLog(true);
    setLogError(null);
    try {
      const content = await onLoadVaultLog();
      setLogMarkdown(content);
    } catch (err) {
      setLogError(err instanceof Error ? err.message : 'No se pudo cargar log.md desde Drive.');
    } finally {
      setIsLoadingLog(false);
    }
  };

  useEffect(() => {
    if (subView === 'log') {
      void loadLogContent();
    }
  }, [subView, index.updatedAt]);

  useEffect(() => {
    if (!requestedLintNav) return;
    setSubView(requestedLintNav.subView);
    if (requestedLintNav.lintFilter) {
      setLintFilter(requestedLintNav.lintFilter);
    }
  }, [requestedLintNav]);

  const structuralIssues = useMemo(() => runStructuralWikiLint(index), [index]);
  const auditSummary = useMemo(() => runSimpleWikiChangeAudit(index), [index]);

  const getFlagsForPage = (page: WikiPage): WikiAuditFlag[] =>
    Array.from(new Set([...(page.auditFlags ?? []), ...(auditSummary.flaggedMap[page.id] ?? [])]));

  const allLintIssues = useMemo(() => {
    const merged = [...(semanticLintResult?.issues ?? []), ...structuralIssues];
    return merged.filter((it) => !dismissedLintIds.has(it.id));
  }, [semanticLintResult, structuralIssues, dismissedLintIds]);

  const filteredLintIssues = useMemo(() => {
    return allLintIssues.filter((issue) => {
      if (lintFilter === 'all') return true;
      if (lintFilter === 'broken_wikilink') return issue.kind === 'broken_wikilink';
      if (lintFilter === 'orphan_page') {
        return issue.kind === 'orphan_page' || issue.kind === 'unlinked_source';
      }
      if (lintFilter === 'duplicates') {
        return (
          issue.kind === 'stub_page' ||
          issue.kind === 'similar_titles' ||
          issue.kind === 'similar_tags'
        );
      }
      return issue.sourceType === 'semantic';
    });
  }, [allLintIssues, lintFilter]);

  const lintMetrics = useMemo(() => {
    const broken = allLintIssues.filter((i) => i.kind === 'broken_wikilink').length;
    const orphans = allLintIssues.filter(
      (i) => i.kind === 'orphan_page' || i.kind === 'unlinked_source'
    ).length;
    const duplicates = allLintIssues.filter(
      (i) =>
        i.kind === 'stub_page' ||
        i.kind === 'similar_titles' ||
        i.kind === 'similar_tags'
    ).length;
    const semantic = allLintIssues.filter((i) => i.sourceType === 'semantic').length;
    return { total: allLintIssues.length, broken, orphans, duplicates, semantic };
  }, [allLintIssues]);

  const parsedLogEntries = useMemo(() => parseVaultLogEntries(logMarkdown), [logMarkdown]);

  const filteredLogEntries = useMemo(() => {
    if (logOpFilter === 'all') return parsedLogEntries;
    return parsedLogEntries.filter((e) => e.operation === logOpFilter);
  }, [parsedLogEntries, logOpFilter]);

  const handleRunSemanticLint = async () => {
    if (index.wikiPages.length === 0) return;
    setIsRunningSemanticLint(true);
    setSemanticLintError(null);
    try {
      const candidatePages = index.wikiPages
        .filter((p) => lintDomainScope === 'all' || p.domainIds.includes(lintDomainScope))
        .slice(0, 10);

      if (candidatePages.length === 0) {
        setSemanticLintError('No hay páginas Wiki en ese ámbito para auditar.');
        return;
      }

      const loadedPages = await Promise.all(
        candidatePages.map(async (p) => {
          const loaded = await onLoadDocumentContent(p.driveFileId, p.modifiedTime);
          return {
            id: p.id,
            title: p.title,
            domainNames: p.domainNames,
            markdown: loaded.content,
          };
        })
      );

      const activeProfile = getActiveLLMProfile(index.schemaConfig);
      const { res, data } = await fetchApiJsonWithRetry<SemanticLintResponse & { error?: string }>(
        '/api/wiki/lint',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pages: loadedPages,
            language: index.schemaConfig.outputLanguage,
            activeProfile,
            llmPreferences: index.schemaConfig.llmPreferences,
          }),
        },
        'Error ejecutando la auditoría semántica.'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Error ejecutando la auditoría semántica.');
      }
      setSemanticLintResult(data as SemanticLintResponse);
    } catch (err) {
      setSemanticLintError(
        err instanceof Error ? err.message : 'Error ejecutando la auditoría semántica.'
      );
    } finally {
      setIsRunningSemanticLint(false);
    }
  };

  const pickBestCanonicalPageId = (pages: WikiPage[]): string => {
    if (pages.length === 0) return '';
    let best = pages[0];
    let bestScore = -1;
    for (const p of pages) {
      const isStub =
        p.tags.includes('pendiente-desarrollo') ||
        p.oneLineSummary.startsWith('Página puente creada');
      const score =
        (isStub ? 0 : 100) +
        p.sourceIds.length * 15 +
        Math.min(30, Math.floor(p.oneLineSummary.length / 8)) +
        p.wikilinks.length * 3;
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    return best.id;
  };

  const runConsolidationPreview = async (
    targetId: string,
    absorbIds: string[],
    useAi: boolean
  ) => {
    const targetPage = index.wikiPages.find((p) => p.id === targetId);
    const absorbPages = index.wikiPages.filter((p) => absorbIds.includes(p.id) && p.id !== targetId);
    if (!targetPage || absorbPages.length === 0) return;

    setConsolidationModal((prev) =>
      prev
        ? {
            ...prev,
            isPreviewLoading: true,
            previewError: null,
            executeError: null,
          }
        : prev
    );

    try {
      const preview = await onPreviewWikiConsolidation({
        targetPage,
        absorbPages,
        useAi,
      });
      setConsolidationModal((prev) =>
        prev
          ? {
              ...prev,
              isPreviewLoading: false,
              previewError: null,
              preview,
              editedBodyMarkdown: preview.mergedBodyMarkdown,
              showRawPreviewEditor: false,
            }
          : prev
      );
    } catch (err) {
      setConsolidationModal((prev) =>
        prev
          ? {
              ...prev,
              isPreviewLoading: false,
              previewError:
                err instanceof Error
                  ? err.message
                  : 'No se pudo generar la vista previa de consolidación.',
            }
          : prev
      );
    }
  };

  const openConsolidationModal = (params: { issue?: WikiLintIssue; initialPages: WikiPage[] }) => {
    const uniquePages = Array.from(
      new Map(params.initialPages.map((p) => [p.id, p])).values()
    );
    if (uniquePages.length === 0) return;

    const targetId =
      params.issue === undefined
        ? uniquePages[0].id
        : pickBestCanonicalPageId(uniquePages);
    const absorbIds = uniquePages.filter((p) => p.id !== targetId).map((p) => p.id);

    setExtraMergeCandidateId('');
    setConsolidationModal({
      issue: params.issue,
      candidateIds: uniquePages.map((p) => p.id),
      targetId,
      absorbIds,
      rewriteBacklinks: true,
      isPreviewLoading: absorbIds.length > 0,
      previewError: null,
      preview: null,
      editedBodyMarkdown: '',
      showRawPreviewEditor: false,
      isExecuting: false,
      executeError: null,
    });

    if (absorbIds.length > 0) {
      void runConsolidationPreview(targetId, absorbIds, true);
    }
  };

  const handleConfirmConsolidation = async () => {
    if (!consolidationModal || !consolidationModal.preview) return;
    const targetPage = index.wikiPages.find((p) => p.id === consolidationModal.targetId);
    const absorbPages = index.wikiPages.filter(
      (p) =>
        consolidationModal.absorbIds.includes(p.id) &&
        p.id !== consolidationModal.targetId
    );
    if (!targetPage || absorbPages.length === 0) return;

    setConsolidationModal((prev) =>
      prev ? { ...prev, isExecuting: true, executeError: null } : prev
    );

    try {
      await onExecuteWikiConsolidation({
        targetPage,
        absorbPages,
        finalMarkdownBody:
          consolidationModal.editedBodyMarkdown.trim() ||
          consolidationModal.preview.mergedBodyMarkdown,
        oneLineSummary: consolidationModal.preview.oneLineSummary,
        tags: consolidationModal.preview.tags,
        entities: consolidationModal.preview.entities,
        wikilinks: consolidationModal.preview.wikilinks,
        rewriteBacklinks: consolidationModal.rewriteBacklinks,
        issueTitle: consolidationModal.issue?.title,
      });

      if (consolidationModal.issue) {
        const resolvedId = consolidationModal.issue.id;
        setDismissedLintIds((prev) => new Set([...prev, resolvedId]));
        setSemanticLintResult((prev) =>
          prev
            ? {
                ...prev,
                issues: prev.issues.filter((i) => i.id !== resolvedId),
              }
            : prev
        );
      }

      setConsolidationModal(null);
      setSubView('explorer');
    } catch (err) {
      setConsolidationModal((prev) =>
        prev
          ? {
              ...prev,
              isExecuting: false,
              executeError:
                err instanceof Error
                  ? err.message
                  : 'No se pudo completar la consolidación en Google Drive.',
            }
          : prev
      );
    }
  };

  const runRefactorPreview = async (params: {
    issue: WikiLintIssue;
    affectedIds: string[];
    targetId: string;
    customInstruction: string;
  }) => {
    const targetPage = index.wikiPages.find((p) => p.id === params.targetId);
    if (!targetPage) return;
    const referencePages = index.wikiPages.filter(
      (p) => params.affectedIds.includes(p.id) && p.id !== params.targetId
    );

    setRefactorModal((prev) =>
      prev
        ? {
            ...prev,
            isPreviewLoading: true,
            previewError: null,
            executeError: null,
          }
        : prev
    );

    try {
      const preview = await onPreviewWikiRefactor({
        targetPage,
        referencePages,
        issueTitle: params.issue.title,
        issueDescription: params.issue.description,
        customInstruction: params.customInstruction.trim() || undefined,
      });
      setRefactorModal((prev) =>
        prev
          ? {
              ...prev,
              isPreviewLoading: false,
              previewError: null,
              preview,
              editedBodyMarkdown: preview.mergedBodyMarkdown,
              showRawPreviewEditor: false,
            }
          : prev
      );
    } catch (err) {
      setRefactorModal((prev) =>
        prev
          ? {
              ...prev,
              isPreviewLoading: false,
              previewError:
                err instanceof Error
                  ? err.message
                  : 'No se pudo generar la propuesta de refactorización.',
            }
          : prev
      );
    }
  };

  const openRefactorModal = (issue: WikiLintIssue, affectedPages: WikiPage[]) => {
    const uniquePages = Array.from(new Map(affectedPages.map((p) => [p.id, p])).values());
    if (uniquePages.length === 0) return;

    const affectedIds = uniquePages.map((p) => p.id);
    const targetId = uniquePages[0].id;

    setRefactorModal({
      issue,
      affectedIds,
      targetId,
      customInstruction: '',
      isPreviewLoading: true,
      previewError: null,
      preview: null,
      editedBodyMarkdown: '',
      showRawPreviewEditor: false,
      isExecuting: false,
      executeError: null,
    });

    void runRefactorPreview({
      issue,
      affectedIds,
      targetId,
      customInstruction: '',
    });
  };

  const handleConfirmRefactor = async () => {
    if (!refactorModal || !refactorModal.preview) return;
    const targetPage = index.wikiPages.find((p) => p.id === refactorModal.targetId);
    if (!targetPage) return;

    setRefactorModal((prev) =>
      prev ? { ...prev, isExecuting: true, executeError: null } : prev
    );

    try {
      await onExecuteWikiRefactor({
        targetPage,
        finalMarkdownBody:
          refactorModal.editedBodyMarkdown.trim() || refactorModal.preview.mergedBodyMarkdown,
        oneLineSummary: refactorModal.preview.oneLineSummary,
        tags: refactorModal.preview.tags,
        entities: refactorModal.preview.entities,
        wikilinks: refactorModal.preview.wikilinks,
        issueTitle: refactorModal.issue.title,
      });

      const resolvedId = refactorModal.issue.id;
      setDismissedLintIds((prev) => new Set([...prev, resolvedId]));
      setSemanticLintResult((prev) =>
        prev
          ? {
              ...prev,
              issues: prev.issues.filter((i) => i.id !== resolvedId),
            }
          : prev
      );
      setRefactorModal(null);
      setSubView('explorer');
    } catch (err) {
      setRefactorModal((prev) =>
        prev
          ? {
              ...prev,
              isExecuting: false,
              executeError:
                err instanceof Error
                  ? err.message
                  : 'No se pudo guardar la refactorización en Google Drive.',
            }
          : prev
      );
    }
  };

  const handleLintIssueAction = async (issue: WikiLintIssue) => {
    if (issue.kind === 'broken_wikilink' && issue.missingLinkTitle) {
      setCreatingStubKey(issue.id);
      try {
        await onCreateStubWikiPage(
          issue.missingLinkTitle,
          issue.affectedTitles,
          issue.affectedWikiIds,
          issue.affectedSourceIds
        );
      } finally {
        setCreatingStubKey(null);
      }
      return;
    }

    if (
      issue.kind === 'merge_suggestion' ||
      issue.kind === 'similar_titles' ||
      (issue.kind === 'stub_page' && issue.affectedWikiIds.length >= 2)
    ) {
      const affectedPages = issue.affectedWikiIds
        .map((id) => index.wikiPages.find((p) => p.id === id))
        .filter((p): p is WikiPage => Boolean(p));
      if (affectedPages.length > 0) {
        openConsolidationModal({ issue, initialPages: affectedPages });
        return;
      }
    }

    if (issue.kind === 'outdated_claim' || issue.kind === 'contradiction') {
      const affectedPages = issue.affectedWikiIds
        .map((id) => index.wikiPages.find((p) => p.id === id))
        .filter((p): p is WikiPage => Boolean(p));
      if (affectedPages.length > 0) {
        openRefactorModal(issue, affectedPages);
        return;
      }
    }

    if (issue.affectedWikiIds.length > 0) {
      onSelectItem({ docType: 'wiki', id: issue.affectedWikiIds[0] });
      setSubView('explorer');
      return;
    }

    if (issue.affectedSourceIds.length > 0) {
      onSelectItem({ docType: 'source', id: issue.affectedSourceIds[0] });
      setSubView('explorer');
    }
  };

  const filteredPages = useMemo(() => {
    if (listMode === 'sources') return [];
    const q = searchQuery.trim().toLowerCase();
    return index.wikiPages.filter((p) => {
      if (domainFilter !== 'all' && !p.domainIds.includes(domainFilter)) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.oneLineSummary.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [index.wikiPages, listMode, domainFilter, searchQuery]);

  const filteredSources = useMemo(() => {
    if (listMode === 'wiki') return [];
    const q = searchQuery.trim().toLowerCase();
    return index.sources.filter((s: RawSource) => {
      if (domainFilter === 'seedbed' && s.triageStatus !== 'seedbed') return false;
      if (domainFilter !== 'all' && domainFilter !== 'seedbed' && s.domainId !== domainFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.oneLineSummary.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [index.sources, listMode, domainFilter, searchQuery]);

  const backlinks = useMemo(() => {
    if (!selectedWikiPage) return [];
    return computeBacklinksForPage(selectedWikiPage.title, index);
  }, [selectedWikiPage, index]);

  const hasSelection = Boolean(selectedWikiPage || selectedSource);

  return (
    <div className="space-y-4">
      {/* Workspace Sub-Navigation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div
          role="tablist"
          aria-label="Vistas de Wiki"
          className="flex flex-wrap items-center gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'explorer'}
            onClick={() => setSubView('explorer')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subView === 'explorer'
                ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>Explorador</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subView === 'lint'}
            onClick={() => setSubView('lint')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subView === 'lint'
                ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Salud y Lint</span>
            <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
              ({lintMetrics.total})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subView === 'log'}
            onClick={() => setSubView('log')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subView === 'log'
                ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>Bitácora (log.md)</span>
          </button>
        </div>

        <p className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
          {index.wikiPages.length} páginas Wiki · {index.sources.length} fuentes
        </p>
      </div>

      {/* Sub-view 1: Explorer */}
      {subView === 'explorer' && (
        <div className="grid min-h-[560px] border border-slate-200 bg-white lg:min-h-[640px] lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
          {/* Left Explorer Column (Master on mobile when nothing selected) */}
          <div
            className={`${
              hasSelection ? 'hidden lg:flex' : 'flex'
            } min-w-0 flex-col border-b border-slate-200 lg:col-span-4 lg:border-r lg:border-b-0 dark:border-slate-800`}
          >
            <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrar notas y fuentes..."
                  className="h-9 w-full border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
                {(
                  [
                    ['all', 'Todo'],
                    ['wiki', 'Wiki'],
                    ['sources', 'Fuentes'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setListMode(mode)}
                    className={`flex-1 py-1 text-xs font-medium transition-colors ${
                      listMode === mode
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                className="h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">Todos los ámbitos</option>
                <option value="seedbed">Solo en Semillero</option>
                {index.schemaConfig.domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            {(auditSummary.stubPageIds.length > 0 || auditSummary.redundantPageIds.length > 0) && (
              <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50/70 px-4 py-2 text-[11px] text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/25 dark:text-amber-200">
                <span className="truncate font-medium">
                  Auditoría automática:{' '}
                  {auditSummary.stubPageIds.length > 0 &&
                    `${auditSummary.stubPageIds.length} stub${auditSummary.stubPageIds.length === 1 ? '' : 's'}`}
                  {auditSummary.stubPageIds.length > 0 &&
                    auditSummary.redundantPageIds.length > 0 &&
                    ' · '}
                  {auditSummary.redundantPageIds.length > 0 &&
                    `${auditSummary.redundantPageIds.length} pág. redundantes`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSubView('lint');
                    setLintFilter('duplicates');
                  }}
                  className="font-semibold underline whitespace-nowrap shrink-0"
                >
                  Revisar →
                </button>
              </div>
            )}

            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
              {filteredPages.map((page) => {
                const isActive =
                  selectedItem?.docType === 'wiki' && selectedItem.id === page.id;
                const pageFlags = getFlagsForPage(page);
                return (
                  <button
                    key={page.id}
                    type="button"
                    onClick={() => onSelectItem({ docType: 'wiki', id: page.id })}
                    className={`flex w-full flex-col items-start px-4 py-3 text-left transition-colors ${
                      isActive
                        ? 'bg-slate-100/90 dark:bg-slate-800/80'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex w-full min-w-0 items-center justify-between gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                      <span className="flex min-w-0 items-center gap-2">
                        <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
                        <span className="truncate">{page.title}</span>
                      </span>
                      {pageFlags.length > 0 && (
                        <span className="flex shrink-0 items-center gap-1">
                          {pageFlags.includes('stub') && (
                            <span className="border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                              Stub
                            </span>
                          )}
                          {pageFlags.includes('redundant') && (
                            <span className="border border-blue-300 bg-blue-50 px-1.5 py-0.5 font-mono-tabular text-[10px] font-semibold uppercase text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                              Consolidar
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 w-full text-xs text-slate-500 dark:text-slate-400">
                      {page.oneLineSummary}
                    </p>
                    <div className="mt-1.5 flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="break-words">
                        {page.domainNames.join(', ') || 'Transversal'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{page.sourceIds.length} fuentes</span>
                    </div>
                  </button>
                );
              })}

              {filteredSources.map((src) => {
                const isActive =
                  selectedItem?.docType === 'source' && selectedItem.id === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => onSelectItem({ docType: 'source', id: src.id })}
                    className={`flex w-full flex-col items-start px-4 py-3 text-left transition-colors ${
                      isActive
                        ? 'bg-slate-100/90 dark:bg-slate-800/80'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex w-full min-w-0 items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="truncate">{src.title}</span>
                    </div>
                    <div className="mt-1 flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono-tabular uppercase">{src.kind}</span>
                      <span aria-hidden="true">·</span>
                      <span className="break-words">{src.domainName ?? 'Semillero'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{src.capturedAt.slice(0, 10)}</span>
                    </div>
                  </button>
                );
              })}

              {filteredPages.length === 0 && filteredSources.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                  No hay notas o fuentes que coincidan con este filtro.
                </div>
              )}
            </div>
          </div>

          {/* Right Reader / Editor Column */}
          <div
            className={`${
              hasSelection ? 'flex' : 'hidden lg:flex'
            } min-w-0 flex-col p-4 sm:p-6 lg:col-span-8`}
          >
            {!selectedWikiPage && !selectedSource ? (
              <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
                <BookOpen className="h-8 w-8 text-slate-300 dark:text-slate-700" />
                <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                  Selecciona una página Wiki o fuente
                </h3>
                <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Navega entre tus conceptos enlazados mediante [[wikilinks]], revisa sus backlinks o edita el Markdown sincronizado con Google Drive.
                </p>
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="mb-3 border-b border-slate-200 pb-2.5 lg:hidden dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(false);
                      onSelectItem(null);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Volver a la lista
                  </button>
                </div>

                <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        {selectedWikiPage ? 'Página Wiki' : `Fuente (${selectedSource?.kind})`}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {selectedWikiPage
                          ? selectedWikiPage.domainNames.join(', ') || 'Transversal'
                          : selectedSource?.domainName ?? 'Semillero'}
                      </span>
                      {(selectedWikiPage?.tags ?? selectedSource?.tags ?? []).length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-tabular">
                            {(selectedWikiPage?.tags ?? selectedSource?.tags ?? []).join(' · ')}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-950 sm:text-2xl dark:text-white">
                      {selectedWikiPage?.title ?? selectedSource?.title}
                    </h2>
                    {selectedWikiPage && getFlagsForPage(selectedWikiPage).length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                        {getFlagsForPage(selectedWikiPage).includes('stub') && (
                          <span className="inline-flex items-center gap-1 border border-amber-300 bg-amber-50 px-2 py-0.5 font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            Stub pendiente de desarrollo o consolidación
                          </span>
                        )}
                        {getFlagsForPage(selectedWikiPage).includes('redundant') && (
                          <span className="inline-flex items-center gap-1 border border-blue-300 bg-blue-50 px-2 py-0.5 font-medium text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300">
                            <GitMerge className="h-3 w-3 shrink-0" />
                            Página redundante sugerida para consolidar
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {selectedSource &&
                      (selectedSource.kind === 'youtube' || selectedSource.kind === 'web') && (
                        <a
                          href={selectedSource.origin}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Abrir origen
                        </a>
                      )}

                    {selectedWikiPage && (
                      <>
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setDraftMarkdown(loadedMarkdown);
                                setIsEditing(false);
                              }}
                              className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestSaveWikiEdit(selectedWikiPage, draftMarkdown)}
                              className="inline-flex h-10 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                            >
                              <Save className="h-3.5 w-3.5" />
                              Guardar en Drive
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setDraftMarkdown(loadedMarkdown);
                                setIsEditing(true);
                              }}
                              className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Editar Markdown
                            </button>
                            {index.wikiPages.length >= 2 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const matchedIssue = auditSummary.issues.find(
                                    (i) =>
                                      i.affectedWikiIds.includes(selectedWikiPage.id) &&
                                      i.affectedWikiIds.length >= 2
                                  );
                                  const initialPages = matchedIssue
                                    ? matchedIssue.affectedWikiIds
                                        .map((id) => index.wikiPages.find((p) => p.id === id))
                                        .filter((p): p is WikiPage => Boolean(p))
                                    : [selectedWikiPage];
                                  openConsolidationModal({
                                    issue: matchedIssue,
                                    initialPages:
                                      initialPages.length > 0 ? initialPages : [selectedWikiPage],
                                  });
                                }}
                                className={`inline-flex h-10 items-center gap-1.5 px-3 text-xs whitespace-nowrap shrink-0 ${
                                  getFlagsForPage(selectedWikiPage).length > 0
                                    ? 'bg-blue-700 font-semibold text-white hover:bg-blue-800'
                                    : 'border border-slate-200 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                                }`}
                              >
                                <GitMerge className="h-3.5 w-3.5" />
                                {getFlagsForPage(selectedWikiPage).length > 0
                                  ? 'Consolidar ahora'
                                  : 'Fusionar con otra'}
                              </button>
                            )}
                          </>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (selectedWikiPage) {
                          onRequestDeleteItem({
                            docType: 'wiki',
                            id: selectedWikiPage.id,
                            title: selectedWikiPage.title,
                            driveFileId: selectedWikiPage.driveFileId,
                          });
                        } else if (selectedSource) {
                          onRequestDeleteItem({
                            docType: 'source',
                            id: selectedSource.id,
                            title: selectedSource.title,
                            driveFileId: selectedSource.sourceMarkdownFileId,
                          });
                        }
                      }}
                      className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Eliminar
                    </button>
                  </div>
                </div>

                <div className="mt-5 flex-1">
                  {isLoadingDoc ? (
                    <div className="space-y-3 animate-pulse">
                      <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-800" />
                      <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/60" />
                      <div className="h-4 w-5/6 bg-slate-100 dark:bg-slate-800/60" />
                    </div>
                  ) : docError ? (
                    <div className="border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                      {docError}
                    </div>
                  ) : isEditing ? (
                    <textarea
                      rows={18}
                      value={draftMarkdown}
                      onChange={(e) => setDraftMarkdown(e.target.value)}
                      className="w-full border border-slate-200 bg-slate-50 p-4 font-mono-tabular text-xs leading-relaxed text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  ) : (
                    <MarkdownView
                      markdown={loadedMarkdown || selectedSource?.fullSummary || ''}
                      onWikiLinkClick={onOpenWikiByTitle}
                    />
                  )}
                </div>

                {/* Backlinks Panel */}
                {selectedWikiPage && (
                  <div className="mt-8 border-t border-slate-200 pt-5 dark:border-slate-800">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
                      Backlinks — Mencionado en ({backlinks.length})
                    </div>
                    {backlinks.length === 0 ? (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Ninguna otra página enlaza aún hacia «{selectedWikiPage.title}».
                      </p>
                    ) : (
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                        {backlinks.map((ref) => (
                          <button
                            key={`${ref.docType}-${ref.id}`}
                            type="button"
                            onClick={() => onSelectItem({ docType: ref.docType, id: ref.id })}
                            className="flex min-w-0 items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition-colors hover:border-blue-700 dark:border-slate-800 dark:bg-slate-950"
                          >
                            <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-slate-100">
                              {ref.title}
                            </span>
                            <span className="shrink-0 text-slate-500 dark:text-slate-400">
                              {ref.domainLabel}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sub-view 2: Salud y Lint */}
      {subView === 'lint' && (
        <div className="space-y-4">
          <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Salud de la Wiki (Lint estructural y semántico)
                </h2>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Detecta automáticamente enlaces rotos, páginas huérfanas y posibles duplicados con 0 tokens, y ejecuta auditorías semánticas bajo demanda para localizar contradicciones.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <select
                  aria-label="Ámbito para auditoría semántica"
                  value={lintDomainScope}
                  onChange={(e) => setLintDomainScope(e.target.value)}
                  className="h-10 border border-slate-200 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                >
                  <option value="all">Hasta 10 páginas (Todos)</option>
                  {index.schemaConfig.domains.map((d) => (
                    <option key={d.id} value={d.id}>
                      Ámbito: {d.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={isRunningSemanticLint || index.wikiPages.length === 0}
                  onClick={() => void handleRunSemanticLint()}
                  className="inline-flex h-10 items-center gap-1.5 bg-blue-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {isRunningSemanticLint ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isRunningSemanticLint
                      ? 'Auditando con IA...'
                      : 'Ejecutar auditoría semántica IA'}
                  </span>
                </button>
              </div>
            </div>

            {/* Summary KPI Strip */}
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Total hallazgos</p>
                <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-950 dark:text-white">
                  {lintMetrics.total}
                </p>
              </div>
              <div className="border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Enlaces rotos</p>
                <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-950 dark:text-white">
                  {lintMetrics.broken}
                </p>
              </div>
              <div className="border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Huérfanas / sin enlace</p>
                <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-950 dark:text-white">
                  {lintMetrics.orphans}
                </p>
              </div>
              <div className="border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Stubs y duplicados</p>
                <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-950 dark:text-white">
                  {lintMetrics.duplicates}
                </p>
              </div>
              <div className="border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Semánticos IA</p>
                <p className="mt-0.5 font-mono-tabular text-lg font-semibold text-slate-950 dark:text-white">
                  {lintMetrics.semantic}
                </p>
              </div>
            </div>

            {semanticLintError && (
              <div className="mt-4 border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                {semanticLintError}
              </div>
            )}

            {semanticLintResult && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                <p className="text-slate-700 dark:text-slate-300">
                  <strong>Auditoría semántica:</strong> {semanticLintResult.summary}
                </p>
                <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                  {semanticLintResult.providerUsed}
                </span>
              </div>
            )}

            {/* Category Filter Bar */}
            <div className="mt-4 flex flex-wrap items-center gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
              {(
                [
                  ['all', 'Todos'],
                  ['duplicates', 'Stubs y consolidación'],
                  ['broken_wikilink', 'Enlaces rotos'],
                  ['orphan_page', 'Huérfanas y cobertura'],
                  ['semantic', 'Semánticos IA'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLintFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    lintFilter === key
                      ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Findings List */}
            <div className="mt-4 divide-y divide-slate-200 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {filteredLintIssues.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <CheckCircle2 className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Sin hallazgos pendientes en esta vista
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                    La estructura de enlaces y páginas evaluada está limpia.
                  </p>
                </div>
              ) : (
                filteredLintIssues.map((issue) => {
                  const isConflict = issue.severity === 'conflict';
                  const isWarning = issue.severity === 'warning';
                  const severityLabel = isConflict
                    ? 'Conflicto'
                    : isWarning
                      ? 'Advertencia'
                      : 'Sugerencia';
                  const isBusy = creatingStubKey === issue.id;

                  return (
                    <div
                      key={issue.id}
                      className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              isConflict
                                ? 'text-red-700 dark:text-red-400'
                                : isWarning
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {isConflict ? (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                            ) : isWarning ? (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Info className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>{severityLabel}</span>
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                            {issue.sourceType === 'semantic' ? 'Auditoría IA' : 'Chequeo estructural'}
                          </span>
                          {issue.suggestedTargetTitle && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">
                                ·
                              </span>
                              <span className="text-[11px] text-blue-700 dark:text-blue-400">
                                Coincidencia cercana: «{issue.suggestedTargetTitle}»
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="text-sm font-semibold text-slate-950 dark:text-white">
                          {issue.title}
                        </h3>
                        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {issue.description}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                        {issue.kind === 'stub_page' &&
                        issue.affectedWikiIds.some((id) =>
                          index.wikiPages.some((p) => p.id === id)
                        ) ? (
                          <>
                            {issue.affectedWikiIds.length >= 2 || index.wikiPages.length >= 2 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const pages = issue.affectedWikiIds
                                    .map((id) => index.wikiPages.find((p) => p.id === id))
                                    .filter((p): p is WikiPage => Boolean(p));
                                  if (pages.length > 0) {
                                    openConsolidationModal({ issue, initialPages: pages });
                                  }
                                }}
                                className="inline-flex h-9 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                              >
                                <GitMerge className="h-3.5 w-3.5" />
                                <span>
                                  {issue.affectedWikiIds.length >= 2
                                    ? 'Consolidar stub'
                                    : 'Fusionar stub'}
                                </span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                const stubId = issue.affectedWikiIds[0];
                                if (stubId) {
                                  onSelectItem({ docType: 'wiki', id: stubId });
                                  setSubView('explorer');
                                }
                              }}
                              className="inline-flex h-9 items-center border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Abrir stub
                            </button>
                          </>
                        ) : (issue.kind === 'merge_suggestion' || issue.kind === 'similar_titles') &&
                        issue.affectedWikiIds.some((id) =>
                          index.wikiPages.some((p) => p.id === id)
                        ) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleLintIssueAction(issue)}
                              className="inline-flex h-9 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                            >
                              <GitMerge className="h-3.5 w-3.5" />
                              <span>Consolidar y fusionar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const firstId = issue.affectedWikiIds.find((id) =>
                                  index.wikiPages.some((p) => p.id === id)
                                );
                                if (firstId) {
                                  onSelectItem({ docType: 'wiki', id: firstId });
                                  setSubView('explorer');
                                }
                              }}
                              className="inline-flex h-9 items-center border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Abrir página
                            </button>
                          </>
                        ) : (issue.kind === 'outdated_claim' || issue.kind === 'contradiction') &&
                          issue.affectedWikiIds.some((id) =>
                            index.wikiPages.some((p) => p.id === id)
                          ) ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleLintIssueAction(issue)}
                              className="inline-flex h-9 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              <span>
                                {issue.suggestedActionLabel || 'Refactorizar con IA'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const firstId = issue.affectedWikiIds.find((id) =>
                                  index.wikiPages.some((p) => p.id === id)
                                );
                                if (firstId) {
                                  onSelectItem({ docType: 'wiki', id: firstId });
                                  setSubView('explorer');
                                }
                              }}
                              className="inline-flex h-9 items-center border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              Abrir página
                            </button>
                          </>
                        ) : (
                          issue.suggestedActionLabel &&
                          (issue.kind === 'broken_wikilink' ||
                            issue.affectedWikiIds.length > 0 ||
                            issue.affectedSourceIds.length > 0) && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleLintIssueAction(issue)}
                              className="inline-flex h-9 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              {isBusy ? (
                                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              ) : issue.kind === 'broken_wikilink' ? (
                                <Plus className="h-3.5 w-3.5" />
                              ) : (
                                <Edit3 className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {isBusy ? 'Creando...' : issue.suggestedActionLabel}
                              </span>
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setDismissedLintIds((prev) => new Set([...prev, issue.id]))
                          }
                          className="inline-flex h-9 items-center border border-slate-200 px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
                        >
                          Ignorar
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* Sub-view 3: Bitácora (log.md) */}
      {subView === 'log' && (
        <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                Bitácora cronológica de la bóveda (log.md)
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Historial persistido en Google Drive con cada ingesta, consolidación en /wiki, promoción del Semillero, archivado Q&amp;A y ajuste de Lint.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {recentUndo && onUndoRecent && (
                <button
                  type="button"
                  disabled={isUndoing}
                  onClick={() => void onUndoRecent(recentUndo.id)}
                  title={`Deshacer: ${recentUndo.label}`}
                  className="inline-flex h-9 items-center gap-1.5 border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/70"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span>{isUndoing ? 'Deshaciendo...' : 'Deshacer último cambio'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowRawLog((v) => !v)}
                className="inline-flex h-9 items-center border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {showRawLog ? 'Vista estructurada' : 'Ver Markdown bruto'}
              </button>
              <button
                type="button"
                disabled={isLoadingLog}
                onClick={() => void loadLogContent()}
                className="inline-flex h-9 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoadingLog ? 'animate-spin' : ''}`} />
                Actualizar
              </button>
            </div>
          </div>

          {logError && (
            <div className="mt-4 border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              {logError}
            </div>
          )}

          {!showRawLog && (
            <div className="mt-4 flex flex-wrap items-center gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
              {(
                [
                  ['all', 'Todas'],
                  ['INGEST', 'Ingestas'],
                  ['QA_ARCHIVE', 'Archivos Q&A'],
                  ['SEEDBED_PROMOTE', 'Promociones'],
                  ['LINT_FIX', 'Lint'],
                  ['WIKI_EDIT', 'Ediciones'],
                  ['DELETE', 'Papelera'],
                  ['UNDO', 'Deshacer'],
                ] as const
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  onClick={() => setLogOpFilter(op)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    logOpFilter === op
                      ? 'bg-white text-slate-950 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="mt-4">
            {isLoadingLog ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-10 w-full bg-slate-100 dark:bg-slate-800/60" />
                <div className="h-10 w-full bg-slate-100 dark:bg-slate-800/60" />
                <div className="h-10 w-full bg-slate-100 dark:bg-slate-800/60" />
              </div>
            ) : showRawLog ? (
              <pre className="max-h-[480px] overflow-auto border border-slate-200 bg-slate-50 p-4 font-mono-tabular text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                {logMarkdown}
              </pre>
            ) : filteredLogEntries.length === 0 ? (
              <div className="border border-slate-200 py-12 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Aún no hay registros en log.md para este filtro. Cada nueva ingesta o consolidación se registrará aquí automáticamente.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {filteredLogEntries.map((entry, idx) => (
                  <div
                    key={`${entry.timestamp}-${entry.operation}-${idx}`}
                    className="flex flex-col gap-1.5 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono-tabular text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {entry.timestamp}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="font-mono-tabular text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                          {LOG_OP_LABELS[entry.operation] ?? entry.operation}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                        {entry.summary}
                      </p>
                    </div>
                    {entry.targets.length > 0 && (
                      <p className="font-mono-tabular text-[11px] text-slate-500 sm:max-w-xs sm:text-right dark:text-slate-400">
                        {entry.targets.join(' · ')}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Automated Wiki Page Consolidation Modal */}
      {consolidationModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wiki-consolidation-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <GitMerge className="h-3.5 w-3.5 shrink-0" />
                  <span>Consolidación automática de páginas Wiki</span>
                </div>
                <h2
                  id="wiki-consolidation-modal-title"
                  className="mt-1 text-base font-bold text-slate-950 dark:text-white"
                >
                  {consolidationModal.issue?.title || 'Fusionar páginas y limpiar sobrantes'}
                </h2>
                {consolidationModal.issue?.description && (
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {consolidationModal.issue.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={consolidationModal.isExecuting}
                onClick={() => setConsolidationModal(null)}
                aria-label="Cerrar modal de consolidación"
                className="flex h-8 w-8 shrink-0 items-center justify-center border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {(() => {
                const candidatePages = consolidationModal.candidateIds
                  .map((id) => index.wikiPages.find((p) => p.id === id))
                  .filter((p): p is WikiPage => Boolean(p));
                const addablePages = index.wikiPages.filter(
                  (p) => !consolidationModal.candidateIds.includes(p.id)
                );

                return (
                  <>
                    {/* Step 1: Canonical target vs pages to absorb & delete */}
                    <div className="grid gap-4 md:grid-cols-2">
                      <div className="border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <label
                          htmlFor="consolidation-target-select"
                          className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                        >
                          1. Página destino (se conserva y actualiza)
                        </label>
                        <select
                          id="consolidation-target-select"
                          disabled={consolidationModal.isExecuting}
                          value={consolidationModal.targetId}
                          onChange={(e) => {
                            const nextTarget = e.target.value;
                            const nextAbsorb = consolidationModal.candidateIds.filter(
                              (id) => id !== nextTarget
                            );
                            setConsolidationModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    targetId: nextTarget,
                                    absorbIds: nextAbsorb,
                                    preview: null,
                                    previewError: null,
                                  }
                                : prev
                            );
                            if (nextAbsorb.length > 0) {
                              void runConsolidationPreview(nextTarget, nextAbsorb, true);
                            }
                          }}
                          className="mt-2 h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {candidatePages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title} ({p.filePath})
                            </option>
                          ))}
                        </select>
                        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Conservará su archivo y absorberá el contenido útil, etiquetas y fuentes de las demás.
                        </p>
                      </div>

                      <div className="border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          2. Páginas a absorber y eliminar tras fusionar
                        </p>
                        <div className="mt-2 max-h-32 space-y-1.5 overflow-y-auto">
                          {candidatePages
                            .filter((p) => p.id !== consolidationModal.targetId)
                            .map((p) => {
                              const checked = consolidationModal.absorbIds.includes(p.id);
                              const isStub =
                                p.tags.includes('pendiente-desarrollo') ||
                                p.oneLineSummary.startsWith('Página puente creada');
                              return (
                                <label
                                  key={p.id}
                                  className="flex cursor-pointer items-start gap-2 text-xs text-slate-800 dark:text-slate-200"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={consolidationModal.isExecuting}
                                    checked={checked}
                                    onChange={(e) => {
                                      const nextAbsorb = e.target.checked
                                        ? Array.from(new Set([...consolidationModal.absorbIds, p.id]))
                                        : consolidationModal.absorbIds.filter((id) => id !== p.id);
                                      setConsolidationModal((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              absorbIds: nextAbsorb,
                                              preview: null,
                                              previewError: null,
                                            }
                                          : prev
                                      );
                                    }}
                                    className="mt-0.5 accent-blue-700"
                                  />
                                  <span className="min-w-0 flex-1">
                                    <span className="font-medium">{p.title}</span>
                                    {isStub && (
                                      <span className="ml-1.5 font-mono-tabular text-[10px] text-amber-700 dark:text-amber-400">
                                        [stub]
                                      </span>
                                    )}
                                  </span>
                                </label>
                              );
                            })}
                          {candidatePages.filter((p) => p.id !== consolidationModal.targetId)
                            .length === 0 && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Selecciona abajo al menos otra página para absorber en «
                              {candidatePages.find((p) => p.id === consolidationModal.targetId)?.title}
                              ».
                            </p>
                          )}
                        </div>

                        {addablePages.length > 0 && (
                          <div className="mt-2.5 flex items-center gap-1.5 border-t border-slate-200 pt-2 dark:border-slate-800">
                            <select
                              aria-label="Añadir otra página Wiki para fusionar"
                              value={extraMergeCandidateId}
                              onChange={(e) => setExtraMergeCandidateId(e.target.value)}
                              className="h-8 min-w-0 flex-1 border border-slate-200 bg-white px-2 text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <option value="">+ Añadir otra página Wiki...</option>
                              {addablePages.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.title}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!extraMergeCandidateId}
                              onClick={() => {
                                if (!extraMergeCandidateId) return;
                                const nextAbsorb = Array.from(
                                  new Set([...consolidationModal.absorbIds, extraMergeCandidateId])
                                );
                                setConsolidationModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        candidateIds: Array.from(
                                          new Set([...prev.candidateIds, extraMergeCandidateId])
                                        ),
                                        absorbIds: nextAbsorb,
                                        preview: null,
                                        previewError: null,
                                      }
                                    : prev
                                );
                                setExtraMergeCandidateId('');
                                void runConsolidationPreview(
                                  consolidationModal.targetId,
                                  nextAbsorb,
                                  true
                                );
                              }}
                              className="h-8 border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              Añadir
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Backlink redirect option + preview triggers */}
                    <div className="flex flex-col gap-2 border border-slate-200 bg-slate-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950">
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={consolidationModal.rewriteBacklinks}
                          onChange={(e) =>
                            setConsolidationModal((prev) =>
                              prev ? { ...prev, rewriteBacklinks: e.target.checked } : prev
                            )
                          }
                          className="accent-blue-700"
                        />
                        <span>
                          Reescribir <code className="font-mono-tabular">[[wikilinks]]</code> de otras páginas y fuentes hacia la página destino
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={
                            consolidationModal.isPreviewLoading ||
                            consolidationModal.absorbIds.length === 0
                          }
                          onClick={() =>
                            void runConsolidationPreview(
                              consolidationModal.targetId,
                              consolidationModal.absorbIds,
                              true
                            )
                          }
                          className="inline-flex h-8 items-center gap-1.5 border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                          <span>Sintetizar con IA</span>
                        </button>
                        <button
                          type="button"
                          disabled={
                            consolidationModal.isPreviewLoading ||
                            consolidationModal.absorbIds.length === 0
                          }
                          onClick={() =>
                            void runConsolidationPreview(
                              consolidationModal.targetId,
                              consolidationModal.absorbIds,
                              false
                            )
                          }
                          className="inline-flex h-8 items-center gap-1.5 border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                        >
                          <span>Fusión rápida (sin IA)</span>
                        </button>
                      </div>
                    </div>

                    {/* Preview area */}
                    {consolidationModal.isPreviewLoading && (
                      <div className="flex items-center gap-2.5 border border-blue-200 bg-blue-50/70 px-4 py-4 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
                        <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
                        <span>
                          Leyendo el contenido completo de las páginas en Drive y sintetizando la fusión consciente...
                        </span>
                      </div>
                    )}

                    {consolidationModal.previewError && (
                      <div className="space-y-2 border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        <p>{consolidationModal.previewError}</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void runConsolidationPreview(
                                consolidationModal.targetId,
                                consolidationModal.absorbIds,
                                true
                              )
                            }
                            className="border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-200"
                          >
                            Reintentar síntesis IA
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void runConsolidationPreview(
                                consolidationModal.targetId,
                                consolidationModal.absorbIds,
                                false
                              )
                            }
                            className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Usar fusión estructural sin IA
                          </button>
                        </div>
                      </div>
                    )}

                    {consolidationModal.preview && !consolidationModal.isPreviewLoading && (
                      <div className="space-y-3 border border-slate-200 p-4 dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {consolidationModal.preview.changeSummary}
                            </p>
                            <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                              {consolidationModal.preview.providerUsed}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setConsolidationModal((prev) =>
                                prev
                                  ? { ...prev, showRawPreviewEditor: !prev.showRawPreviewEditor }
                                  : prev
                              )
                            }
                            className="inline-flex h-8 items-center gap-1.5 border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            {consolidationModal.showRawPreviewEditor ? (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                <span>Vista previa</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Editar Markdown</span>
                              </>
                            )}
                          </button>
                        </div>

                        {consolidationModal.preview.contradictions.length > 0 && (
                          <div className="space-y-2">
                            {consolidationModal.preview.contradictions.map((c, idx) => (
                              <div
                                key={idx}
                                className={`border px-3 py-2 text-xs ${
                                  c.severity === 'conflict'
                                    ? 'border-red-200 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200'
                                    : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
                                }`}
                              >
                                <p className="font-semibold">
                                  {c.severity === 'conflict'
                                    ? 'Conflicto detectado'
                                    : 'Matiz de criterio'}
                                </p>
                                <p className="mt-1">
                                  <strong>Página previa:</strong> {c.existingClaim}
                                </p>
                                <p className="mt-0.5">
                                  <strong>Página absorbida:</strong> {c.incomingClaim}
                                </p>
                                <p className="mt-0.5">
                                  <strong>Criterio de integración:</strong> {c.resolutionNote}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}

                        {consolidationModal.showRawPreviewEditor ? (
                          <textarea
                            rows={12}
                            value={consolidationModal.editedBodyMarkdown}
                            onChange={(e) =>
                              setConsolidationModal((prev) =>
                                prev ? { ...prev, editedBodyMarkdown: e.target.value } : prev
                              )
                            }
                            className="w-full border border-slate-200 bg-slate-50 p-3 font-mono-tabular text-xs leading-relaxed text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        ) : (
                          <div className="max-h-72 overflow-y-auto border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                            <MarkdownView
                              markdown={consolidationModal.editedBodyMarkdown}
                              onWikiLinkClick={onOpenWikiByTitle}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {consolidationModal.executeError && (
                      <div className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        {consolidationModal.executeError}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950">
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Se sobrescribirá la página destino, se eliminarán{' '}
                <strong>{consolidationModal.absorbIds.length}</strong> archivo(s) en Drive y se
                registrará en <code className="font-mono-tabular">log.md</code>.
              </p>
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={consolidationModal.isExecuting}
                  onClick={() => setConsolidationModal(null)}
                  className="h-9 border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    consolidationModal.isExecuting ||
                    consolidationModal.isPreviewLoading ||
                    !consolidationModal.preview ||
                    consolidationModal.absorbIds.length === 0
                  }
                  onClick={() => void handleConfirmConsolidation()}
                  className="inline-flex h-9 items-center gap-1.5 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {consolidationModal.isExecuting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <GitMerge className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {consolidationModal.isExecuting
                      ? 'Consolidando en Drive...'
                      : 'Confirmar fusión y eliminar sobrantes'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Automated AI Refactor / Contradiction Resolution Modal */}
      {refactorModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="wiki-refactor-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {refactorModal.issue.kind === 'contradiction'
                      ? 'Resolución asistida de contradicción'
                      : 'Refactorización asistida por IA'}
                  </span>
                </div>
                <h2
                  id="wiki-refactor-modal-title"
                  className="mt-1 text-base font-bold text-slate-950 dark:text-white"
                >
                  {refactorModal.issue.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {refactorModal.issue.description}
                </p>
              </div>
              <button
                type="button"
                disabled={refactorModal.isExecuting}
                onClick={() => setRefactorModal(null)}
                aria-label="Cerrar modal de refactorización"
                className="flex h-8 w-8 shrink-0 items-center justify-center border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {(() => {
                const affectedPages = refactorModal.affectedIds
                  .map((id) => index.wikiPages.find((p) => p.id === id))
                  .filter((p): p is WikiPage => Boolean(p));

                return (
                  <>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <label
                          htmlFor="refactor-target-select"
                          className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                        >
                          Página a actualizar
                        </label>
                        <select
                          id="refactor-target-select"
                          disabled={refactorModal.isExecuting || affectedPages.length <= 1}
                          value={refactorModal.targetId}
                          onChange={(e) => {
                            const nextTargetId = e.target.value;
                            setRefactorModal((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    targetId: nextTargetId,
                                    preview: null,
                                    previewError: null,
                                  }
                                : prev
                            );
                            void runRefactorPreview({
                              issue: refactorModal.issue,
                              affectedIds: refactorModal.affectedIds,
                              targetId: nextTargetId,
                              customInstruction: refactorModal.customInstruction,
                            });
                          }}
                          className="mt-1.5 h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-900 disabled:opacity-75 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {affectedPages.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.title} ({p.filePath})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                        <label
                          htmlFor="refactor-custom-instruction"
                          className="block text-xs font-semibold text-slate-900 dark:text-slate-100"
                        >
                          Directriz opcional para la IA
                        </label>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <input
                            id="refactor-custom-instruction"
                            type="text"
                            value={refactorModal.customInstruction}
                            onChange={(e) =>
                              setRefactorModal((prev) =>
                                prev ? { ...prev, customInstruction: e.target.value } : prev
                              )
                            }
                            placeholder="Ej.: Prioriza arquitectura reciente o aclara sección..."
                            className="h-9 min-w-0 flex-1 border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={refactorModal.isPreviewLoading || refactorModal.isExecuting}
                            onClick={() =>
                              void runRefactorPreview({
                                issue: refactorModal.issue,
                                affectedIds: refactorModal.affectedIds,
                                targetId: refactorModal.targetId,
                                customInstruction: refactorModal.customInstruction,
                              })
                            }
                            className="h-9 border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Re-sintetizar
                          </button>
                        </div>
                      </div>
                    </div>

                    {refactorModal.isPreviewLoading && (
                      <div className="flex items-center gap-2.5 border border-blue-200 bg-blue-50/70 px-4 py-4 text-xs text-blue-900 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-200">
                        <RefreshCw className="h-4 w-4 animate-spin shrink-0" />
                        <span>
                          Leyendo la página en Google Drive y generando la refactorización propuesta...
                        </span>
                      </div>
                    )}

                    {refactorModal.previewError && (
                      <div className="space-y-2 border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        <p>{refactorModal.previewError}</p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void runRefactorPreview({
                                issue: refactorModal.issue,
                                affectedIds: refactorModal.affectedIds,
                                targetId: refactorModal.targetId,
                                customInstruction: refactorModal.customInstruction,
                              })
                            }
                            className="border border-red-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-800 hover:bg-red-50 dark:border-red-800 dark:bg-slate-900 dark:text-red-200"
                          >
                            Reintentar refactorización IA
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const targetId = refactorModal.targetId;
                              setRefactorModal(null);
                              onSelectItem({ docType: 'wiki', id: targetId });
                              setSubView('explorer');
                            }}
                            className="border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Abrir en editor manual
                          </button>
                        </div>
                      </div>
                    )}

                    {refactorModal.preview && !refactorModal.isPreviewLoading && (
                      <div className="space-y-3 border border-slate-200 p-4 dark:border-slate-800">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5 dark:border-slate-800">
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {refactorModal.preview.changeSummary}
                            </p>
                            <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                              {refactorModal.preview.providerUsed}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setRefactorModal((prev) =>
                                prev
                                  ? { ...prev, showRawPreviewEditor: !prev.showRawPreviewEditor }
                                  : prev
                              )
                            }
                            className="inline-flex h-8 items-center gap-1.5 border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            {refactorModal.showRawPreviewEditor ? (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                <span>Vista previa</span>
                              </>
                            ) : (
                              <>
                                <Edit3 className="h-3.5 w-3.5" />
                                <span>Editar Markdown</span>
                              </>
                            )}
                          </button>
                        </div>

                        {refactorModal.preview.contradictions.length > 0 && (
                          <div className="space-y-2">
                            {refactorModal.preview.contradictions.map((c, idx) => (
                              <div
                                key={idx}
                                className={`border px-3 py-2 text-xs ${
                                  c.severity === 'conflict'
                                    ? 'border-red-200 bg-red-50/70 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200'
                                    : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
                                }`}
                              >
                                <p className="font-semibold">
                                  {c.severity === 'conflict'
                                    ? 'Conflicto detectado'
                                    : 'Matiz de criterio'}
                                </p>
                                <p className="mt-1">
                                  <strong>Página previa:</strong> {c.existingClaim}
                                </p>
                                <p className="mt-0.5">
                                  <strong>Ajuste propuesto:</strong> {c.incomingClaim}
                                </p>
                                <p className="mt-0.5">
                                  <strong>Criterio de integración:</strong> {c.resolutionNote}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}

                        {refactorModal.showRawPreviewEditor ? (
                          <textarea
                            rows={12}
                            value={refactorModal.editedBodyMarkdown}
                            onChange={(e) =>
                              setRefactorModal((prev) =>
                                prev ? { ...prev, editedBodyMarkdown: e.target.value } : prev
                              )
                            }
                            className="w-full border border-slate-200 bg-slate-50 p-3 font-mono-tabular text-xs leading-relaxed text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        ) : (
                          <div className="max-h-72 overflow-y-auto border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                            <MarkdownView
                              markdown={refactorModal.editedBodyMarkdown}
                              onWikiLinkClick={onOpenWikiByTitle}
                            />
                          </div>
                        )}
                      </div>
                    )}

                    {refactorModal.executeError && (
                      <div className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                        {refactorModal.executeError}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-950">
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Se actualizará la página en Drive y se registrará en{' '}
                <code className="font-mono-tabular">log.md</code>.
              </p>
              <div className="flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={refactorModal.isExecuting}
                  onClick={() => setRefactorModal(null)}
                  className="h-9 border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    refactorModal.isExecuting ||
                    refactorModal.isPreviewLoading ||
                    !refactorModal.preview
                  }
                  onClick={() => void handleConfirmRefactor()}
                  className="inline-flex h-9 items-center gap-1.5 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                >
                  {refactorModal.isExecuting ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {refactorModal.isExecuting
                      ? 'Guardando en Drive...'
                      : 'Guardar refactorización en Drive'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
