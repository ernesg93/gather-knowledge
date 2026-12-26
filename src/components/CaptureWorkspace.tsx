import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileUp,
  Layers,
  Link as LinkIcon,
  ListVideo,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getActiveLLMProfile,
  getEffectiveLLMProfiles,
  parseApiJson,
  slugifyText,
} from '../services/markdownUtils.ts';
import { classifyYouTubeUrl, type YouTubeUrlClassification } from '../services/youtubeUtils.ts';
import type {
  AnalysisProfile,
  AnalyzeResult,
  AnalyzeUploadPayload,
  DomainCategory,
  ThreeWayDecision,
  WikiIndex,
  YouTubeMetadataResponse,
  YouTubePlaylistMetadata,
} from '../types.ts';
import { MarkdownView } from './MarkdownView.tsx';

export interface PendingReviewItem {
  tempId: string;
  inputType: 'url' | 'file';
  filePayload?: AnalyzeUploadPayload;
  focusPrompt?: string;
  analysis: AnalyzeResult;
  // User-editable overrides before saving
  chosenAction: ThreeWayDecision;
  selectedDomainId: string;
  newDomainName: string;
  newDomainDescription: string;
  editedTitle: string;
  editedTags: string[];
  editedSummary: string;
  editedWikilinks: string[];
}

export type BatchItemStatus = 'queued' | 'analyzing' | 'ready' | 'error';

export interface BatchQueueItem {
  captureInbox?: { folderId: string; fileId: string; original: string };
  id: string;
  inputType: 'url' | 'file';
  url?: string;
  filePayload?: AnalyzeUploadPayload;
  displayLabel: string;
  customFocus: string;
  showFocusEditor?: boolean;
  manualTranscript: string;
  showTranscriptEditor?: boolean;
  status: BatchItemStatus;
  errorMessage?: string;
  review?: PendingReviewItem;
  playlistTitle?: string;
}

export interface AnalyzeSingleSourceInput {
  inputType: 'url' | 'file';
  url?: string;
  file?: AnalyzeUploadPayload;
  focusPrompt?: string;
  manualTranscript?: string;
  profile: AnalysisProfile;
}

interface CaptureWorkspaceProps {
  index: WikiIndex;
  queueItems: BatchQueueItem[];
  onChangeQueueItems: React.Dispatch<React.SetStateAction<BatchQueueItem[]>>;
  isRunningBatch: boolean;
  isSaving: boolean;
  onRunBatchItems: (
    targetItems: BatchQueueItem[],
    globalFocus: string,
    profile: AnalysisProfile
  ) => void;
  onRequestSaveReviews: (reviews: PendingReviewItem[]) => void;
  onSelectLlmProfile?: (profileId: string) => void;
  onRecomputeWikiMerge?: (queueItemId: string, wuSlug: string) => void;
}

const ACCEPTED_EXTENSIONS = '.pdf,.md,.markdown,.txt,.csv,.json,.docx,.png,.jpg,.jpeg,.webp';

interface ParsedUrlEntry {
  rawUrl: string;
  canonicalUrl: string;
  youtube: YouTubeUrlClassification;
}

interface ParsedInputSummary {
  enqueuableEntries: ParsedUrlEntry[];
  playlistEntries: YouTubeUrlClassification[];
  invalidYoutubeEntries: YouTubeUrlClassification[];
  invalidLines: string[];
}

function extractUrlsFromText(raw: string): ParsedInputSummary {
  const tokens = raw
    .split(/[\s\n\r,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const enqueuableEntries: ParsedUrlEntry[] = [];
  const playlistEntries: YouTubeUrlClassification[] = [];
  const invalidYoutubeEntries: YouTubeUrlClassification[] = [];
  const invalidLines: string[] = [];
  const seenEnqueuable = new Set<string>();
  const seenPlaylists = new Set<string>();

  for (const token of tokens) {
    let candidate = token;
    if (
      !/^https?:\/\//i.test(candidate) &&
      /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#].*)?$/i.test(candidate) &&
      !/\.(?:pdf|md|markdown|txt|csv|json|docx?|xlsx?|pptx?|png|jpe?g|webp|gif|svg|mp4|mp3|zip)$/i.test(
        candidate
      )
    ) {
      candidate = `https://${candidate}`;
    }

    let parsed: URL;
    try {
      parsed = new URL(candidate);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        invalidLines.push(token);
        continue;
      }
    } catch {
      invalidLines.push(token);
      continue;
    }

    const normalizedToken = parsed.toString();
    const yt = classifyYouTubeUrl(normalizedToken);
    if (yt.isYouTube) {
      if (yt.kind === 'invalid_youtube') {
        invalidYoutubeEntries.push(yt);
        continue;
      }
      if (yt.kind === 'playlist' && yt.canonicalPlaylistUrl) {
        if (!seenPlaylists.has(yt.canonicalPlaylistUrl)) {
          seenPlaylists.add(yt.canonicalPlaylistUrl);
          playlistEntries.push(yt);
        }
        continue;
      }
      if ((yt.kind === 'video' || yt.kind === 'video_in_playlist') && yt.canonicalVideoUrl) {
        if (!seenEnqueuable.has(yt.canonicalVideoUrl.toLowerCase())) {
          seenEnqueuable.add(yt.canonicalVideoUrl.toLowerCase());
          enqueuableEntries.push({
            rawUrl: token,
            canonicalUrl: yt.canonicalVideoUrl,
            youtube: yt,
          });
        }
        if (yt.kind === 'video_in_playlist' && yt.canonicalPlaylistUrl && !seenPlaylists.has(yt.canonicalPlaylistUrl)) {
          seenPlaylists.add(yt.canonicalPlaylistUrl);
          playlistEntries.push(yt);
        }
        continue;
      }
    }

    if (!seenEnqueuable.has(normalizedToken.toLowerCase())) {
      seenEnqueuable.add(normalizedToken.toLowerCase());
      enqueuableEntries.push({
        rawUrl: token,
        canonicalUrl: normalizedToken,
        youtube: yt,
      });
    }
  }

  return { enqueuableEntries, playlistEntries, invalidYoutubeEntries, invalidLines };
}

function readFileAsPayload(file: File): Promise<AnalyzeUploadPayload> {
  return new Promise((resolve, reject) => {
    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(md|markdown|txt|csv|json)$/i.test(file.name);

    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`No se pudo leer el archivo "${file.name}".`));

    if (isTextLike) {
      reader.onload = () => {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const base64 = btoa(unescape(encodeURIComponent(text)));
        resolve({
          fileName: file.name,
          mimeType: file.type || 'text/plain',
          textContent: text,
          base64Data: base64,
          sizeBytes: file.size,
        });
      };
      reader.readAsText(file);
    } else {
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        resolve({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Data,
          sizeBytes: file.size,
        });
      };
      reader.readAsDataURL(file);
    }
  });
}

