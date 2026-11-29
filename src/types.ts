export type SourceKind =
  | 'youtube'
  | 'web'
  | 'pdf'
  | 'markdown'
  | 'text'
  | 'docx'
  | 'image';

export type TriageStatus = 'assigned' | 'seedbed';

export type ThreeWayDecision = 'assigned' | 'new_domain' | 'seedbed';

export type StrictnessMode = 'conservative' | 'balanced' | 'proactive';

export type CrossLinkPolicy = 'consolidated_only' | 'broad_discovery';

export type AnalysisProfile = 'fast' | 'deep';

export type SummaryGranularity = 'executive' | 'detailed';

export type NotebookSyncBehavior = 'manual' | 'prompt_after_save';

export type LLMProviderChoice =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'ollama'
  | 'openai_compatible';

export type ModelEffortLevel = 'low' | 'balanced' | 'high';

export interface ModelEndpointSpec {
  provider: LLMProviderChoice;
  model: string;
  baseUrl?: string;
  effort?: ModelEffortLevel;
}

export interface LLMProfile {
  id: string;
  name: string;
  description?: string;
  primary: ModelEndpointSpec;
  fallbacks: ModelEndpointSpec[];
}

export interface LLMPreferences {
  provider: LLMProviderChoice;
  geminiModel?: string;
  openaiModel?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
}

export interface WorkspaceRef {
  workspaceId: string;
  name: string;
  rootFolderId: string;
  parentFolderId: string;
  parentFolderName: string;
  type: 'personal' | 'shared';
  hydratedFromExisting: boolean;
  sourcesFolderId: string;
  wikiFolderId: string;
  notebooksFolderId: string;
  seedbedFolderId: string;
}

export interface RecentVaultEntry {
  rootFolderId: string;
  name: string;
  parentFolderId: string;
  parentFolderName: string;
  lastUsedAt: string;
}

export interface DomainCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  keywords: string[];
  notebookName: string;
  notebookDocId?: string;
  notebookDocUpdatedAt?: string;
  createdAt: string;
}

export interface SchemaConfig {
  strictness: StrictnessMode;
  crossLinkPolicy: CrossLinkPolicy;
  analysisProfile: AnalysisProfile;
  summaryGranularity: SummaryGranularity;
  outputLanguage: 'es' | 'en';
  includeObsidianFrontmatter: boolean;
  globalExclusions: string;
  notebookSyncBehavior: NotebookSyncBehavior;
  maxSourcesPerNotebookDoc: number;
  activeLlmProfileId?: string;
  llmProfiles?: LLMProfile[];
  llmPreferences?: LLMPreferences;
  domains: DomainCategory[];
}

export interface AffinityCandidate {
  domainId: string;
  domainName: string;
  affinityScore: number;
  reason: string;
}

export interface RawSource {
  id: string;
  kind: SourceKind;
  origin: string; // URL or original filename
  mimeType: string;
  dedupeKey: string;
  title: string;
  author: string;
  capturedAt: string;
  addedBy: string;
  focusPrompt?: string;
  triageStatus: TriageStatus;
  domainId: string | null;
  domainName: string | null;
  affinityScore: number;
  decisionReason: string;
  suggestedCandidates: AffinityCandidate[];
  proposedNewDomainName?: string;
  tags: string[];
  entities: string[];
  oneLineSummary: string;
  fullSummary: string;
  keyTakeaways: string[];
  wikilinks: string[];
  sourceMarkdownFileId: string;
  sourceMarkdownPath: string;
  sourceMarkdownModifiedTime?: string;
  attachmentFileId?: string;
  attachmentFileName?: string;
}

export interface WikiPage {
  id: string;
  slug: string;
  title: string;
  domainIds: string[];
  domainNames: string[];
  oneLineSummary: string;
  tags: string[];
  entities: string[];
  wikilinks: string[];
  sourceIds: string[];
  driveFileId: string;
  filePath: string;
  modifiedTime?: string;
  etag?: string;
  updatedAt: string;
  contentPreview?: string;
}