export function buildPendingReviewFromResult(
  index: WikiIndex,
  inputType: 'url' | 'file',
  focusPrompt: string,
  analysis: AnalyzeResult,
  filePayload?: AnalyzeUploadPayload,
  tempIdOverride?: string
): PendingReviewItem {
  const defaultDomainId =
    analysis.candidates[0]?.domainId || index.schemaConfig.domains[0]?.id || '';
  const chosenAction: ThreeWayDecision =
    analysis.recommendedAction === 'assigned' && !defaultDomainId
      ? analysis.proposedNewDomain
        ? 'new_domain'
        : 'seedbed'
      : analysis.recommendedAction;

  return {
    tempId: tempIdOverride || `pending_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    inputType,
    filePayload,
    focusPrompt: focusPrompt || undefined,
    analysis,
    chosenAction,
    selectedDomainId: defaultDomainId,
    newDomainName: analysis.proposedNewDomain?.name || '',
    newDomainDescription: analysis.proposedNewDomain?.description || '',
    editedTitle: analysis.title,
    editedTags: analysis.tags,
    editedSummary: analysis.fullSummary,
    editedWikilinks: analysis.wikilinks,
  };
}

export function CaptureWorkspace({
  index,
  queueItems,
  onChangeQueueItems,
  isRunningBatch,
  isSaving,
  onRunBatchItems,
  onRequestSaveReviews,
  onSelectLlmProfile,
  onRecomputeWikiMerge,
}: CaptureWorkspaceProps) {
  const { llmProfiles } = getEffectiveLLMProfiles(index.schemaConfig);
  const activeLlmProfile = getActiveLLMProfile(index.schemaConfig);

  const [urlInput, setUrlInput] = useState('');
  const [globalFocusPrompt, setGlobalFocusPrompt] = useState('');
  const [manualTranscript, setManualTranscript] = useState('');
  const [showFallbackTranscript, setShowFallbackTranscript] = useState(false);
  const [profile, setProfile] = useState<AnalysisProfile>(index.schemaConfig.analysisProfile);
  const [isDragging, setIsDragging] = useState(false);
  const [inputNotice, setInputNotice] = useState<string | null>(null);
  const [activeReviewId, setActiveReviewId] = useState<string | null>(null);

  const [newTagInput, setNewTagInput] = useState('');
  const [newLinkInput, setNewLinkInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // YouTube validation & playlist metadata state
  const [singleVideoCheck, setSingleVideoCheck] = useState<{
    url: string;
    loading: boolean;
    result: YouTubeMetadataResponse | null;
    error: string | null;
  } | null>(null);
  const [playlistModal, setPlaylistModal] = useState<{
    sourceUrl: string;
    loading: boolean;
    data: YouTubePlaylistMetadata | null;
    warning: string | null;
    error: string | null;
    selectedIds: Set<string>;
  } | null>(null);
  const lastAutoExpandedPlaylistRef = useRef<string | null>(null);
  const [activeBatchRun, setActiveBatchRun] = useState<{
    ids: string[];
    playlistTitle: string | null;
    dismissed: boolean;
  }>({ ids: [], playlistTitle: null, dismissed: false });

  const parsedInput = useMemo(() => extractUrlsFromText(urlInput), [urlInput]);

  const existingOriginMap = useMemo(() => {
    const map = new Map<string, { title: string; domainName: string | null }>();
    for (const s of index.sources) {
      map.set(s.origin.toLowerCase(), { title: s.title, domainName: s.domainName });
      if (s.dedupeKey) {
        map.set(s.dedupeKey.toLowerCase(), { title: s.title, domainName: s.domainName });
      }
    }
    return map;
  }, [index.sources]);

  const existingQueueUrlSet = useMemo(() => {
    const set = new Set<string>();
    for (const q of queueItems) {
      if (q.url) {
        set.add(q.url.toLowerCase());
        const yt = classifyYouTubeUrl(q.url);
        if (yt.videoId) {
          set.add(`yt:${yt.videoId}`.toLowerCase());
        }
      }
    }
    return set;
  }, [queueItems]);

  const findExistingSourceForUrl = (url: string) => {
    const direct = existingOriginMap.get(url.toLowerCase());
    if (direct) return direct;
    const yt = classifyYouTubeUrl(url);
    if (yt.videoId) {
      return existingOriginMap.get(`yt:${yt.videoId}`.toLowerCase()) ?? null;
    }
    return null;
  };

  const liveInputDuplicate = useMemo(() => {
    if (parsedInput.enqueuableEntries.length !== 1) return null;
    return findExistingSourceForUrl(parsedInput.enqueuableEntries[0].canonicalUrl);
  }, [parsedInput.enqueuableEntries, existingOriginMap]);

  const loadPlaylistMetadata = async (targetUrl: string) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) return;
    setInputNotice(null);
    setPlaylistModal({
      sourceUrl: trimmed,
      loading: true,
      data: null,
      warning: null,
      error: null,
      selectedIds: new Set<string>(),
    });

    try {
      const res = await fetch('/api/youtube/metadata', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, mode: 'playlist' }),
      });
      const data = await parseApiJson<YouTubeMetadataResponse>(
        res,
        'No se pudo cargar la lista de reproducción de YouTube.'
      );
      if (!res.ok || !data.valid || !data.playlist) {
        setPlaylistModal({
          sourceUrl: trimmed,
          loading: false,
          data: null,
          warning: null,
          error: data.error || 'No se pudo cargar la lista de reproducción de YouTube.',
          selectedIds: new Set<string>(),
        });
        return;
      }

      const defaultSelected = new Set<string>();
      for (const vid of data.playlist.videos) {
        const alreadySaved = Boolean(findExistingSourceForUrl(vid.canonicalUrl));
        const alreadyQueued = existingQueueUrlSet.has(`yt:${vid.videoId}`.toLowerCase());
        if (!alreadySaved && !alreadyQueued) {
          defaultSelected.add(vid.videoId);
        }
      }

      setPlaylistModal({
        sourceUrl: trimmed,
        loading: false,
        data: data.playlist,
        warning: data.warning || null,
        error: null,
        selectedIds: defaultSelected,
      });
    } catch (err) {
      setPlaylistModal({
        sourceUrl: trimmed,
        loading: false,
        data: null,
        warning: null,
        error:
          err instanceof Error
            ? err.message
            : 'Error de red consultando los metadatos de la playlist.',
        selectedIds: new Set<string>(),
      });
    }
  };

  // Live debounced validation for a single YouTube video or pure playlist URL
  useEffect(() => {
    const singleVideo =
      parsedInput.enqueuableEntries.length === 1 &&
      parsedInput.enqueuableEntries[0].youtube.isYouTube &&
      parsedInput.playlistEntries.length <= 1 &&
      parsedInput.invalidYoutubeEntries.length === 0
        ? parsedInput.enqueuableEntries[0]
        : null;

    const pureSinglePlaylist =
      parsedInput.enqueuableEntries.length === 0 &&
      parsedInput.playlistEntries.length === 1 &&
      parsedInput.invalidYoutubeEntries.length === 0
        ? parsedInput.playlistEntries[0]
        : null;

    if (pureSinglePlaylist?.canonicalPlaylistUrl) {
      setSingleVideoCheck(null);
      if (lastAutoExpandedPlaylistRef.current !== pureSinglePlaylist.canonicalPlaylistUrl) {
        lastAutoExpandedPlaylistRef.current = pureSinglePlaylist.canonicalPlaylistUrl;
        void loadPlaylistMetadata(pureSinglePlaylist.canonicalPlaylistUrl);
      }
      return;
    }

    if (!pureSinglePlaylist) {
      lastAutoExpandedPlaylistRef.current = null;
    }

    if (!singleVideo) {
      setSingleVideoCheck(null);
      return;
    }

    const targetUrl = singleVideo.canonicalUrl;
    const controller = new AbortController();
    setSingleVideoCheck({ url: targetUrl, loading: true, result: null, error: null });

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/youtube/metadata', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl, mode: 'video_only' }),
          signal: controller.signal,
        });
        const data = await parseApiJson<YouTubeMetadataResponse>(
          res,
          'No se pudo validar este video de YouTube.'
        );
        if (controller.signal.aborted) return;
        setSingleVideoCheck({
          url: targetUrl,
          loading: false,
          result: data,
          error:
            res.ok && data.valid
              ? null
              : data.error || 'No se pudo validar este video de YouTube.',
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        setSingleVideoCheck({
          url: targetUrl,
          loading: false,
          result: null,
          error: err instanceof Error ? err.message : null,
        });
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [urlInput]);

  const queuedItems = useMemo(
    () => queueItems.filter((item) => item.status === 'queued'),
    [queueItems]
  );
  const readyItems = useMemo(
    () => queueItems.filter((item) => item.status === 'ready' && item.review),
    [queueItems]
  );
  const stagingItems = useMemo(
    () => queueItems.filter((item) => item.status !== 'ready'),
    [queueItems]
  );

  const resolvedReviewIndex = useMemo(() => {
    if (readyItems.length === 0) return -1;
    const found = activeReviewId
      ? readyItems.findIndex((r) => r.id === activeReviewId)
      : -1;
    return found >= 0 ? found : 0;
  }, [readyItems, activeReviewId]);

  const activeReviewContainer =
    resolvedReviewIndex >= 0 ? readyItems[resolvedReviewIndex] : null;
  const pendingReview = activeReviewContainer?.review ?? null;

  const itemsUsingGlobalFocus = useMemo(
    () => queuedItems.filter((item) => !item.customFocus.trim()).length,
    [queuedItems]
  );

  const launchBatchRun = (
    itemsToRun: BatchQueueItem[],
    explicitPlaylistTitle?: string | null
  ) => {
    const playlistNames = Array.from(
      new Set(
        itemsToRun
          .map((it) => it.playlistTitle?.trim())
          .filter((name): name is string => Boolean(name))
      )
    );
    const resolvedPlaylistTitle =
      explicitPlaylistTitle ??
      (playlistNames.length === 1
        ? playlistNames[0]
        : playlistNames.length > 1
          ? `${playlistNames.length} playlists`
          : null);

    setActiveBatchRun({
      ids: itemsToRun.map((it) => it.id),
      playlistTitle: resolvedPlaylistTitle,
      dismissed: false,
    });
    onRunBatchItems(itemsToRun, globalFocusPrompt.trim(), profile);
  };

  const batchProgress = useMemo(() => {
    const trackedSet = new Set(activeBatchRun.ids);
    const trackedItems =
      trackedSet.size > 0
        ? queueItems.filter((item) => trackedSet.has(item.id))
        : isRunningBatch
          ? queueItems.filter((item) => item.status === 'analyzing' || item.status === 'queued')
          : [];

    const total = trackedItems.length;
    if (total === 0) return null;

    let completed = 0;
    let failed = 0;
    let queued = 0;
    let analyzing: BatchQueueItem | null = null;
    let detectedPlaylistTitle: string | null = activeBatchRun.playlistTitle;

    for (const item of trackedItems) {
      if (!detectedPlaylistTitle && item.playlistTitle) {
        detectedPlaylistTitle = item.playlistTitle;
      }
      if (item.status === 'ready') completed++;
      else if (item.status === 'error') failed++;
      else if (item.status === 'analyzing') analyzing = item;
      else queued++;
    }

    const processed = completed + failed;
    const isMultiSourceOrPlaylist = total >= 2 || Boolean(detectedPlaylistTitle);
    const showBar =
      isMultiSourceOrPlaylist &&
      !activeBatchRun.dismissed &&
      (isRunningBatch || processed > 0);

    if (!showBar) return null;

    const completedPct = Math.round((completed / total) * 100);
    const failedPct = Math.round((failed / total) * 100);
    const rawActivePct = analyzing ? Math.max(4, Math.round((0.45 / total) * 100)) : 0;
    const activePct = Math.min(rawActivePct, Math.max(0, 100 - completedPct - failedPct));
    const exactPercent = Math.min(100, Math.round((processed / total) * 100));

    return {
      total,
      completed,
      failed,
      queued,
      processed,
      analyzing,
      playlistTitle: detectedPlaylistTitle,
      completedPct,
      failedPct,
      activePct,
      exactPercent,
    };
  }, [activeBatchRun, queueItems, isRunningBatch]);

  const isSingleVideoInvalid = Boolean(
    parsedInput.enqueuableEntries.length === 1 &&
      singleVideoCheck &&
      singleVideoCheck.url === parsedInput.enqueuableEntries[0].canonicalUrl &&
      !singleVideoCheck.loading &&
      singleVideoCheck.result &&
      !singleVideoCheck.result.valid &&
      !manualTranscript.trim()
  );

  const enqueueUrls = (autoStartIfSingle: boolean) => {
    setInputNotice(null);
    const { enqueuableEntries, playlistEntries, invalidYoutubeEntries, invalidLines } = parsedInput;

    // If the user pasted only a playlist link and hit enter/submit, open playlist expansion
    if (enqueuableEntries.length === 0 && playlistEntries.length > 0 && invalidYoutubeEntries.length === 0) {
      const targetPlaylist = playlistEntries[0].canonicalPlaylistUrl || playlistEntries[0].rawUrl;
      void loadPlaylistMetadata(targetPlaylist);
      return;
    }

    if (invalidYoutubeEntries.length > 0 && enqueuableEntries.length === 0) {
      setInputNotice(
        invalidYoutubeEntries[0].validationError ||
          'El enlace de YouTube introducido no es válido o está incompleto.'
      );
      return;
    }

    if (isSingleVideoInvalid) {
      setInputNotice(
        singleVideoCheck?.error ||
          'Este video de YouTube no está accesible públicamente. Puedes pegar una transcripción manual si tienes acceso.'
      );
      return;
    }

    if (enqueuableEntries.length === 0) {
      if (invalidLines.length > 0) {
        setInputNotice('Introduce al menos una URL válida que empiece por http:// o https://.');
      }
      return;
    }

    const notices: string[] = [];
    if (invalidYoutubeEntries.length > 0) {
      notices.push(
        `Se omitieron ${invalidYoutubeEntries.length} enlace(s) de YouTube inválidos o incompletos.`
      );
    }
    if (invalidLines.length > 0) {
      notices.push(`Se omitieron ${invalidLines.length} entrada(s) que no son URLs válidas.`);
    }
    if (notices.length > 0) {
      setInputNotice(notices.join(' · '));
    }

    const freshEntries = enqueuableEntries.filter((entry) => {
      if (existingQueueUrlSet.has(entry.canonicalUrl.toLowerCase())) return false;
      if (entry.youtube.videoId && existingQueueUrlSet.has(`yt:${entry.youtube.videoId}`.toLowerCase())) {
        return false;
      }
      return true;
    });

    if (freshEntries.length === 0) {
      setInputNotice('Esos enlaces ya están en la cola de ingesta.');
      return;
    }

    const verifiedTitle =
      freshEntries.length === 1 &&
      singleVideoCheck?.url === freshEntries[0].canonicalUrl &&
      singleVideoCheck.result?.video?.title
        ? singleVideoCheck.result.video.channelName
          ? `${singleVideoCheck.result.video.title} · ${singleVideoCheck.result.video.channelName}`
          : singleVideoCheck.result.video.title
        : null;

    const newItems: BatchQueueItem[] = freshEntries.map((entry, idx) => ({
      id: `q_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      inputType: 'url',
      url: entry.canonicalUrl,
      displayLabel: idx === 0 && verifiedTitle ? verifiedTitle : entry.canonicalUrl,
      customFocus: '',
      manualTranscript: freshEntries.length === 1 ? manualTranscript.trim() : '',
      status: 'queued',
    }));

    onChangeQueueItems((prev) => [...prev, ...newItems]);
    setUrlInput('');
    setSingleVideoCheck(null);
    if (freshEntries.length === 1) {
      setManualTranscript('');
      setShowFallbackTranscript(false);
    }

    if (autoStartIfSingle && newItems.length === 1 && queuedItems.length === 0 && !isRunningBatch) {
      launchBatchRun([newItems[0]]);
    }
  };

  const handleConfirmPlaylistVideos = (autoStart: boolean) => {
    if (!playlistModal?.data) return;
    const chosenVideos = playlistModal.data.videos.filter((v) =>
      playlistModal.selectedIds.has(v.videoId)
    );
    if (chosenVideos.length === 0) {
      setInputNotice('Selecciona al menos un video de la lista para añadirlo a la cola.');
      return;
    }

    const freshVideos = chosenVideos.filter(
      (v) =>
        !existingQueueUrlSet.has(v.canonicalUrl.toLowerCase()) &&
        !existingQueueUrlSet.has(`yt:${v.videoId}`.toLowerCase())
    );

    if (freshVideos.length === 0) {
      setInputNotice('Todos los videos seleccionados ya están en la cola de ingesta.');
      return;
    }

    const sourcePlaylistTitle = playlistModal.data.title;
    const newItems: BatchQueueItem[] = freshVideos.map((v, idx) => ({
      id: `q_pl_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      inputType: 'url',
      url: v.canonicalUrl,
      displayLabel: v.channelName ? `${v.title} · ${v.channelName}` : v.title,
      customFocus: '',
      manualTranscript: '',
      status: 'queued',
      playlistTitle: sourcePlaylistTitle,
    }));

    onChangeQueueItems((prev) => [...prev, ...newItems]);
    setPlaylistModal(null);
    setUrlInput('');
    setSingleVideoCheck(null);
    setInputNotice(
      `Se añadieron ${newItems.length} video(s) de la playlist «${sourcePlaylistTitle}» a la cola.`
    );

    if (autoStart && !isRunningBatch) {
      launchBatchRun([...queuedItems, ...newItems], sourcePlaylistTitle);
    }
  };

  const handleSelectedFiles = async (fileList: FileList | File[]) => {
    setInputNotice(null);
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const oversized: string[] = [];
    const validFiles: File[] = [];
    for (const f of files) {
      if (f.size > 18 * 1024 * 1024) {
        oversized.push(f.name);
      } else {
        validFiles.push(f);
      }
    }

    const loadedPayloads: AnalyzeUploadPayload[] = [];
    const readErrors: string[] = [];
    for (const f of validFiles) {
      try {
        loadedPayloads.push(await readFileAsPayload(f));
      } catch (err) {
        readErrors.push(err instanceof Error ? err.message : f.name);
      }
    }

    if (oversized.length > 0 || readErrors.length > 0) {
      const msgs: string[] = [];
      if (oversized.length > 0) {
        msgs.push(`Superan el límite de 18 MB: ${oversized.join(', ')}`);
      }
      if (readErrors.length > 0) {
        msgs.push(`No se pudieron leer: ${readErrors.join(', ')}`);
      }
      setInputNotice(msgs.join(' · '));
    }

    if (loadedPayloads.length > 0) {
      const newItems: BatchQueueItem[] = loadedPayloads.map((payload, idx) => ({
        id: `q_${Date.now()}_f${idx}_${Math.random().toString(36).slice(2, 5)}`,
        inputType: 'file',
        filePayload: payload,
        displayLabel: payload.fileName,
        customFocus: '',
        manualTranscript: '',
        status: 'queued',
      }));
      onChangeQueueItems((prev) => [...prev, ...newItems]);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void handleSelectedFiles(e.dataTransfer.files);
    }
  };

  const updateQueueItem = (itemId: string, updater: (prev: BatchQueueItem) => BatchQueueItem) => {
    onChangeQueueItems((prev) => prev.map((it) => (it.id === itemId ? updater(it) : it)));
  };

  const updateActiveReview = (updater: (prev: PendingReviewItem) => PendingReviewItem) => {
    if (!activeReviewContainer) return;
    updateQueueItem(activeReviewContainer.id, (item) =>
      item.review ? { ...item, review: updater(item.review) } : item
    );
  };

  const handleRetryItem = (itemId: string) => {
    const existing = queueItems.find((q) => q.id === itemId);
    if (!existing) return;
    const resetItem: BatchQueueItem = {
      ...existing,
      status: 'queued',
      errorMessage: undefined,
    };
    updateQueueItem(itemId, () => resetItem);
    launchBatchRun([resetItem], existing.playlistTitle ?? null);
  };

  const handleStartAllQueued = () => {
    // If user typed URLs into the box and hit start without clicking "+ A la cola" first, absorb valid enqueuable ones
    let extraItems: BatchQueueItem[] = [];
    if (parsedInput.enqueuableEntries.length > 0 && !isSingleVideoInvalid) {
      const freshEntries = parsedInput.enqueuableEntries.filter(
        (entry) =>
          !existingQueueUrlSet.has(entry.canonicalUrl.toLowerCase()) &&
          !(
            entry.youtube.videoId &&
            existingQueueUrlSet.has(`yt:${entry.youtube.videoId}`.toLowerCase())
          )
      );
      if (freshEntries.length > 0) {
        extraItems = freshEntries.map((entry, idx) => ({
          id: `q_${Date.now()}_auto_${idx}_${Math.random().toString(36).slice(2, 5)}`,
          inputType: 'url',
          url: entry.canonicalUrl,
          displayLabel: entry.canonicalUrl,
          customFocus: '',
          manualTranscript: freshEntries.length === 1 ? manualTranscript.trim() : '',
          status: 'queued',
        }));
        onChangeQueueItems((prev) => [...prev, ...extraItems]);
        setUrlInput('');
        setSingleVideoCheck(null);
        setManualTranscript('');
        setShowFallbackTranscript(false);
      }
    }

    const itemsToRun = [...queuedItems, ...extraItems];
    if (itemsToRun.length === 0) {
      if (parsedInput.playlistEntries.length > 0) {
        const plUrl =
          parsedInput.playlistEntries[0].canonicalPlaylistUrl ||
          parsedInput.playlistEntries[0].rawUrl;
        void loadPlaylistMetadata(plUrl);
      }
      return;
    }
    launchBatchRun(itemsToRun);
  };

  return (
    <div className="space-y-8">
      {/* Capture Card */}
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Captura Rápida Multimodal y por Lotes
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Pega uno o varios enlaces (uno por línea) o arrastra varios documentos. Cada fuente se analiza de forma aislada.
              {' · '}
              <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                {activeLlmProfile.primary.provider}/{activeLlmProfile.primary.model}
                {activeLlmProfile.fallbacks.length > 0
                  ? ` (+${activeLlmProfile.fallbacks.length} respaldo)`
                  : ''}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {onSelectLlmProfile && llmProfiles.length > 0 && (
              <select
                aria-label="Perfil de modelo activo"
                value={activeLlmProfile.id}
                onChange={(e) => onSelectLlmProfile(e.target.value)}
                disabled={isRunningBatch}
                className="h-10 max-w-full border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                {llmProfiles.map((prof) => (
                  <option key={prof.id} value={prof.id}>
                    Perfil: {prof.name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex items-center gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setProfile('fast')}
                className={`min-h-[32px] px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  profile === 'fast'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Análisis rápido
              </button>
              <button
                type="button"
                onClick={() => setProfile('deep')}
                className={`min-h-[32px] px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  profile === 'deep'
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                Síntesis profunda
              </button>
            </div>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {/* Multi-URL input */}
          <div>
            <label
              htmlFor="batch-urls-input"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Enlaces de YouTube (videos o playlists), o artículos web (uno o varios, por línea)
            </label>
            <div className="mt-1.5 flex flex-col gap-3 sm:flex-row sm:items-stretch">
              <div className="relative min-w-0 flex-1">
                <textarea
                  id="batch-urls-input"
                  rows={2}
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter' &&
                      !e.shiftKey &&
                      !urlInput.includes('\n') &&
                      (parsedInput.enqueuableEntries.length === 1 ||
                        parsedInput.playlistEntries.length === 1) &&
                      queuedItems.length === 0
                    ) {
                      e.preventDefault();
                      enqueueUrls(true);
                    }
                  }}
                  placeholder="https://www.youtube.com/watch?v=... o https://articulo.com/ejemplo"
                  disabled={isRunningBatch}
                  className="block h-full min-h-[60px] w-full resize-y border border-slate-200 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <LinkIcon className="pointer-events-none absolute top-3.5 left-3.5 z-10 h-4 w-4 text-slate-400" />
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:justify-center sm:items-stretch sm:shrink-0">
                {parsedInput.enqueuableEntries.length === 0 &&
                parsedInput.playlistEntries.length > 0 ? (
                  <button
                    type="button"
                    disabled={isRunningBatch || Boolean(playlistModal?.loading)}
                    onClick={() => {
                      const plUrl =
                        parsedInput.playlistEntries[0].canonicalPlaylistUrl ||
                        parsedInput.playlistEntries[0].rawUrl;
                      void loadPlaylistMetadata(plUrl);
                    }}
                    className="inline-flex h-11 items-center justify-center gap-2 bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
                  >
                    <ListVideo className="h-4 w-4" />
                    {playlistModal?.loading ? 'Cargando lista...' : 'Cargar playlist'}
                  </button>
                ) : parsedInput.enqueuableEntries.length <= 1 && queuedItems.length === 0 ? (
                  <>
                    <button
                      type="button"
                      disabled={
                        isRunningBatch ||
                        parsedInput.enqueuableEntries.length === 0 ||
                        isSingleVideoInvalid
                      }
                      onClick={() => enqueueUrls(true)}
                      className="inline-flex h-11 items-center justify-center gap-2 bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
                    >
                      <Sparkles className="h-4 w-4" />
                      {isRunningBatch ? 'Analizando...' : 'Analizar enlace'}
                    </button>
                    {parsedInput.enqueuableEntries.length === 1 && (
                      <button
                        type="button"
                        disabled={isRunningBatch || isSingleVideoInvalid}
                        onClick={() => enqueueUrls(false)}
                        className="inline-flex h-9 items-center justify-center gap-1.5 border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Añadir a la cola
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={
                      isRunningBatch ||
                      parsedInput.enqueuableEntries.length === 0 ||
                      isSingleVideoInvalid
                    }
                    onClick={() => enqueueUrls(false)}
                    className="inline-flex h-11 items-center justify-center gap-2 bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
                  >
                    <Plus className="h-4 w-4" />
                    Añadir{' '}
                    {parsedInput.enqueuableEntries.length > 0
                      ? `${parsedInput.enqueuableEntries.length} a la cola`
                      : 'a la cola'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Live invalid non-URL feedback when user typed text that is not a valid URL */}
          {parsedInput.invalidLines.length > 0 &&
            parsedInput.enqueuableEntries.length === 0 &&
            parsedInput.playlistEntries.length === 0 &&
            parsedInput.invalidYoutubeEntries.length === 0 && (
              <div className="flex items-start gap-2.5 border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="break-words">
                  No se detectó una URL válida en{' '}
                  <span className="font-mono-tabular font-medium">
                    {parsedInput.invalidLines[0]}
                  </span>
                  . Pega un enlace web o de YouTube válido (por ejemplo{' '}
                  <span className="font-mono-tabular">https://...</span>).
                </p>
              </div>
            )}

          {/* Live YouTube invalid-link feedback */}
          {parsedInput.invalidYoutubeEntries.length > 0 && (
            <div className="flex items-start gap-2.5 border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                {parsedInput.invalidYoutubeEntries.map((inv, idx) => (
                  <p key={`${inv.rawUrl}-${idx}`} className="break-words">
                    <span className="font-mono-tabular break-all font-medium">{inv.rawUrl}</span>
                    {' · '}
                    {inv.validationError}
                  </p>
                ))}
              </div>
            </div>
          )}

          {/* Live single YouTube video validation & playlist expansion trigger */}
          {singleVideoCheck && (
            <div
              className={`flex flex-col gap-2.5 border px-3.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between ${
                singleVideoCheck.error && !singleVideoCheck.result?.valid
                  ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                  : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
              }`}
            >
              <div className="flex min-w-0 flex-1 items-start gap-2">
                {singleVideoCheck.loading ? (
                  <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-blue-700 dark:text-blue-400" />
                ) : singleVideoCheck.result?.valid ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-700 dark:text-red-400" />
                )}
                <div className="min-w-0 flex-1">
                  {singleVideoCheck.loading ? (
                    <span>Validando enlace de YouTube...</span>
                  ) : singleVideoCheck.result?.valid && singleVideoCheck.result.video ? (
                    <div className="space-y-0.5">
                      <p className="break-words font-semibold text-slate-900 dark:text-white">
                        {singleVideoCheck.result.video.title}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        YouTube verificado
                        {singleVideoCheck.result.video.channelName
                          ? ` · ${singleVideoCheck.result.video.channelName}`
                          : ''}
                        {singleVideoCheck.result.warning
                          ? ` · ${singleVideoCheck.result.warning}`
                          : ''}
                      </p>
                    </div>
                  ) : (
                    <p className="break-words">
                      {singleVideoCheck.error || 'No se pudo validar el video de YouTube.'}
                    </p>
                  )}
                </div>
              </div>

              {parsedInput.playlistEntries[0]?.canonicalPlaylistUrl && (
                <button
                  type="button"
                  disabled={isRunningBatch || Boolean(playlistModal?.loading)}
                  onClick={() =>
                    void loadPlaylistMetadata(
                      parsedInput.playlistEntries[0].canonicalPlaylistUrl!
                    )
                  }
                  className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 border border-blue-700 bg-white px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50 whitespace-nowrap dark:border-blue-500 dark:bg-slate-900 dark:text-blue-400 dark:hover:bg-slate-800"
                >
                  <ListVideo className="h-3.5 w-3.5" />
                  {playlistModal?.loading ? 'Cargando playlist...' : 'Expandir playlist completa'}
                </button>
              )}
            </div>
          )}

          {/* Notice if playlists were detected alongside other URLs */}
          {parsedInput.enqueuableEntries.length > 1 && parsedInput.playlistEntries.length > 0 && (
            <div className="flex flex-col gap-2 border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-slate-800 sm:flex-row sm:items-center sm:justify-between dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-slate-200">
              <div className="flex min-w-0 items-center gap-2">
                <ListVideo className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                <span className="break-words">
                  Se detectó {parsedInput.playlistEntries.length} lista(s) de reproducción de YouTube en tu entrada.
                </span>
              </div>
              <button
                type="button"
                disabled={isRunningBatch || Boolean(playlistModal?.loading)}
                onClick={() => {
                  const plUrl =
                    parsedInput.playlistEntries[0].canonicalPlaylistUrl ||
                    parsedInput.playlistEntries[0].rawUrl;
                  void loadPlaylistMetadata(plUrl);
                }}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 border border-blue-700 bg-white px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-500 dark:bg-slate-900 dark:text-blue-400"
              >
                Cargar playlist
              </button>
            </div>
          )}

          {/* Playlist Expansion & Multi-Video Selection Panel */}
          {playlistModal && (
            <div className="border border-slate-300 bg-slate-50/80 p-4 dark:border-slate-700 dark:bg-slate-950">
              <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-blue-700 dark:text-blue-400">
                    <ListVideo className="h-4 w-4 shrink-0" />
                    <span className="font-semibold">Lista de reproducción de YouTube</span>
                  </div>
                  {playlistModal.loading ? (
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Extrayendo metadatos y videos públicos de la playlist...
                    </p>
                  ) : playlistModal.data ? (
                    <>
                      <h3 className="mt-1 break-words text-base font-semibold text-slate-950 dark:text-white">
                        {playlistModal.data.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {playlistModal.data.channelName
                          ? `${playlistModal.data.channelName} · `
                          : ''}
                        <span className="font-mono-tabular">
                          {playlistModal.data.videos.length} video(s) detectado(s)
                        </span>
                        {playlistModal.data.totalReportedCount &&
                        playlistModal.data.totalReportedCount > playlistModal.data.videos.length
                          ? ` de ${playlistModal.data.totalReportedCount}`
                          : ''}
                        {' · '}
                        <span className="font-mono-tabular font-medium text-slate-800 dark:text-slate-200">
                          {playlistModal.selectedIds.size} seleccionado(s)
                        </span>
                      </p>
                    </>
                  ) : (
                    <p className="mt-1 break-words text-sm text-red-700 dark:text-red-400">
                      {playlistModal.error || 'No se pudo cargar la lista de reproducción.'}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  aria-label="Cerrar panel de playlist"
                  onClick={() => setPlaylistModal(null)}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center self-end border border-slate-200 bg-white text-slate-500 hover:text-slate-900 sm:self-auto dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {playlistModal.warning && (
                <p className="mt-2.5 text-xs text-amber-800 dark:text-amber-300">
                  {playlistModal.warning}
                </p>
              )}

              {playlistModal.loading && (
                <div className="mt-3 space-y-2 animate-pulse">
                  <div className="h-9 bg-slate-200/70 dark:bg-slate-800" />
                  <div className="h-9 bg-slate-200/70 dark:bg-slate-800" />
                  <div className="h-9 bg-slate-200/70 dark:bg-slate-800" />
                </div>
              )}

              {playlistModal.data && playlistModal.data.videos.length > 0 && (
                <>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const newOnly = new Set<string>();
                          for (const v of playlistModal.data!.videos) {
                            const saved = Boolean(findExistingSourceForUrl(v.canonicalUrl));
                            const queued = existingQueueUrlSet.has(`yt:${v.videoId}`.toLowerCase());
                            if (!saved && !queued) newOnly.add(v.videoId);
                          }
                          setPlaylistModal((p) => (p ? { ...p, selectedIds: newOnly } : p));
                        }}
                        className="border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        Solo nuevos
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPlaylistModal((p) =>
                            p && p.data
                              ? {
                                  ...p,
                                  selectedIds: new Set(p.data.videos.map((v) => v.videoId)),
                                }
                              : p
                          )
                        }
                        className="border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        Todos
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPlaylistModal((p) => (p ? { ...p, selectedIds: new Set() } : p))
                        }
                        className="border border-slate-200 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                      >
                        Ninguno
                      </button>
                    </div>
                  </div>

                  <div className="mt-2.5 max-h-72 divide-y divide-slate-200 overflow-y-auto border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                    {playlistModal.data.videos.map((vid, idx) => {
                      const saved = findExistingSourceForUrl(vid.canonicalUrl);
                      const queued = existingQueueUrlSet.has(`yt:${vid.videoId}`.toLowerCase());
                      const checked = playlistModal.selectedIds.has(vid.videoId);
                      return (
                        <label
                          key={vid.videoId}
                          className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const isChecked = e.target.checked;
                              setPlaylistModal((prev) => {
                                if (!prev) return prev;
                                const next = new Set(prev.selectedIds);
                                if (isChecked) next.add(vid.videoId);
                                else next.delete(vid.videoId);
                                return { ...prev, selectedIds: next };
                              });
                            }}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-blue-700"
                          />
                          <span className="mt-0.5 w-7 shrink-0 font-mono-tabular text-[11px] text-slate-400">
                            #{vid.index ?? idx + 1}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-xs font-medium text-slate-900 dark:text-slate-100">
                              {vid.title}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {vid.channelName && <span>{vid.channelName}</span>}
                              {vid.durationText && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono-tabular">{vid.durationText}</span>
                                </>
                              )}
                              {saved && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-amber-700 dark:text-amber-400">
                                    Ya en biblioteca ({saved.domainName ?? 'Semillero'})
                                  </span>
                                </>
                              )}
                              {queued && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-blue-700 dark:text-blue-400">
                                    Ya en cola
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
                    <button
                      type="button"
                      onClick={() => setPlaylistModal(null)}
                      className="inline-flex h-10 items-center justify-center border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isRunningBatch || playlistModal.selectedIds.size === 0}
                      onClick={() => handleConfirmPlaylistVideos(false)}
                      className="inline-flex h-10 items-center justify-center gap-1.5 border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Añadir {playlistModal.selectedIds.size} a la cola
                    </button>
                    <button
                      type="button"
                      disabled={isRunningBatch || playlistModal.selectedIds.size === 0}
                      onClick={() => handleConfirmPlaylistVideos(true)}
                      className="inline-flex h-10 items-center justify-center gap-1.5 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Analizar {playlistModal.selectedIds.size} ahora
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {liveInputDuplicate && (
            <div className="flex items-center gap-2 border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span className="break-words">
                Esta URL ya existe en tu biblioteca bajo «{liveInputDuplicate.title}» (
                {liveInputDuplicate.domainName ?? 'Semillero'}).
              </span>
            </div>
          )}

          {/* Global Focus Prompt */}
          <div>
            <label
              htmlFor="focus-prompt"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Intención y foco general del lote (opcional)
            </label>
            <input
              id="focus-prompt"
              type="text"
              value={globalFocusPrompt}
              onChange={(e) => setGlobalFocusPrompt(e.target.value)}
              disabled={isRunningBatch}
              placeholder="Ej.: Enfócate en patrones técnicos y métricas; evita marketing o precios (puedes anularlo por fuente en la cola)"
              className="mt-1.5 h-10 w-full border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          {/* Multi-file Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-start justify-between gap-4 border border-dashed px-4 py-4 transition-colors sm:flex-row sm:items-center sm:px-5 sm:py-5 ${
              isDragging
                ? 'border-blue-700 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/20'
                : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/60'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                <FileUp className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Arrastra aquí uno o varios documentos, PDFs, apuntes Markdown o imágenes
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Formatos: PDF · MD · TXT · DOCX · CSV · PNG / JPG / WEBP (máx. 18 MB por archivo)
                </p>
              </div>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_EXTENSIONS}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleSelectedFiles(e.target.files);
                  }
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={isRunningBatch}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" />
                Seleccionar archivos
              </button>
            </div>
          </div>

          {/* Single-link manual transcript helper (only when box has <=1 url and queue empty) */}
          {queuedItems.length === 0 && parsedInput.enqueuableEntries.length <= 1 && (
            <div>
              <button
                type="button"
                onClick={() => setShowFallbackTranscript((v) => !v)}
                className="text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
              >
                {showFallbackTranscript
                  ? 'Ocultar transcripción o notas manuales'
                  : '¿Video privado o contenido sin acceso público? Pegar transcripción manual'}
              </button>
              {showFallbackTranscript && (
                <textarea
                  rows={4}
                  value={manualTranscript}
                  onChange={(e) => setManualTranscript(e.target.value)}
                  placeholder="Pega aquí la transcripción o fragmentos clave del video/artículo..."
                  className="mt-2 w-full border border-slate-200 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                />
              )}
            </div>
          )}

          {inputNotice && (
            <div className="flex items-center justify-between gap-3 border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
              <span>{inputNotice}</span>
              <button
                type="button"
                onClick={() => setInputNotice(null)}
                className="font-semibold underline shrink-0"
              >
                Cerrar
              </button>
            </div>
          )}

          {/* Staging Queue (Batch List with Hybrid Per-Item Focus & Error Recovery) */}
          {stagingItems.length > 0 && (
            <div className="border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3 dark:border-slate-800">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Layers className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                    Cola de ingesta aislada ({stagingItems.length})
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Se analizarán de una en una sin mezclar información ni contexto entre sí.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!isRunningBatch && stagingItems.some((s) => s.status !== 'analyzing') && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeQueueItems((prev) => prev.filter((item) => item.status === 'ready'))
                      }
                      className="inline-flex h-9 items-center border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      Vaciar cola
                    </button>
                  )}

                  {(queuedItems.length > 0 || parsedInput.enqueuableEntries.length > 0) && (
                    <button
                      type="button"
                      disabled={isRunningBatch}
                      onClick={handleStartAllQueued}
                      className="inline-flex h-10 items-center gap-2 bg-blue-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {isRunningBatch
                        ? 'Analizando cola...'
                        : `Analizar lote (${queuedItems.length + parsedInput.enqueuableEntries.length})`}
                    </button>
                  )}
                </div>
              </div>

              {/* Warning when global focus applies to 2+ items without custom override */}
              {queuedItems.length >= 2 &&
                globalFocusPrompt.trim().length > 0 &&
                itemsUsingGlobalFocus > 0 && (
                  <div className="mt-3 flex items-start gap-2 border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      <strong>Foco general compartido:</strong> la intención superior se aplicará por separado a{' '}
                      {itemsUsingGlobalFocus === queuedItems.length
                        ? `todas las ${queuedItems.length} fuentes en espera`
                        : `${itemsUsingGlobalFocus} de las ${queuedItems.length} fuentes`}
                      . Si alguna trata otro tema, pulsa <strong>+ Foco propio</strong> en su fila.
                    </span>
                  </div>
                )}

              <div className="mt-3 divide-y divide-slate-200 border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {stagingItems.map((item) => {
                  const dup = item.url ? findExistingSourceForUrl(item.url) : null;
                  const hasCustomFocus = item.customFocus.trim().length > 0;
                  return (
                    <div key={item.id} className="p-3.5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono-tabular uppercase font-semibold text-slate-700 dark:text-slate-300">
                              {item.inputType === 'url'
                                ? 'URL'
                                : item.filePayload?.fileName.split('.').pop() || 'ARCHIVO'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {item.status === 'queued'
                                ? 'En espera'
                                : item.status === 'analyzing'
                                  ? 'Analizando de forma aislada...'
                                  : 'Error al analizar'}
                            </span>
                            {hasCustomFocus ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-blue-700 dark:text-blue-400">
                                  Con foco propio
                                </span>
                              </>
                            ) : globalFocusPrompt.trim() ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Hereda foco general</span>
                              </>
                            ) : null}
                          </div>

                          <p className="mt-0.5 break-all text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.displayLabel}
                          </p>

                          {dup && (
                            <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                              Aviso: esta URL ya está guardada en «{dup.title}».
                            </p>
                          )}

                          {item.status === 'error' && item.errorMessage && (
                            <p className="mt-1.5 text-xs text-red-700 dark:text-red-400">
                              {item.errorMessage}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {item.status !== 'analyzing' && (
                            <button
                              type="button"
                              onClick={() =>
                                updateQueueItem(item.id, (prev) => ({
                                  ...prev,
                                  showFocusEditor: !prev.showFocusEditor,
                                }))
                              }
                              className="inline-flex h-9 items-center border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              {item.showFocusEditor
                                ? 'Ocultar foco'
                                : hasCustomFocus
                                  ? 'Editar foco propio'
                                  : '+ Foco propio'}
                            </button>
                          )}

                          {item.status === 'error' && (
                            <>
                              {item.inputType === 'url' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateQueueItem(item.id, (prev) => ({
                                      ...prev,
                                      showTranscriptEditor: !prev.showTranscriptEditor,
                                    }))
                                  }
                                  className="inline-flex h-9 items-center border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                                >
                                  Transcripción
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isRunningBatch}
                                onClick={() => handleRetryItem(item.id)}
                                className="inline-flex h-9 items-center gap-1 bg-blue-700 px-2.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Reintentar
                              </button>
                            </>
                          )}

                          {item.status !== 'analyzing' && (
                            <button
                              type="button"
                              aria-label="Quitar fuente de la cola"
                              onClick={() =>
                                onChangeQueueItems((prev) => prev.filter((q) => q.id !== item.id))
                              }
                              className="flex h-9 w-9 items-center justify-center border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-700 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-red-950/30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {item.showFocusEditor && (
                        <div className="mt-2.5">
                          <input
                            type="text"
                            value={item.customFocus}
                            onChange={(e) =>
                              updateQueueItem(item.id, (prev) => ({
                                ...prev,
                                customFocus: e.target.value,
                              }))
                            }
                            placeholder="Intención específica para esta fuente (reemplaza al foco general)..."
                            className="h-9 w-full border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                      )}

                      {item.showTranscriptEditor && (
                        <div className="mt-2.5">
                          <textarea
                            rows={3}
                            value={item.manualTranscript}
                            onChange={(e) =>
                              updateQueueItem(item.id, (prev) => ({
                                ...prev,
                                manualTranscript: e.target.value,
                              }))
                            }
                            placeholder="Pega aquí la transcripción o contenido de respaldo y pulsa Reintentar..."
                            className="w-full border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Multi-source / Playlist batch progress bar */}
      {batchProgress && (
        <section
          aria-live="polite"
          className="border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2">
              {isRunningBatch ? (
                <RefreshCw className="h-4 w-4 shrink-0 animate-spin text-blue-700 dark:text-blue-400" />
              ) : batchProgress.failed > 0 ? (
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              )}
              <h3 className="min-w-0 break-words text-sm font-semibold text-slate-950 dark:text-white">
                {isRunningBatch
                  ? batchProgress.playlistTitle
                    ? `Procesando playlist: ${batchProgress.playlistTitle}`
                    : 'Procesando lote de fuentes'
                  : batchProgress.failed > 0
                    ? `Procesamiento finalizado con ${batchProgress.failed} error(es)`
                    : batchProgress.playlistTitle
                      ? `Playlist lista para revisión: ${batchProgress.playlistTitle}`
                      : 'Lote listo para revisión'}
              </h3>
            </div>

            <div className="flex items-center gap-3 self-start sm:self-auto shrink-0">
              <span className="font-mono-tabular text-xs font-semibold text-slate-800 dark:text-slate-200">
                {batchProgress.processed} de {batchProgress.total} ({batchProgress.exactPercent}%)
              </span>
              {!isRunningBatch && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveBatchRun((prev) => ({ ...prev, dismissed: true }))
                  }
                  aria-label="Ocultar barra de progreso"
                  className="text-xs font-medium text-slate-500 underline hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  Ocultar
                </button>
              )}
            </div>
          </div>

          <div
            role="progressbar"
            aria-label="Progreso de procesamiento de fuentes"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={batchProgress.exactPercent}
            className="mt-3 flex h-2.5 w-full overflow-hidden bg-slate-200 dark:bg-slate-800"
          >
            {batchProgress.completedPct > 0 && (
              <div
                style={{ width: `${batchProgress.completedPct}%` }}
                className="h-full bg-blue-700 transition-all duration-300 dark:bg-blue-500"
              />
            )}
            {batchProgress.failedPct > 0 && (
              <div
                style={{ width: `${batchProgress.failedPct}%` }}
                className="h-full bg-red-600 transition-all duration-300 dark:bg-red-500"
              />
            )}
            {batchProgress.activePct > 0 && (
              <div
                style={{ width: `${batchProgress.activePct}%` }}
                className="h-full animate-pulse bg-blue-400 transition-all duration-300 dark:bg-blue-400/75"
              />
            )}
          </div>

          <div className="mt-2.5 flex flex-col gap-1.5 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between dark:text-slate-400">
            <p className="min-w-0 truncate">
              {batchProgress.analyzing
                ? `Analizando ahora: ${batchProgress.analyzing.displayLabel}`
                : isRunningBatch
                  ? 'Preparando siguiente fuente...'
                  : batchProgress.failed > 0
                    ? 'Puedes revisar las tarjetas listas abajo y reintentar las que fallaron arriba.'
                    : 'Todas las fuentes se han analizado de forma aislada.'}
            </p>
            <p className="font-mono-tabular shrink-0 text-[11px] text-slate-500 dark:text-slate-400">
              Listas: {batchProgress.completed} · En cola: {batchProgress.queued} · Errores:{' '}
              {batchProgress.failed}
            </p>
          </div>
        </section>
      )}

      {/* Ready Review Tray (Sequential 1-by-1 with Batch Save All option) */}
      {pendingReview && activeReviewContainer && (
        <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
          {/* Batch Review Navigation Strip */}
          {readyItems.length > 1 && (
            <div className="mb-5 border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Revisando {resolvedReviewIndex + 1} de {readyItems.length} listas
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={resolvedReviewIndex <= 0}
                      onClick={() =>
                        setActiveReviewId(readyItems[resolvedReviewIndex - 1]?.id ?? null)
                      }
                      aria-label="Tarjeta anterior"
                      className="flex h-8 w-8 items-center justify-center border border-slate-200 bg-white text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={resolvedReviewIndex >= readyItems.length - 1}
                      onClick={() =>
                        setActiveReviewId(readyItems[resolvedReviewIndex + 1]?.id ?? null)
                      }
                      aria-label="Tarjeta siguiente"
                      className="flex h-8 w-8 items-center justify-center border border-slate-200 bg-white text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    onRequestSaveReviews(
                      readyItems
                        .map((item) => item.review)
                        .filter((r): r is PendingReviewItem => Boolean(r))
                    )
                  }
                  className="inline-flex h-9 items-center gap-1.5 bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <Check className="h-3.5 w-3.5" />
                  {isSaving
                    ? 'Sincronizando Drive...'
                    : `Guardar todo (${readyItems.length} listas)`}
                </button>
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {readyItems.map((item, idx) => {
                  const isCurrent = item.id === activeReviewContainer.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveReviewId(item.id)}
                      className={`max-w-[220px] truncate border px-2.5 py-1.5 text-xs transition-colors ${
                        isCurrent
                          ? 'border-blue-700 bg-white font-semibold text-blue-700 dark:border-blue-500 dark:bg-slate-900 dark:text-blue-400'
                          : 'border-slate-200 bg-white/60 text-slate-600 hover:bg-white dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400'
                      }`}
                    >
                      {idx + 1}. {item.review?.editedTitle || item.displayLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono-tabular uppercase">{pendingReview.analysis.kind}</span>
                <span aria-hidden="true">·</span>
                <span>{pendingReview.analysis.author}</span>
                <span aria-hidden="true">·</span>
                <span className="break-all">Motor: {pendingReview.analysis.providerUsed}</span>
              </div>
              <input
                type="text"
                value={pendingReview.editedTitle}
                onChange={(e) =>
                  updateActiveReview((prev) => ({ ...prev, editedTitle: e.target.value }))
                }
                className="mt-1.5 w-full max-w-2xl border-b border-transparent bg-transparent text-xl font-bold text-slate-950 hover:border-slate-300 focus:border-blue-700 focus:outline-none dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <button
                type="button"
                onClick={() => {
                  onChangeQueueItems((prev) =>
                    prev.filter((q) => q.id !== activeReviewContainer.id)
                  );
                }}
                disabled={isSaving}
                className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Descartar
              </button>
              <button
                type="button"
                onClick={() => onRequestSaveReviews([pendingReview])}
                disabled={isSaving}
                className="inline-flex h-10 items-center gap-1.5 bg-blue-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Check className="h-4 w-4" />
                {isSaving
                  ? 'Sincronizando Drive...'
                  : readyItems.length > 1
                    ? 'Confirmar y siguiente'
                    : 'Confirmar y Guardar en Drive'}
              </button>
            </div>
          </div>

          {/* Transparent 3-Way Evaluation */}
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="min-w-0 space-y-4 lg:col-span-5">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Evaluación temática en 3 vías
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  {pendingReview.analysis.decisionReason}
                </p>
                <p className="mt-1.5 font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                  Afinidad máx.: {pendingReview.analysis.topAffinityScore}/100 · Especificidad:{' '}
                  {pendingReview.analysis.topicSpecificity}/100 · Rigor:{' '}
                  {index.schemaConfig.strictness}
                </p>
              </div>

              {/* Action selector (Assign / New Domain / Seedbed) */}
              <div className="grid grid-cols-3 gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
                <button
                  type="button"
                  disabled={index.schemaConfig.domains.length === 0}
                  onClick={() =>
                    updateActiveReview((prev) => ({
                      ...prev,
                      chosenAction: 'assigned',
                      selectedDomainId:
                        prev.selectedDomainId || index.schemaConfig.domains[0]?.id || '',
                    }))
                  }
                  className={`min-h-[38px] px-2 py-2 text-xs font-medium transition-colors disabled:opacity-40 ${
                    pendingReview.chosenAction === 'assigned'
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Ámbito existente
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveReview((prev) => ({ ...prev, chosenAction: 'new_domain' }))
                  }
                  className={`min-h-[38px] px-2 py-2 text-xs font-medium transition-colors ${
                    pendingReview.chosenAction === 'new_domain'
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Crear ámbito
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveReview((prev) => ({ ...prev, chosenAction: 'seedbed' }))
                  }
                  className={`min-h-[38px] px-2 py-2 text-xs font-medium transition-colors ${
                    pendingReview.chosenAction === 'seedbed'
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Enviar a Semillero
                </button>
              </div>

              {pendingReview.chosenAction === 'assigned' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Ámbito destino
                  </label>
                  <select
                    value={pendingReview.selectedDomainId}
                    onChange={(e) =>
                      updateActiveReview((prev) => ({
                        ...prev,
                        selectedDomainId: e.target.value,
                      }))
                    }
                    className="mt-1 h-10 w-full min-w-0 border border-slate-200 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    {index.schemaConfig.domains.map((d: DomainCategory) => (
                      <option key={d.id} value={d.id}>
                        {d.name} (Notebook: {d.notebookName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {pendingReview.chosenAction === 'new_domain' && (
                <div className="space-y-2.5 border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Nombre del nuevo ámbito
                    </label>
                    <input
                      type="text"
                      value={pendingReview.newDomainName}
                      onChange={(e) =>
                        updateActiveReview((prev) => ({
                          ...prev,
                          newDomainName: e.target.value,
                        }))
                      }
                      className="mt-1 h-9 w-full border border-slate-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Descripción para guiar futuras clasificaciones
                    </label>
                    <textarea
                      rows={2}
                      value={pendingReview.newDomainDescription}
                      onChange={(e) =>
                        updateActiveReview((prev) => ({
                          ...prev,
                          newDomainDescription: e.target.value,
                        }))
                      }
                      className="mt-1 w-full border border-slate-200 bg-white p-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              {pendingReview.chosenAction === 'seedbed' && (
                <div className="border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  Se guardará su ficha completa en <span className="font-mono-tabular">/sources/semillero</span> junto con estas sugerencias hasta que decidas promoverlo o se forme un clúster con otras fuentes.
                </div>
              )}

              {pendingReview.analysis.candidates.length > 0 && (
                <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Candidatos evaluados
                  </p>
                  <div className="mt-2 space-y-2">
                    {pendingReview.analysis.candidates.map((cand) => (
                      <div
                        key={cand.domainId}
                        className="flex items-start justify-between gap-2 text-xs"
                      >
                        <div>
                          <button
                            type="button"
                            onClick={() =>
                              updateActiveReview((prev) => ({
                                ...prev,
                                chosenAction: 'assigned',
                                selectedDomainId: cand.domainId,
                              }))
                            }
                            className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                          >
                            {cand.domainName}
                          </button>
                          <p className="text-slate-500 dark:text-slate-400">{cand.reason}</p>
                        </div>
                        <span className="shrink-0 font-mono-tabular font-semibold text-slate-800 dark:text-slate-200">
                          {cand.affinityScore}/100
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Editable Tags */}
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Etiquetas detectadas
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                  {pendingReview.editedTags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 font-mono-tabular text-slate-700 dark:text-slate-300"
                    >
                      <span>{tag}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveReview((prev) => ({
                            ...prev,
                            editedTags: prev.editedTags.filter((t) => t !== tag),
                          }))
                        }
                        className="flex h-6 w-6 items-center justify-center text-slate-400 hover:text-red-600"
                        aria-label={`Quitar etiqueta ${tag}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    placeholder="Añadir etiqueta..."
                    className="h-9 min-w-0 flex-1 border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newTagInput.trim().replace(/^#/, '');
                      if (!clean) return;
                      updateActiveReview((prev) => ({
                        ...prev,
                        editedTags: Array.from(new Set([...prev.editedTags, clean])),
                      }));
                      setNewTagInput('');
                    }}
                    className="inline-flex h-9 items-center gap-1 border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Plus className="h-3 w-3" /> Añadir
                  </button>
                </div>
              </div>

              {/* Editable Cross-Domain Wikilinks */}
              <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Enlaces Wiki transversales ([[concepto]])
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                  {pendingReview.editedWikilinks.map((link) => (
                    <span
                      key={link}
                      className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400"
                    >
                      <span>[[{link}]]</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveReview((prev) => ({
                            ...prev,
                            editedWikilinks: prev.editedWikilinks.filter((l) => l !== link),
                          }))
                        }
                        aria-label={`Quitar enlace ${link}`}
                        className="flex h-6 w-6 items-center justify-center text-slate-400 hover:text-red-600"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={newLinkInput}
                    onChange={(e) => setNewLinkInput(e.target.value)}
                    placeholder="Añadir concepto puente..."
                    className="h-9 min-w-0 flex-1 border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newLinkInput.trim().replace(/^\[\[|\]\]$/g, '');
                      if (!clean) return;
                      updateActiveReview((prev) => ({
                        ...prev,
                        editedWikilinks: Array.from(new Set([...prev.editedWikilinks, clean])),
                      }));
                      setNewLinkInput('');
                    }}
                    className="inline-flex h-9 items-center gap-1 border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  >
                    <Plus className="h-3 w-3" /> Enlazar
                  </button>
                </div>
              </div>
            </div>

            {/* Right column: Summary + Wiki compilation preview */}
            <div className="min-w-0 space-y-4 border-t border-slate-200 pt-4 lg:col-span-7 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6 dark:border-slate-800">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Síntesis editable para /sources
                </label>
                <textarea
                  rows={6}
                  value={pendingReview.editedSummary}
                  onChange={(e) =>
                    updateActiveReview((prev) => ({ ...prev, editedSummary: e.target.value }))
                  }
                  className="mt-1.5 w-full border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Páginas en /wiki que se crearán o fusionarán conscientemente (
                  {pendingReview.analysis.wikiUpdates.length})
                </p>
                <div className="mt-2 space-y-3">
                  {pendingReview.analysis.wikiUpdates.map((wu) => {
                    const cleanSlug = slugifyText(wu.slug || wu.title);
                    const matchedExisting = index.wikiPages.find(
                      (p) =>
                        p.slug === cleanSlug || p.title.toLowerCase() === wu.title.toLowerCase()
                    );
                    const isExistingMerge = wu.isExisting || Boolean(matchedExisting);
                    const targetSlug = matchedExisting?.slug ?? cleanSlug;

                    return (
                      <div
                        key={wu.slug}
                        className="min-w-0 border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              {matchedExisting?.title ?? wu.title}
                            </span>
                            <span className="ml-2 break-all font-mono-tabular text-slate-500 dark:text-slate-400">
                              {isExistingMerge
                                ? 'Fusión consciente sobre página existente'
                                : 'Nueva página Wiki'}{' '}
                              · {targetSlug}.md
                            </span>
                          </div>
                          {isExistingMerge && onRecomputeWikiMerge && (
                            <button
                              type="button"
                              disabled={wu.mergeStatus === 'pending' || isSaving}
                              onClick={() =>
                                onRecomputeWikiMerge(activeReviewContainer.id, wu.slug)
                              }
                              className="inline-flex h-8 shrink-0 items-center gap-1.5 border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              <RefreshCw
                                className={`h-3 w-3 shrink-0 ${
                                  wu.mergeStatus === 'pending' ? 'animate-spin' : ''
                                }`}
                              />
                              <span>Re-sintetizar fusión</span>
                            </button>
                          )}
                        </div>

                        {isExistingMerge && wu.mergeStatus === 'pending' && (
                          <div className="mt-2.5 flex items-center gap-2 border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300">
                            <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                            <span>
                              Leyendo página previa en Drive y preparando síntesis consciente...
                            </span>
                          </div>
                        )}

                        {isExistingMerge && wu.mergeError && (
                          <div className="mt-2.5 flex items-start gap-2 border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>
                              No se pudo previsualizar la fusión ({wu.mergeError}). Se reintentará
                              al guardar en Drive.
                            </span>
                          </div>
                        )}

                        {isExistingMerge && wu.mergeChangeSummary && (
                          <p className="mt-2.5 border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                            <strong className="font-semibold text-slate-900 dark:text-slate-100">
                              Síntesis de fusión:
                            </strong>{' '}
                            {wu.mergeChangeSummary}
                          </p>
                        )}

                        {wu.mergeContradictions && wu.mergeContradictions.length > 0 && (
                          <div className="mt-2.5 space-y-2">
                            {wu.mergeContradictions.map((c, cIdx) => {
                              const isConflict = c.severity === 'conflict';
                              return (
                                <div
                                  key={`${wu.slug}-c-${cIdx}`}
                                  className={`border px-3 py-2.5 text-xs ${
                                    isConflict
                                      ? 'border-red-200 bg-red-50/70 text-red-900 dark:border-red-900/60 dark:bg-red-950/20 dark:text-red-200'
                                      : 'border-amber-200 bg-amber-50/70 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200'
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5 font-semibold">
                                    {isConflict ? (
                                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                    ) : (
                                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                    )}
                                    <span>
                                      {isConflict ? 'Conflicto detectado' : 'Matiz de criterio'}
                                    </span>
                                  </div>
                                  <p className="mt-1 leading-relaxed">
                                    <strong>Página previa:</strong> {c.existingClaim}
                                  </p>
                                  <p className="mt-0.5 leading-relaxed">
                                    <strong>Nueva fuente:</strong> {c.incomingClaim}
                                  </p>
                                  <p className="mt-0.5 leading-relaxed opacity-90">
                                    <strong>Criterio de integración:</strong> {c.resolutionNote}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="mt-2.5 text-xs text-slate-600 dark:text-slate-400">
                          <MarkdownView
                            markdown={wu.mergedPreviewMarkdown ?? wu.markdownSectionToAppend}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