export interface WikiIndex {
  version: number;
  updatedAt: string;
  workspaceName: string;
  sources: RawSource[];
  wikiPages: WikiPage[];
  schemaConfig: SchemaConfig;
}

export interface AnalyzeUploadPayload {
  fileName: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  sizeBytes: number;
}

export interface AnalyzeRequest {
  inputType: 'url' | 'file';
  url?: string;
  file?: AnalyzeUploadPayload;
  focusPrompt?: string;
  manualTranscript?: string;
  schemaConfig: SchemaConfig;
  existingWikiSummaries: Array<{
    slug: string;
    title: string;
    domainNames: string[];
    oneLineSummary: string;
  }>;
  seedbedCount: number;
}

export interface WikiUpdateDraft {
  slug: string;
  title: string;
  isExisting: boolean;
  oneLineSummary: string;
  domainNames: string[];
  tags: string[];
  entities: string[];
  wikilinks: string[];
  markdownSectionToAppend: string;
  fullDraftMarkdown: string;
}

export interface AnalyzeResult {
  kind: SourceKind;
  origin: string;
  mimeType: string;
  dedupeKey: string;
  title: string;
  author: string;
  recommendedAction: ThreeWayDecision;
  topAffinityScore: number;
  topicSpecificity: number;
  decisionReason: string;
  candidates: AffinityCandidate[];
  proposedNewDomain?: {
    name: string;
    description: string;
    keywords: string[];
    notebookName: string;
  };
  tags: string[];
  entities: string[];
  oneLineSummary: string;
  fullSummary: string;
  keyTakeaways: string[];
  wikilinks: string[];
  wikiUpdates: WikiUpdateDraft[];
  sourceMarkdownBody: string;
  providerUsed: string;
}

export interface ClusterProposal {
  proposedDomainName: string;
  description: string;
  keywords: string[];
  sourceIds: string[];
  rationale: string;
}

export interface RetrievedDocCandidate {
  id: string;
  docType: 'wiki' | 'source';
  title: string;
  domainLabel: string;
  oneLineSummary: string;
  tags: string[];
  driveFileId: string;
  modifiedTime?: string;
  bm25Score: number;
  matchedTerms: string[];
  viaHop?: string;
  loadedFromCache?: boolean;
}

export interface QACitation {
  id: string;
  docType: 'wiki' | 'source';
  title: string;
  quoteOrSupport: string;
}

export interface QAResponse {
  answerMarkdown: string;
  citations: QACitation[];
  crossDomainInsights: string[];
  providerUsed: string;
}

export interface ProviderStatusInfo {
  provider: LLMProviderChoice;
  fastModel: string;
  deepModel: string;
  supportsNativeYouTube: boolean;
  supportsNativePdf: boolean;
  hasGeminiKey: boolean;
  hasOpenAIKey: boolean;
  hasAnthropicKey: boolean;
  defaultOllamaUrl: string;
  defaultOllamaModel: string;
}

export interface ProviderTestResult {
  ok: boolean;
  provider: LLMProviderChoice;
  model: string;
  latencyMs: number;
  message: string;
  discoveredModels?: string[];
}

export type YouTubeLinkKind =
  | 'video'
  | 'playlist'
  | 'video_in_playlist'
  | 'invalid_youtube'
  | 'non_youtube';

export interface YouTubeVideoMetadata {
  videoId: string;
  canonicalUrl: string;
  title: string;
  channelName?: string;
  durationText?: string;
  thumbnailUrl?: string;
  index?: number;
}

export interface YouTubePlaylistMetadata {
  playlistId: string;
  playlistUrl: string;
  title: string;
  channelName?: string;
  totalReportedCount?: number;
  truncated?: boolean;
  videos: YouTubeVideoMetadata[];
}

export interface YouTubeMetadataResponse {
  valid: boolean;
  kind: 'video' | 'playlist' | 'video_in_playlist';
  canonicalUrl: string;
  video?: YouTubeVideoMetadata;
  playlist?: YouTubePlaylistMetadata;
  warning?: string;
  error?: string;
}

