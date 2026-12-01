import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import mammoth from 'mammoth';
import type {
  AffinityCandidate,
  AnalyzeRequest,
  AnalyzeResult,
  ClusterProposal,
  LLMPreferences,
  LLMProfile,
  ModelEffortLevel,
  ModelEndpointSpec,
  ProviderStatusInfo,
  ProviderTestResult,
  QAResponse,
  RawSource,
  SchemaConfig,
  SemanticLintPageInput,
  SemanticLintResponse,
  SourceKind,
  StrictnessMode,
  ThreeWayDecision,
  WikiLintIssue,
  WikiMergeContradiction,
  WikiMergeRequest,
  WikiMergeResult,
} from '../src/types.ts';
import { getActiveLLMProfile, normalizeGeminiModelId } from '../src/services/markdownUtils.ts';
import { classifyYouTubeUrl } from '../src/services/youtubeUtils.ts';

export interface QADocumentInput {
  id: string;
  docType: 'wiki' | 'source';
  title: string;
  domainLabel: string;
  content: string;
}

export interface LLMProvider {
  getStatus(): ProviderStatusInfo;
  analyzeResource(req: AnalyzeRequest): Promise<AnalyzeResult>;
  detectSeedbedClusters(
    seedbedSources: RawSource[],
    schemaConfig: SchemaConfig
  ): Promise<ClusterProposal[]>;
  answerWikiQuestion(
    question: string,
    documents: QADocumentInput[],
    language: 'es' | 'en'
  ): Promise<QAResponse>;
  mergeWikiPage(req: WikiMergeRequest): Promise<WikiMergeResult>;
  auditWikiSemantics(
    pages: SemanticLintPageInput[],
    language: 'es' | 'en'
  ): Promise<SemanticLintResponse>;
}

const STRICTNESS_THRESHOLDS: Record<
  StrictnessMode,
  { assignMin: number; newDomainMaxTop: number; newDomainMinSpec: number; tieDelta: number }
> = {
  conservative: { assignMin: 82, newDomainMaxTop: 35, newDomainMinSpec: 75, tieDelta: 15 },
  balanced: { assignMin: 72, newDomainMaxTop: 42, newDomainMinSpec: 68, tieDelta: 12 },
  proactive: { assignMin: 60, newDomainMaxTop: 50, newDomainMinSpec: 58, tieDelta: 8 },
};

export function resolveThreeWayDecision(
  candidates: AffinityCandidate[],
  topicSpecificity: number,
  strictness: StrictnessMode,
  hasExistingDomains: boolean
): {
  decision: ThreeWayDecision;
  topScore: number;
  ruleExplanation: string;
} {
  const sorted = [...candidates].sort((a, b) => b.affinityScore - a.affinityScore);
  const top1 = sorted[0]?.affinityScore ?? 0;
  const top2 = sorted[1]?.affinityScore ?? 0;
  const rules = STRICTNESS_THRESHOLDS[strictness];

  if (!hasExistingDomains) {
    if (topicSpecificity >= rules.newDomainMinSpec) {
      return {
        decision: 'new_domain',
        topScore: 0,
        ruleExplanation:
          `Arranque en frío: especificidad temática (${topicSpecificity}/100 ≥ ${rules.newDomainMinSpec}) suficiente para inaugurar tu primer ámbito.`,
      };
    }
    return {
      decision: 'seedbed',
      topScore: 0,
      ruleExplanation:
        `Arranque en frío: especificidad (${topicSpecificity}/100 < ${rules.newDomainMinSpec}) aún exploratoria; se sugiere incubar en el Semillero.`,
    };
  }

  const isTie = sorted.length >= 2 && top1 < 85 && top1 - top2 < rules.tieDelta;

  if (top1 >= rules.assignMin && !isTie) {
    return {
      decision: 'assigned',
      topScore: top1,
      ruleExplanation:
        `Afinidad alta con "${sorted[0].domainName}" (${top1}/100 ≥ umbral ${rules.assignMin} del modo ${strictness}).`,
    };
  }

  if (top1 < rules.newDomainMaxTop && topicSpecificity >= rules.newDomainMinSpec) {
    return {
      decision: 'new_domain',
      topScore: top1,
      ruleExplanation:
        `Baja afinidad con ámbitos existentes (${top1}/100 < ${rules.newDomainMaxTop}) y tema bien delimitado (${topicSpecificity}/100 ≥ ${rules.newDomainMinSpec}).`,
    };
  }

  if (isTie) {
    return {
      decision: 'seedbed',
      topScore: top1,
      ruleExplanation:
        `Empate cercano entre "${sorted[0].domainName}" (${top1}) y "${sorted[1].domainName}" (${top2}); se envía al Semillero para tu decisión.`,
    };
  }

  return {
    decision: 'seedbed',
    topScore: top1,
    ruleExplanation:
      `Zona intermedia de afinidad (${top1}/100) o tema transversal; se guarda en el Semillero con candidatos sugeridos.`,
  };
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 64) || 'nota';
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const classified = classifyYouTubeUrl(rawUrl);
  return classified.videoId ?? null;
}

async function fetchYouTubeOEmbed(url: string): Promise<{ title?: string; author?: string }> {
  try {
    const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
    const res = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return {};
    const data = (await res.json()) as { title?: string; author_name?: string };
    return { title: data.title, author: data.author_name };
  } catch {
    return {};
  }
}

async function fetchWebPageText(url: string): Promise<{ title?: string; text: string }> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SynapseWiki/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { text: '' };
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    const cleaned = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 28000);
    return {
      title: titleMatch?.[1]?.replace(/\s+/g, ' ').trim(),
      text: cleaned,
    };
  } catch {
    return { text: '' };
  }
}

function detectFileKind(fileName: string, mimeType: string): SourceKind {
  const lower = fileName.toLowerCase();
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || mimeType === 'text/markdown') {
    return 'markdown';
  }
  if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'docx';
  }
  if (mimeType.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(lower)) {
    return 'image';
  }
  return 'text';
}

function buildSystemInstruction(schemaConfig: SchemaConfig): string {
  const langLabel = schemaConfig.outputLanguage === 'en' ? 'English' : 'Spanish (Español)';
  const granularityHint =
    schemaConfig.summaryGranularity === 'detailed'
      ? 'Detailed synthesis with concrete sections, examples, timestamps (for videos) or section references (for documents).'
      : 'Concise executive synthesis focused on core principles and actionable takeaways.';
  const crossLinkHint =
    schemaConfig.crossLinkPolicy === 'broad_discovery'
      ? 'Actively surface cross-disciplinary bridge concepts ([[wikilinks]]) that connect this source with seemingly unrelated existing domains.'
      : 'Prefer linking only to well-established existing Wiki concepts or clearly foundational concepts.';

  return [
    'You are the Knowledge Triage & Karpathy Wiki Compiler for Synapse Wiki.',
    `Output all prose, summaries, tags, and Wiki pages in ${langLabel}.`,
    granularityHint,
    crossLinkHint,
    schemaConfig.globalExclusions?.trim()
      ? `GLOBAL EXCLUSIONS (do NOT extract or include): ${schemaConfig.globalExclusions.trim()}`
      : '',
    'For affinityScore (0-100): score honestly against each existing domain description and keywords. Do NOT inflate scores if a source belongs to an unrelated discipline.',
    'For topicSpecificity (0-100): score how cohesive and well-defined the core topic is as its own standalone subject.',
    'Keep JSON strictly valid matching the provided schema.',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildAnalysisPromptText(
  req: AnalyzeRequest,
  extractedContextText: string,
  oembedHint: { title?: string; author?: string }
): string {
  const domainsList =
    req.schemaConfig.domains.length > 0
      ? req.schemaConfig.domains
          .map(
            (d) =>
              `- id: "${d.id}" | name: "${d.name}" | description: "${d.description}" | keywords: [${d.keywords.join(', ')}]`
          )
          .join('\n')
      : '(Ningún ámbito creado todavía — arranque en frío)';

  const wikiCatalog =
    req.existingWikiSummaries.length > 0
      ? req.existingWikiSummaries
          .slice(0, 60)
          .map(
            (w) =>
              `- [[${w.title}]] (slug: ${w.slug}, ámbitos: ${w.domainNames.join(', ')}) — ${w.oneLineSummary}`
          )
          .join('\n')
      : '(La Wiki aún no tiene páginas de concepto)';

  return [
    'Analiza la fuente proporcionada y devuelve el JSON estructurado.',
    req.focusPrompt?.trim()
      ? `INTENCIÓN Y FOCO DEL USUARIO (PRIORIDAD MÁXIMA): ${req.focusPrompt.trim()}`
      : 'Sin restricción puntual adicional del usuario.',
    oembedHint.title ? `Título detectado: ${oembedHint.title}` : '',
    oembedHint.author ? `Autor/Canal detectado: ${oembedHint.author}` : '',
    req.manualTranscript?.trim()
      ? `Transcripción / notas aportadas manualmente:\n${req.manualTranscript.trim().slice(0, 28000)}`
      : '',
    extractedContextText ? `Contenido extraído de la fuente:\n${extractedContextText}` : '',
    '',
    'ÁMBITOS EXISTENTES:',
    domainsList,
    '',
    'PÁGINAS EXISTENTES EN /wiki (úsalas para [[wikilinks]] transversales cuando aplique):',
    wikiCatalog,
    '',
    'Instrucciones de compilación:',
    '1. Evalúa cada ámbito existente relevante en domainCandidates (hasta 3, con affinityScore 0-100 y reason breve).',
    '2. Propón un nuevo ámbito en proposedNewDomain por si se requiere crear una nueva categoría específica.',
    '3. Genera 3-6 etiquetas limpias (sin #), 2-5 entidades/conceptos clave, oneLineSummary (1 frase densa para búsqueda BM25), fullSummary (Markdown), keyTakeaways (3-6 puntos) y 1-3 actualizaciones de páginas para /wiki (wikiUpdates) usando [[wikilinks]].',
  ]
    .filter(Boolean)
    .join('\n');
}

const ANALYZE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Clean descriptive title of the source.' },
    author: { type: Type.STRING, description: 'Channel, author, or publisher name.' },
    domainCandidates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          domainId: { type: Type.STRING },
          domainName: { type: Type.STRING },
          affinityScore: { type: Type.INTEGER },
          reason: { type: Type.STRING },
        },
        required: ['domainId', 'domainName', 'affinityScore', 'reason'],
      },
    },
    topicSpecificity: {
      type: Type.INTEGER,
      description: '0-100 score of how specific and cohesive the subject is on its own.',
    },
    decisionReason: {
      type: Type.STRING,
      description: 'Plain-language explanation of the thematic fit and why this routing fits.',
    },
    proposedNewDomain: {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        description: { type: Type.STRING },
        keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
        notebookName: { type: Type.STRING },
      },
      required: ['name', 'description', 'keywords', 'notebookName'],
    },
    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    entities: { type: Type.ARRAY, items: { type: Type.STRING } },
    oneLineSummary: { type: Type.STRING },
    fullSummary: { type: Type.STRING },
    keyTakeaways: { type: Type.ARRAY, items: { type: Type.STRING } },
    wikilinks: { type: Type.ARRAY, items: { type: Type.STRING } },
    wikiUpdates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          oneLineSummary: { type: Type.STRING },
          tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          entities: { type: Type.ARRAY, items: { type: Type.STRING } },
          wikilinks: { type: Type.ARRAY, items: { type: Type.STRING } },
          markdownSectionToAppend: { type: Type.STRING },
        },
        required: [
          'title',
          'oneLineSummary',
          'tags',
          'entities',
          'wikilinks',
          'markdownSectionToAppend',
        ],
      },
    },
  },
  required: [
    'title',
    'author',
    'domainCandidates',
    'topicSpecificity',
    'decisionReason',
    'proposedNewDomain',
    'tags',
    'entities',
    'oneLineSummary',
    'fullSummary',
    'keyTakeaways',
    'wikilinks',
    'wikiUpdates',
  ],
};

interface RawAnalyzeLLMOutput {
  title: string;
  author: string;
  domainCandidates: AffinityCandidate[];
  topicSpecificity: number;
  decisionReason: string;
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
  wikiUpdates: Array<{
    title: string;
    oneLineSummary: string;
    tags: string[];
    entities: string[];
    wikilinks: string[];
    markdownSectionToAppend: string;
  }>;
}

function finalizeAnalyzeResult(
  raw: RawAnalyzeLLMOutput,
  req: AnalyzeRequest,
  kind: SourceKind,
  origin: string,
  mimeType: string,
  dedupeKey: string,
  providerUsed: string
): AnalyzeResult {
  // Ensure candidate domainIds match existing domains cleanly
  const validDomainMap = new Map(req.schemaConfig.domains.map((d) => [d.id, d]));
  const nameToDomainMap = new Map(
    req.schemaConfig.domains.map((d) => [d.name.toLowerCase(), d])
  );

  const normalizedCandidates: AffinityCandidate[] = (raw.domainCandidates ?? [])
    .map((c) => {
      const matched =
        validDomainMap.get(c.domainId) ?? nameToDomainMap.get(c.domainName.toLowerCase());
      if (!matched) return null;
      return {
        domainId: matched.id,
        domainName: matched.name,
        affinityScore: Math.max(0, Math.min(100, Math.round(c.affinityScore))),
        reason: c.reason,
      };
    })
    .filter((c): c is AffinityCandidate => c !== null);

  const topicSpecificity = Math.max(0, Math.min(100, Math.round(raw.topicSpecificity ?? 60)));
  const routed = resolveThreeWayDecision(
    normalizedCandidates,
    topicSpecificity,
    req.schemaConfig.strictness,
    req.schemaConfig.domains.length > 0
  );

  const existingTitleMap = new Map(
    req.existingWikiSummaries.map((w) => [w.title.toLowerCase(), w])
  );

  const primaryDomainLabel =
    routed.decision === 'assigned'
      ? normalizedCandidates[0]?.domainName ?? 'General'
      : routed.decision === 'new_domain'
        ? raw.proposedNewDomain?.name ?? 'Nuevo Ámbito'
        : 'Semillero';

  const wikiUpdates = (raw.wikiUpdates ?? []).slice(0, 3).map((wu) => {
    const existing = existingTitleMap.get(wu.title.toLowerCase());
    const slug = existing?.slug ?? slugify(wu.title);
    const domainNames = Array.from(
      new Set([...(existing?.domainNames ?? []), primaryDomainLabel].filter((n) => n !== 'Semillero'))
    );
    const fullDraftMarkdown = [
      `# ${wu.title}`,
      '',
      `> ${wu.oneLineSummary}`,
      '',
      wu.markdownSectionToAppend,
      '',
      `## Conexiones y Referencias`,
      wu.wikilinks.map((l) => `- [[${l.replace(/^\[\[|\]\]$/g, '')}]]`).join('\n'),
    ]
      .filter(Boolean)
      .join('\n');

    return {
      slug,
      title: existing?.title ?? wu.title,
      isExisting: Boolean(existing),
      oneLineSummary: wu.oneLineSummary,
      domainNames,
      tags: wu.tags ?? [],
      entities: wu.entities ?? [],
      wikilinks: (wu.wikilinks ?? []).map((l) => l.replace(/^\[\[|\]\]$/g, '')),
      markdownSectionToAppend: wu.markdownSectionToAppend,
      fullDraftMarkdown,
    };
  });

  const takeawaysList = (raw.keyTakeaways ?? []).map((t) => `- ${t}`).join('\n');
  const linksList = (raw.wikilinks ?? [])
    .map((l) => `- [[${l.replace(/^\[\[|\]\]$/g, '')}]]`)
    .join('\n');

  const sourceMarkdownBody = [
    `# ${raw.title}`,
    '',
    `- **Fuente**: ${origin}`,
    `- **Autor / Canal**: ${raw.author || 'Desconocido'}`,
    `- **Tipo**: ${kind}`,
    req.focusPrompt?.trim() ? `- **Intención de aprendizaje**: ${req.focusPrompt.trim()}` : '',
    '',
    `## Resumen Ejecutivo`,
    raw.fullSummary,
    '',
    `## Puntos Clave`,
    takeawaysList,
    '',
    linksList ? `## Conceptos Wiki Relacionados\n${linksList}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    kind,
    origin,
    mimeType,
    dedupeKey,
    title: raw.title,
    author: raw.author || 'Desconocido',
    recommendedAction: routed.decision,
    topAffinityScore: routed.topScore,
    topicSpecificity,
    decisionReason: `${routed.ruleExplanation} ${raw.decisionReason ?? ''}`.trim(),
    candidates: normalizedCandidates,
    proposedNewDomain: raw.proposedNewDomain,
    tags: (raw.tags ?? []).map((t) => t.replace(/^#/, '').trim()).filter(Boolean),
    entities: raw.entities ?? [],
    oneLineSummary: raw.oneLineSummary,
    fullSummary: raw.fullSummary,
    keyTakeaways: raw.keyTakeaways ?? [],
    wikilinks: (raw.wikilinks ?? []).map((l) => l.replace(/^\[\[|\]\]$/g, '')),
    wikiUpdates,
    sourceMarkdownBody,
    providerUsed,
  };
}

function stripFrontmatter(md: string): string {
  return md.replace(/^---[\s\S]*?---\n+/, '').trim();
}

function buildWikiMergePrompt(req: WikiMergeRequest, cleanExistingMarkdown: string): string {
  return [
    `PÁGINA WIKI DESTINO: "${req.targetTitle}" (slug: ${req.targetSlug})`,
    '',
    'CONTENIDO ACTUAL COMPLETO DE LA PÁGINA EN /wiki:',
    cleanExistingMarkdown || '(Página vacía)',
    '',
    `NUEVA CONTRIBUCIÓN ENTRANTE DESDE: "${req.incomingSourceTitle}"`,
    `Resumen 1 línea entrante: ${req.incomingOneLineSummary}`,
    `Etiquetas entrantes: [${req.incomingTags.join(', ')}]`,
    `Entidades entrantes: [${req.incomingEntities.join(', ')}]`,
    `Wikilinks entrantes: [${req.incomingWikilinks.map((l) => `[[${l}]]`).join(', ')}]`,
    '',
    'SECCIÓN PROPUESTA DE LA NUEVA FUENTE:',
    req.incomingSectionMarkdown,
    '',
    'INSTRUCCIONES DE SÍNTESIS CONSCIENTE:',
    '1. Lee toda la página actual y fúndela coherentemente con la nueva contribución en un único cuerpo Markdown limpio (SIN bloque frontmatter YAML).',
    '2. NO dupliques definiciones, listas ni ideas que ya estén cubiertas: amplíalas, matízalas o agrúpalas bajo encabezados claros conservando la atribución a las fuentes previas y la nueva.',
    '3. Si la nueva fuente contradice, corrige o supera una afirmación previa de la página, actualiza el texto señalando la evolución del criterio y regístrala explícitamente en `contradictions`.',
    '4. Devuelve `changeSummary` (1-2 frases explicando qué cambió respecto a la versión previa), `oneLineSummary` actualizado, `tags`, `entities` y `wikilinks` consolidados.',
  ].join('\n');
}

const WIKI_MERGE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    mergedMarkdown: { type: Type.STRING },
    changeSummary: { type: Type.STRING },
    oneLineSummary: { type: Type.STRING },
    tags: { type: Type.ARRAY, items: { type: Type.STRING } },
    entities: { type: Type.ARRAY, items: { type: Type.STRING } },
    wikilinks: { type: Type.ARRAY, items: { type: Type.STRING } },
    contradictions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          existingClaim: { type: Type.STRING },
          incomingClaim: { type: Type.STRING },
          resolutionNote: { type: Type.STRING },
          severity: { type: Type.STRING },
        },
        required: ['existingClaim', 'incomingClaim', 'resolutionNote', 'severity'],
      },
    },
  },
  required: [
    'mergedMarkdown',
    'changeSummary',
    'oneLineSummary',
    'tags',
    'entities',
    'wikilinks',
    'contradictions',
  ],
};

interface RawWikiMergeOutput {
  mergedMarkdown: string;
  changeSummary: string;
  oneLineSummary: string;
  tags: string[];
  entities: string[];
  wikilinks: string[];
  contradictions?: Array<{
    existingClaim: string;
    incomingClaim: string;
    resolutionNote: string;
    severity?: string;
  }>;
}

function finalizeWikiMergeResult(
  raw: RawWikiMergeOutput,
  req: WikiMergeRequest,
  providerUsed: string
): WikiMergeResult {
  const cleanBody = stripFrontmatter(raw.mergedMarkdown || '') || stripFrontmatter(req.existingMarkdown);
  const contradictions: WikiMergeContradiction[] = (raw.contradictions ?? [])
    .filter((c) => c.existingClaim?.trim() && c.incomingClaim?.trim())
    .map((c) => ({
      existingClaim: c.existingClaim.trim(),
      incomingClaim: c.incomingClaim.trim(),
      resolutionNote: (c.resolutionNote || '').trim(),
      severity: c.severity === 'conflict' ? 'conflict' : 'warning',
    }));

  return {
    mergedMarkdown: cleanBody,
    changeSummary:
      raw.changeSummary?.trim() || `Contenido integrado desde "${req.incomingSourceTitle}".`,
    oneLineSummary: raw.oneLineSummary?.trim() || req.incomingOneLineSummary,
    tags: Array.from(
      new Set([...req.incomingTags, ...(raw.tags ?? [])].map((t) => t.replace(/^#/, '').trim()).filter(Boolean))
    ),
    entities: Array.from(
      new Set([...req.incomingEntities, ...(raw.entities ?? [])].map((e) => e.trim()).filter(Boolean))
    ),
    wikilinks: Array.from(
      new Set(
        [...req.incomingWikilinks, ...(raw.wikilinks ?? [])]
          .map((l) => l.replace(/^\[\[|\]\]$/g, '').trim())
          .filter(Boolean)
      )
    ),
    contradictions,
    providerUsed,
  };
}

function buildSemanticLintPrompt(pages: SemanticLintPageInput[], langLabel: string): string {
  const docs = pages
    .slice(0, 12)
    .map(
      (p) =>
        `=== PAGE [id=${p.id}] "${p.title}" (domains: ${p.domainNames.join(', ') || 'Transversal'}) ===\n${stripFrontmatter(p.markdown).slice(0, 4500)}`
    )
    .join('\n\n');

  return [
    `Language: ${langLabel}`,
    'Audit these Wiki pages for:',
    '1. Contradictions between claims inside a page or across pages (`kind: "contradiction"`, `severity: "conflict"`).',
    '2. Outdated or superseded conclusions (`kind: "outdated_claim"`, `severity: "warning"`).',
    '3. Overlapping concepts that should be merged (`kind: "merge_suggestion"`, `severity: "info"`).',
    '',
    docs,
  ].join('\n');
}

const SEMANTIC_LINT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    summary: { type: Type.STRING },
    issues: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          kind: { type: Type.STRING },
          severity: { type: Type.STRING },
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          affectedPageIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          suggestedActionLabel: { type: Type.STRING },
        },
        required: ['kind', 'severity', 'title', 'description', 'affectedPageIds'],
      },
    },
  },
  required: ['summary', 'issues'],
};

interface RawSemanticLintOutput {
  summary?: string;
  issues?: Array<{
    kind?: string;
    severity?: string;
    title?: string;
    description?: string;
    affectedPageIds?: string[];
    suggestedActionLabel?: string;
  }>;
}

function finalizeSemanticLintResult(
  raw: RawSemanticLintOutput,
  pages: SemanticLintPageInput[],
  providerUsed: string
): SemanticLintResponse {
  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const issues: WikiLintIssue[] = (raw.issues ?? [])
    .filter((it) => it.title?.trim() && it.description?.trim())
    .map((it, idx) => {
      const validIds = (it.affectedPageIds ?? []).filter((id) => pageMap.has(id));
      const resolvedIds = validIds.length > 0 ? validIds : [pages[0].id];
      const kind =
        it.kind === 'contradiction' || it.kind === 'outdated_claim' || it.kind === 'merge_suggestion'
          ? it.kind
          : 'contradiction';
      const severity =
        it.severity === 'conflict' || it.severity === 'warning' || it.severity === 'info'
          ? it.severity
          : kind === 'contradiction'
            ? 'conflict'
            : kind === 'outdated_claim'
              ? 'warning'
              : 'info';

      return {
        id: `sem_${Date.now()}_${idx}`,
        kind,
        severity,
        sourceType: 'semantic',
        title: it.title!.trim(),
        description: it.description!.trim(),
        affectedWikiIds: resolvedIds,
        affectedSourceIds: [],
        affectedTitles: resolvedIds.map((id) => pageMap.get(id)?.title ?? id),
        suggestedActionLabel: it.suggestedActionLabel?.trim() || 'Revisar en editor',
      };
    });

  return {
    issues,
    summary:
      raw.summary?.trim() ||
      (issues.length === 0
        ? 'No se detectaron contradicciones ni solapamientos críticos en las páginas auditadas.'
        : `Se detectaron ${issues.length} hallazgo(s) semántico(s) en la auditoría.`),
    providerUsed,
  };
}

class GeminiLLMProvider implements LLMProvider {
  private ai: GoogleGenAI;
  private model: string;
  private effort: ModelEffortLevel;
  private maxRetryAttempts: number;

  constructor(
    apiKey: string,
    model = 'gemini-4-hydrogen',
    effort: ModelEffortLevel = 'balanced',
    maxRetryAttempts = 3
  ) {
    this.model = normalizeGeminiModelId(model);
    this.effort = effort;
    this.maxRetryAttempts = maxRetryAttempts;
    this.ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  getStatus(): ProviderStatusInfo {
    return {
      provider: 'gemini',
      fastModel: `${this.model} (Rápido)`,
      deepModel: `${this.model} (Pensamiento Profundo)`,
      supportsNativeYouTube: true,
      supportsNativePdf: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY || process.env.LLM_API_KEY),
      hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
      defaultOllamaUrl: process.env.LLM_BASE_URL || 'http://localhost:11434/v1',
      defaultOllamaModel: process.env.LLM_MODEL || 'llama3.2',
    };
  }

  private isTransientCapacityError(message: string): boolean {
    const lower = message.toLowerCase();
    return (
      lower.includes('503') ||
      lower.includes('unavailable') ||
      lower.includes('high demand') ||
      lower.includes('overloaded') ||
      lower.includes('econnreset') ||
      lower.includes('etimedout') ||
      lower.includes('tiempo de espera')
    );
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(
              new Error(
                `El modelo ${this.model} excedió el tiempo de espera (${Math.round(timeoutMs / 1000)}s) en ${label}.`
              )
            );
          }, timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async withGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= this.maxRetryAttempts; attempt++) {
      try {
        return await fn();
      } catch (err: unknown) {
        lastErr = err;
        const message = err instanceof Error ? err.message : String(err);
        if (!this.isTransientCapacityError(message) || attempt === this.maxRetryAttempts) {
          if (message.toLowerCase().includes('tiempo de espera')) {
            throw new Error(message);
          }
          if (this.isTransientCapacityError(message)) {
            throw new Error(
              `El modelo ${this.model} está experimentando alta demanda temporal en Google (503 UNAVAILABLE).`
            );
          }
          throw err;
        }
        const delayMs = 800 * attempt;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    throw lastErr;
  }

  async analyzeResource(req: AnalyzeRequest): Promise<AnalyzeResult> {
    const supportsXHigh =
      this.model === 'gemini-4-hydrogen' || this.model === 'gemini-4-neon';
    const wantDeep = req.schemaConfig.analysisProfile === 'deep' || this.effort === 'high';
    const thinkingLevel = wantDeep
      ? supportsXHigh
        ? ThinkingLevel.XHIGH
        : ThinkingLevel.HIGH
      : this.effort === 'low'
        ? ThinkingLevel.LOW
        : ThinkingLevel.LOW;
    const systemInstruction = buildSystemInstruction(req.schemaConfig);

    let kind: SourceKind = 'web';
    let origin = '';
    let mimeType = 'text/plain';
    let dedupeKey = '';
    let oembedHint: { title?: string; author?: string } = {};
    let extractedText = '';
    const parts: Array<Record<string, unknown>> = [];

    if (req.inputType === 'url' && req.url) {
      origin = req.url.trim();
      const ytId = extractYouTubeVideoId(origin);
      if (ytId) {
        kind = 'youtube';
        mimeType = 'video/mp4';
        dedupeKey = `yt:${ytId}`;
        oembedHint = await fetchYouTubeOEmbed(origin);
        if (!req.manualTranscript?.trim()) {
          parts.push({
            fileData: {
              fileUri: origin,
              mimeType: 'video/mp4',
            },
          });
        }
      } else {
        kind = 'web';
        mimeType = 'text/html';
        dedupeKey = `url:${origin.toLowerCase()}`;
        const page = await fetchWebPageText(origin);
        if (page.title) oembedHint.title = page.title;
        extractedText = page.text;

        // If direct fetch got very little (e.g. JS-rendered or blocked), use urlContext pass
        if (extractedText.length < 250 && !req.manualTranscript?.trim()) {
          try {
            const urlResp = await this.withTimeout(
              this.ai.models.generateContent({
                model: this.model,
                contents: `Extract the full title, author, and comprehensive key content of ${origin} in plain structured text.`,
                config: {
                  tools: [{ urlContext: {} }],
                  thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                },
              }),
              12000,
              'lectura web'
            );
            if (urlResp.text) {
              extractedText = urlResp.text.slice(0, 28000);
            }
          } catch {
            // Fall back cleanly to URL + manual transcript if needed
          }
        }
      }
    } else if (req.inputType === 'file' && req.file) {
      origin = req.file.fileName;
      mimeType = req.file.mimeType || 'application/octet-stream';
      kind = detectFileKind(req.file.fileName, mimeType);
      dedupeKey = `file:${req.file.fileName.toLowerCase()}:${req.file.sizeBytes}`;
      oembedHint = { title: req.file.fileName.replace(/\.[^.]+$/, '') };

      if (kind === 'pdf' || kind === 'image') {
        if (!req.file.base64Data) {
          throw new Error('Falta el contenido binario base64 del archivo.');
        }
        parts.push({
          inlineData: {
            mimeType: kind === 'pdf' ? 'application/pdf' : mimeType,
            data: req.file.base64Data,
          },
        });
      } else if (kind === 'docx') {
        if (req.file.base64Data) {
          const buf = Buffer.from(req.file.base64Data, 'base64');
          const extracted = await mammoth.extractRawText({ buffer: buf });
          extractedText = extracted.value.slice(0, 32000);
        } else if (req.file.textContent) {
          extractedText = req.file.textContent.slice(0, 32000);
        }
      } else {
        extractedText = (req.file.textContent ?? '').slice(0, 32000);
        if (!extractedText && req.file.base64Data) {
          extractedText = Buffer.from(req.file.base64Data, 'base64')
            .toString('utf8')
            .slice(0, 32000);
        }
      }
    } else {
      throw new Error('Entrada inválida: proporciona una URL o un archivo.');
    }

    const promptText = buildAnalysisPromptText(req, extractedText, oembedHint);
    parts.push({ text: promptText });

    const analyzeTimeoutMs = wantDeep ? 22000 : 16000;
    const runGenerate = async (withFileData: boolean) => {
      const requestParts = withFileData ? parts : [{ text: promptText }];
      const response = await this.withGeminiRetry(() =>
        this.withTimeout(
          this.ai.models.generateContent({
            model: this.model,
            contents: [{ role: 'user', parts: requestParts }],
            config: {
              systemInstruction,
              thinkingConfig: { thinkingLevel },
              responseMimeType: 'application/json',
              responseSchema: ANALYZE_RESPONSE_SCHEMA,
            },
          }),
          analyzeTimeoutMs,
          'análisis'
        )
      );
      return parseJsonSafe<RawAnalyzeLLMOutput>(response.text ?? '{}');
    };

    let parsed: RawAnalyzeLLMOutput;
    try {
      parsed = await runGenerate(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const isModelOrServiceError =
        this.isTransientCapacityError(message) ||
        message.includes('NOT_FOUND') ||
        message.includes('404') ||
        message.includes('API_KEY_INVALID') ||
        message.includes('PERMISSION_DENIED') ||
        message.includes('RESOURCE_EXHAUSTED');

      if (isModelOrServiceError) {
        throw err;
      }

      if (kind === 'youtube' && (oembedHint.title || req.manualTranscript?.trim())) {
        if (!req.manualTranscript?.trim()) {
          throw new Error(
            `No se pudo acceder al stream público de YouTube (${message}). Puedes pegar la transcripción o notas del video en el campo de respaldo e intentarlo de nuevo.`
          );
        }
        parsed = await runGenerate(false);
      } else {
        throw err;
      }
    }

    return finalizeAnalyzeResult(
      parsed,
      req,
      kind,
      origin,
      mimeType,
      dedupeKey,
      `Gemini (${this.model} · ${req.schemaConfig.analysisProfile})`
    );
  }

  async detectSeedbedClusters(
    seedbedSources: RawSource[],
    schemaConfig: SchemaConfig
  ): Promise<ClusterProposal[]> {
    if (seedbedSources.length < 2) return [];

    const itemsText = seedbedSources
      .map(
        (s) =>
          `- id: "${s.id}" | title: "${s.title}" | tags: [${s.tags.join(', ')}] | summary: "${s.oneLineSummary}"`
      )
      .join('\n');

    const existingNames = schemaConfig.domains.map((d) => d.name).join(', ') || 'Ninguno';
    const langLabel = schemaConfig.outputLanguage === 'en' ? 'English' : 'Spanish (Español)';

    const response = await this.withGeminiRetry(() =>
      this.withTimeout(
        this.ai.models.generateContent({
          model: this.model,
          contents: [
            `Analiza estas fuentes actualmente en el Semillero y agrupa únicamente aquellas que compartan una temática clara en común (mínimo 2 fuentes por clúster) para proponer nuevos ámbitos. Responde en ${langLabel}.`,
            `Ámbitos ya existentes (no duplicar): ${existingNames}`,
            '',
            'FUENTES EN SEMILLERO:',
            itemsText,
          ].join('\n'),
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  proposedDomainName: { type: Type.STRING },
                  description: { type: Type.STRING },
                  keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  sourceIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                  rationale: { type: Type.STRING },
                },
                required: [
                  'proposedDomainName',
                  'description',
                  'keywords',
                  'sourceIds',
                  'rationale',
                ],
              },
            },
          },
        }),
        18000,
        'clústeres del Semillero'
      )
    );

    const validIds = new Set(seedbedSources.map((s) => s.id));
    const parsed = parseJsonSafe<ClusterProposal[]>(response.text ?? '[]');
    return parsed
      .map((c) => ({
        ...c,
        sourceIds: c.sourceIds.filter((id) => validIds.has(id)),
      }))
      .filter((c) => c.sourceIds.length >= 2);
  }

  async answerWikiQuestion(
    question: string,
    documents: QADocumentInput[],
    language: 'es' | 'en'
  ): Promise<QAResponse> {
    if (documents.length === 0) {
      return {
        answerMarkdown:
          language === 'en'
            ? 'No matching notes were retrieved from your Wiki index for this query.'
            : 'No se encontraron notas relevantes en el índice de tu Wiki para responder esta consulta.',
        citations: [],
        crossDomainInsights: [],
        providerUsed: `Gemini (${this.model})`,
      };
    }

    const docsContext = documents
      .map(
        (d) =>
          `=== DOCUMENTO [${d.id}] (${d.docType.toUpperCase()}) | Título: ${d.title} | Ámbito: ${d.domainLabel} ===\n${d.content.slice(0, 7500)}`
      )
      .join('\n\n');

    const langLabel = language === 'en' ? 'English' : 'Spanish (Español)';
    const response = await this.withGeminiRetry(() =>
      this.withTimeout(
        this.ai.models.generateContent({
          model: this.model,
          contents: [
            `Pregunta del usuario: ${question}`,
            '',
            'CONTEXTO RECUPERADO POR BM25 DESDE LA WIKI:',
            docsContext,
          ].join('\n'),
          config: {
            systemInstruction: [
              `You are Synapse Wiki Q&A Consultant. Answer strictly in ${langLabel} using ONLY the retrieved Wiki & Source documents provided.`,
              'Cite exact document IDs and titles. Highlight cross-domain connections when documents come from different domains.',
              'If the retrieved notes do not contain enough evidence, state that explicitly.',
            ].join(' '),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                answerMarkdown: { type: Type.STRING },
                citations: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      docType: { type: Type.STRING },
                      title: { type: Type.STRING },
                      quoteOrSupport: { type: Type.STRING },
                    },
                    required: ['id', 'docType', 'title', 'quoteOrSupport'],
                  },
                },
                crossDomainInsights: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['answerMarkdown', 'citations', 'crossDomainInsights'],
            },
          },
        }),
        18000,
        'consulta Q&A'
      )
    );

    const parsed = parseJsonSafe<Omit<QAResponse, 'providerUsed'>>(response.text ?? '{}');
    return {
      ...parsed,
      providerUsed: `Gemini (${this.model})`,
    };
  }

  async mergeWikiPage(req: WikiMergeRequest): Promise<WikiMergeResult> {
    const langLabel = req.schemaConfig.outputLanguage === 'en' ? 'English' : 'Spanish (Español)';
    const cleanExisting = stripFrontmatter(req.existingMarkdown).slice(0, 18000);
    const prompt = buildWikiMergePrompt(req, cleanExisting);

    const response = await this.withGeminiRetry(() =>
      this.withTimeout(
        this.ai.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction: [
              `You are the Conscious Wiki Synthesizer for Synapse Wiki. Write strictly in ${langLabel}.`,
              'Read the existing Markdown Wiki page in full and integrate the incoming contribution coherently without duplicating identical sections.',
              'Preserve valid historical context and citations, refine outdated statements if superseded, and explicitly surface any contradictions in the contradictions array.',
              'Output clean Markdown body WITHOUT YAML frontmatter (the app adds canonical frontmatter separately).',
            ].join(' '),
            thinkingConfig: {
              thinkingLevel:
                req.schemaConfig.analysisProfile === 'deep'
                  ? ThinkingLevel.HIGH
                  : ThinkingLevel.LOW,
            },
            responseMimeType: 'application/json',
            responseSchema: WIKI_MERGE_RESPONSE_SCHEMA,
          },
        }),
        req.schemaConfig.analysisProfile === 'deep' ? 22000 : 16000,
        'fusión consciente'
      )
    );

    const parsed = parseJsonSafe<RawWikiMergeOutput>(response.text ?? '{}');
    return finalizeWikiMergeResult(parsed, req, `Gemini (${this.model})`);
  }

  async auditWikiSemantics(
    pages: SemanticLintPageInput[],
    language: 'es' | 'en'
  ): Promise<SemanticLintResponse> {
    if (pages.length === 0) {
      return {
        issues: [],
        summary:
          language === 'en'
            ? 'No Wiki pages provided for semantic audit.'
            : 'No se seleccionaron páginas Wiki para la auditoría semántica.',
        providerUsed: `Gemini (${this.model})`,
      };
    }

    const langLabel = language === 'en' ? 'English' : 'Spanish (Español)';
    const prompt = buildSemanticLintPrompt(pages, langLabel);

    const response = await this.withGeminiRetry(() =>
      this.withTimeout(
        this.ai.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction: [
              `You are the Wiki Health & Consistency Auditor (Karpathy Lint) for Synapse Wiki. Respond in ${langLabel}.`,
              'Inspect the provided Wiki pages for real contradictions between claims, outdated or superseded conclusions, and strongly overlapping pages that could be merged.',
              'Only report concrete, evidence-backed issues. Do not invent trivial nitpicks.',
            ].join(' '),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: SEMANTIC_LINT_RESPONSE_SCHEMA,
          },
        }),
        18000,
        'auditoría semántica'
      )
    );

    const parsed = parseJsonSafe<RawSemanticLintOutput>(response.text ?? '{}');
    return finalizeSemanticLintResult(parsed, pages, `Gemini (${this.model})`);
  }
}

function normalizeOpenAIBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('La URL del servidor LLM debe comenzar con http:// o https://');
  }
  if (trimmed.endsWith('/v1')) return trimmed;
  return `${trimmed}/v1`;
}

function parseJsonSafe<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned || '{}') as T;
}

class OpenAICompatibleProvider implements LLMProvider {
  private providerKind: 'openai' | 'ollama' | 'openai_compatible';
  private baseUrl: string;
  private model: string;
  private apiKey: string;
  private displayLabel: string;

  constructor(
    providerKind: 'openai' | 'ollama' | 'openai_compatible',
    baseUrl: string,
    model: string,
    apiKey: string
  ) {
    this.providerKind = providerKind;
    this.baseUrl = normalizeOpenAIBaseUrl(baseUrl);
    this.model = model;
    this.apiKey = apiKey;
    this.displayLabel =
      providerKind === 'openai'
        ? `OpenAI (${this.model})`
        : providerKind === 'ollama'
          ? `Ollama / Local (${this.model})`
          : `OpenAI-Compatible (${this.model})`;
  }

  getStatus(): ProviderStatusInfo {
    return {
      provider: this.providerKind,
      fastModel: this.model,
      deepModel: this.model,
      supportsNativeYouTube: false,
      supportsNativePdf: false,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY || process.env.LLM_API_KEY),
      hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
      defaultOllamaUrl: process.env.LLM_BASE_URL || 'http://localhost:11434/v1',
      defaultOllamaModel: process.env.LLM_MODEL || 'llama3.2',
    };
  }

  private async chatJson<T>(system: string, user: string): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: this.model,
          ...(this.providerKind === 'openai' ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: `${system}\nReturn strictly valid JSON with no extra text.` },
            { role: 'user', content: user },
          ],
        }),
        signal: AbortSignal.timeout(45000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (this.providerKind === 'ollama') {
        throw new Error(
          `No se pudo conectar con Ollama en "${this.baseUrl}" (${msg}). Verifica que Ollama esté ejecutándose y accesible desde el servidor.`
        );
      }
      throw new Error(`Error de red conectando con ${this.displayLabel}: ${msg}`);
    }

    if (!res.ok) {
      throw new Error(`${this.displayLabel} respondió (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = data.choices?.[0]?.message?.content ?? '{}';
    return parseJsonSafe<T>(rawText);
  }

  async analyzeResource(req: AnalyzeRequest): Promise<AnalyzeResult> {
    const extracted = await extractTextContextForTextProvider(req, this.displayLabel);
    const prompt = `${buildAnalysisPromptText(req, extracted.extractedText, extracted.oembedHint)}\n\nReturn JSON with keys: title, author, domainCandidates (array of {domainId, domainName, affinityScore, reason}), topicSpecificity, decisionReason, proposedNewDomain ({name, description, keywords, notebookName}), tags, entities, oneLineSummary, fullSummary, keyTakeaways, wikilinks, wikiUpdates.`;
    const parsed = await this.chatJson<RawAnalyzeLLMOutput>(
      buildSystemInstruction(req.schemaConfig),
      prompt
    );
    return finalizeAnalyzeResult(
      parsed,
      req,
      extracted.kind,
      extracted.origin,
      extracted.mimeType,
      extracted.dedupeKey,
      this.displayLabel
    );
  }

  async detectSeedbedClusters(
    seedbedSources: RawSource[],
    schemaConfig: SchemaConfig
  ): Promise<ClusterProposal[]> {
    if (seedbedSources.length < 2) return [];
    const itemsText = seedbedSources
      .map((s) => `- id:${s.id} | ${s.title} | [${s.tags.join(',')}] | ${s.oneLineSummary}`)
      .join('\n');
    const out = await this.chatJson<{ clusters: ClusterProposal[] }>(
      'Group related sources into proposed domains. Output {"clusters": [...]}',
      `Existing: ${schemaConfig.domains.map((d) => d.name).join(', ')}\nSources:\n${itemsText}`
    );
    return out.clusters ?? [];
  }

  async answerWikiQuestion(
    question: string,
    documents: QADocumentInput[],
    language: 'es' | 'en'
  ): Promise<QAResponse> {
    if (documents.length === 0) {
      return {
        answerMarkdown:
          language === 'en'
            ? 'No matching notes were retrieved from your Wiki index for this query.'
            : 'No se encontraron notas relevantes en el índice de tu Wiki para responder esta consulta.',
        citations: [],
        crossDomainInsights: [],
        providerUsed: this.displayLabel,
      };
    }

    const context = documents
      .map((d) => `[${d.id}] ${d.title} (${d.domainLabel}):\n${d.content.slice(0, 6000)}`)
      .join('\n\n');
    const out = await this.chatJson<Omit<QAResponse, 'providerUsed'>>(
      `Answer strictly from the provided Wiki documents in ${language === 'en' ? 'English' : 'Spanish'}. Return JSON {answerMarkdown, citations, crossDomainInsights}.`,
      `Question: ${question}\n\n${context}`
    );
    return { ...out, providerUsed: this.displayLabel };
  }

  async mergeWikiPage(req: WikiMergeRequest): Promise<WikiMergeResult> {
    const langLabel = req.schemaConfig.outputLanguage === 'en' ? 'English' : 'Spanish';
    const cleanExisting = stripFrontmatter(req.existingMarkdown).slice(0, 14000);
    const out = await this.chatJson<RawWikiMergeOutput>(
      `Synthesize the existing Wiki page with the incoming contribution in ${langLabel} without duplicating sections. Flag contradictions. Output JSON {mergedMarkdown, changeSummary, oneLineSummary, tags, entities, wikilinks, contradictions}. Do NOT include YAML frontmatter in mergedMarkdown.`,
      buildWikiMergePrompt(req, cleanExisting)
    );
    return finalizeWikiMergeResult(out, req, this.displayLabel);
  }

  async auditWikiSemantics(
    pages: SemanticLintPageInput[],
    language: 'es' | 'en'
  ): Promise<SemanticLintResponse> {
    if (pages.length === 0) {
      return {
        issues: [],
        summary:
          language === 'en'
            ? 'No Wiki pages provided for semantic audit.'
            : 'No se seleccionaron páginas Wiki para la auditoría semántica.',
        providerUsed: this.displayLabel,
      };
    }
    const langLabel = language === 'en' ? 'English' : 'Spanish';
    const out = await this.chatJson<RawSemanticLintOutput>(
      `Audit these Wiki pages for contradictions, outdated claims, or mergeable duplicates in ${langLabel}. Output JSON {summary, issues: [{kind, severity, title, description, affectedPageIds, suggestedActionLabel}]}.`,
      buildSemanticLintPrompt(pages, langLabel)
    );
    return finalizeSemanticLintResult(out, pages, this.displayLabel);
  }
}

async function extractTextContextForTextProvider(
  req: AnalyzeRequest,
  displayLabel: string
): Promise<{
  kind: SourceKind;
  origin: string;
  mimeType: string;
  dedupeKey: string;
  extractedText: string;
  oembedHint: { title?: string; author?: string };
}> {
  let kind: SourceKind = 'web';
  const origin = req.url ?? req.file?.fileName ?? 'source';
  const mimeType = req.file?.mimeType ?? 'text/plain';
  let dedupeKey = origin;
  let extractedText = req.manualTranscript ?? '';
  let oembedHint: { title?: string; author?: string } = {};

  if (req.inputType === 'url' && req.url) {
    const ytId = extractYouTubeVideoId(req.url);
    if (ytId) {
      kind = 'youtube';
      dedupeKey = `yt:${ytId}`;
      oembedHint = await fetchYouTubeOEmbed(req.url);
      if (!extractedText) {
        throw new Error(
          `El proveedor (${displayLabel}) no analiza video directo de YouTube sin transcripción; pega la transcripción manual o usa un perfil con Gemini.`
        );
      }
    } else {
      kind = 'web';
      dedupeKey = `url:${req.url.toLowerCase()}`;
      const page = await fetchWebPageText(req.url);
      oembedHint.title = page.title;
      extractedText = page.text || extractedText;
    }
  } else if (req.file) {
    kind = detectFileKind(req.file.fileName, mimeType);
    dedupeKey = `file:${req.file.fileName.toLowerCase()}:${req.file.sizeBytes}`;
    if (kind === 'pdf' || kind === 'image') {
      throw new Error(
        `El proveedor (${displayLabel}) no procesa archivos binarios PDF o imágenes directamente. Usa .md/.txt/.docx o un perfil con Gemini.`
      );
    }
    if (kind === 'docx' && req.file.base64Data) {
      const extracted = await mammoth.extractRawText({
        buffer: Buffer.from(req.file.base64Data, 'base64'),
      });
      extractedText = extracted.value.slice(0, 32000);
    } else {
      extractedText = req.file.textContent ?? extractedText;
      if (!extractedText && req.file.base64Data) {
        extractedText = Buffer.from(req.file.base64Data, 'base64')
          .toString('utf8')
          .slice(0, 32000);
      }
    }
  }

  return { kind, origin, mimeType, dedupeKey, extractedText, oembedHint };
}

class AnthropicLLMProvider implements LLMProvider {
  private model: string;
  private apiKey: string;
  private displayLabel: string;

  constructor(model: string, apiKey: string) {
    this.model = model || 'claude-sonnet-4-20250514';
    this.apiKey = apiKey;
    this.displayLabel = `Anthropic (${this.model})`;
  }

  getStatus(): ProviderStatusInfo {
    return {
      provider: 'anthropic',
      fastModel: this.model,
      deepModel: this.model,
      supportsNativeYouTube: false,
      supportsNativePdf: false,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY || process.env.LLM_API_KEY),
      hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
      defaultOllamaUrl: process.env.LLM_BASE_URL || 'http://localhost:11434/v1',
      defaultOllamaModel: process.env.LLM_MODEL || 'llama3.2',
    };
  }

  private async chatJson<T>(system: string, user: string): Promise<T> {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 4096,
        system: `${system}\nReturn strictly valid JSON with no surrounding prose or markdown fences.`,
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(45000),
    });

    if (!res.ok) {
      throw new Error(`${this.displayLabel} respondió (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const text = data.content?.find((c) => c.type === 'text')?.text ?? '{}';
    return parseJsonSafe<T>(text);
  }

  async analyzeResource(req: AnalyzeRequest): Promise<AnalyzeResult> {
    const extracted = await extractTextContextForTextProvider(req, this.displayLabel);
    const prompt = `${buildAnalysisPromptText(req, extracted.extractedText, extracted.oembedHint)}\n\nReturn JSON with keys: title, author, domainCandidates (array of {domainId, domainName, affinityScore, reason}), topicSpecificity, decisionReason, proposedNewDomain ({name, description, keywords, notebookName}), tags, entities, oneLineSummary, fullSummary, keyTakeaways, wikilinks, wikiUpdates.`;
    const parsed = await this.chatJson<RawAnalyzeLLMOutput>(
      buildSystemInstruction(req.schemaConfig),
      prompt
    );
    return finalizeAnalyzeResult(
      parsed,
      req,
      extracted.kind,
      extracted.origin,
      extracted.mimeType,
      extracted.dedupeKey,
      this.displayLabel
    );
  }

  async detectSeedbedClusters(
    seedbedSources: RawSource[],
    schemaConfig: SchemaConfig
  ): Promise<ClusterProposal[]> {
    if (seedbedSources.length < 2) return [];
    const itemsText = seedbedSources
      .map((s) => `- id:${s.id} | ${s.title} | [${s.tags.join(',')}] | ${s.oneLineSummary}`)
      .join('\n');
    const out = await this.chatJson<{ clusters: ClusterProposal[] }>(
      'Group related sources into proposed domains. Output {"clusters": [...]}',
      `Existing: ${schemaConfig.domains.map((d) => d.name).join(', ')}\nSources:\n${itemsText}`
    );
    return out.clusters ?? [];
  }

  async answerWikiQuestion(
    question: string,
    documents: QADocumentInput[],
    language: 'es' | 'en'
  ): Promise<QAResponse> {
    if (documents.length === 0) {
      return {
        answerMarkdown:
          language === 'en'
            ? 'No matching notes were retrieved from your Wiki index for this query.'
            : 'No se encontraron notas relevantes en el índice de tu Wiki para responder esta consulta.',
        citations: [],
        crossDomainInsights: [],
        providerUsed: this.displayLabel,
      };
    }

    const context = documents
      .map((d) => `[${d.id}] ${d.title} (${d.domainLabel}):\n${d.content.slice(0, 6000)}`)
      .join('\n\n');
    const out = await this.chatJson<Omit<QAResponse, 'providerUsed'>>(
      `Answer strictly from the provided Wiki documents in ${language === 'en' ? 'English' : 'Spanish'}. Return JSON {answerMarkdown, citations, crossDomainInsights}.`,
      `Question: ${question}\n\n${context}`
    );
    return { ...out, providerUsed: this.displayLabel };
  }

  async mergeWikiPage(req: WikiMergeRequest): Promise<WikiMergeResult> {
    const langLabel = req.schemaConfig.outputLanguage === 'en' ? 'English' : 'Spanish';
    const cleanExisting = stripFrontmatter(req.existingMarkdown).slice(0, 14000);
    const out = await this.chatJson<RawWikiMergeOutput>(
      `Synthesize the existing Wiki page with the incoming contribution in ${langLabel} without duplicating sections. Flag contradictions. Output JSON {mergedMarkdown, changeSummary, oneLineSummary, tags, entities, wikilinks, contradictions}. Do NOT include YAML frontmatter in mergedMarkdown.`,
      buildWikiMergePrompt(req, cleanExisting)
    );
    return finalizeWikiMergeResult(out, req, this.displayLabel);
  }

  async auditWikiSemantics(
    pages: SemanticLintPageInput[],
    language: 'es' | 'en'
  ): Promise<SemanticLintResponse> {
    if (pages.length === 0) {
      return {
        issues: [],
        summary:
          language === 'en'
            ? 'No Wiki pages provided for semantic audit.'
            : 'No se seleccionaron páginas Wiki para la auditoría semántica.',
        providerUsed: this.displayLabel,
      };
    }
    const langLabel = language === 'en' ? 'English' : 'Spanish';
    const out = await this.chatJson<RawSemanticLintOutput>(
      `Audit these Wiki pages for contradictions, outdated claims, or mergeable duplicates in ${langLabel}. Output JSON {summary, issues: [{kind, severity, title, description, affectedPageIds, suggestedActionLabel}]}.`,
      buildSemanticLintPrompt(pages, langLabel)
    );
    return finalizeSemanticLintResult(out, pages, this.displayLabel);
  }
}

export function createProviderFromEndpointSpec(
  spec: ModelEndpointSpec,
  hasFallbacks = false
): LLMProvider {
  if (spec.provider === 'openai') {
    const apiKey = process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || '';
    if (!apiKey) {
      throw new Error(
        'Falta configurar OPENAI_API_KEY (o LLM_API_KEY) en Settings > Secrets del servidor.'
      );
    }
    const baseUrl = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
    return new OpenAICompatibleProvider(
      'openai',
      baseUrl,
      spec.model.trim() || process.env.OPENAI_MODEL || 'gpt-4o-mini',
      apiKey
    );
  }

  if (spec.provider === 'anthropic') {
    const apiKey = process.env.ANTHROPIC_API_KEY || '';
    if (!apiKey) {
      throw new Error(
        'Falta configurar ANTHROPIC_API_KEY en Settings > Secrets del servidor.'
      );
    }
    return new AnthropicLLMProvider(
      spec.model.trim() || process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
      apiKey
    );
  }

  if (spec.provider === 'ollama' || spec.provider === 'openai_compatible') {
    const baseUrl =
      spec.baseUrl?.trim() || process.env.LLM_BASE_URL || 'http://localhost:11434/v1';
    const model = spec.model.trim() || process.env.LLM_MODEL || 'llama3.2';
    const apiKey = process.env.LLM_API_KEY || '';
    return new OpenAICompatibleProvider(spec.provider, baseUrl, model, apiKey);
  }

  const geminiKey = process.env.GEMINI_API_KEY || '';
  if (!geminiKey) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY en Settings > Secrets del entorno para usar Google Gemini.'
    );
  }
  return new GeminiLLMProvider(
    geminiKey,
    normalizeGeminiModelId(spec.model),
    spec.effort ?? 'balanced',
    hasFallbacks ? 1 : 2
  );
}

export async function executeWithProfileFailover<T extends { providerUsed?: string } | unknown>(
  profile: LLMProfile,
  run: (provider: LLMProvider) => Promise<T>
): Promise<{ data: T; failoverTrace?: string }> {
  const chain: ModelEndpointSpec[] = [profile.primary, ...(profile.fallbacks ?? [])];
  const errors: string[] = [];

  for (let i = 0; i < chain.length; i++) {
    const spec = chain[i];
    const hasRemainingFallbacks = i < chain.length - 1;
    try {
      const provider = createProviderFromEndpointSpec(spec, chain.length > 1);
      const data = await run(provider);
      const failoverTrace =
        i > 0
          ? `Respaldo automático (#${i + 1}: ${spec.provider}/${spec.model}) tras error en ${chain[0].provider}/${chain[0].model}`
          : undefined;
      return { data, failoverTrace };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${spec.provider}/${spec.model}: ${msg}`);
      if (!hasRemainingFallbacks) {
        if (chain.length === 1) {
          throw err;
        }
        throw new Error(
          `Fallaron todos los modelos del perfil "${profile.name}": ${errors.join(' | ')}`
        );
      }
    }
  }

  throw new Error('No hay endpoints configurados en el perfil de LLM.');
}

export async function testEndpointConnection(
  spec: ModelEndpointSpec
): Promise<ProviderTestResult> {
  const t0 = Date.now();
  try {
    if (spec.provider === 'gemini') {
      const apiKey = process.env.GEMINI_API_KEY || '';
      if (!apiKey) {
        return {
          ok: false,
          provider: 'gemini',
          model: spec.model,
          latencyMs: Date.now() - t0,
          message: 'Falta GEMINI_API_KEY en Settings > Secrets del servidor.',
        };
      }
      const model = normalizeGeminiModelId(spec.model);
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      await Promise.race([
        ai.models.generateContent({
          model,
          contents: 'Reply with OK.',
          config: { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
        }),
        new Promise<never>((_resolve, reject) =>
          setTimeout(() => reject(new Error(`Tiempo de espera agotado probando ${model} (12s).`)), 12000)
        ),
      ]);
      return {
        ok: true,
        provider: 'gemini',
        model,
        latencyMs: Date.now() - t0,
        message: `Conexión verificada con ${model}.`,
      };
    }

    if (spec.provider === 'anthropic') {
      const apiKey = process.env.ANTHROPIC_API_KEY || '';
      if (!apiKey) {
        return {
          ok: false,
          provider: 'anthropic',
          model: spec.model,
          latencyMs: Date.now() - t0,
          message: 'Falta ANTHROPIC_API_KEY en Settings > Secrets del servidor.',
        };
      }
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return {
          ok: false,
          provider: 'anthropic',
          model: spec.model,
          latencyMs: Date.now() - t0,
          message: `Anthropic respondió (${res.status}). Verifica tu ANTHROPIC_API_KEY.`,
        };
      }
      const payload = (await res.json()) as { data?: Array<{ id: string }> };
      return {
        ok: true,
        provider: 'anthropic',
        model: spec.model,
        latencyMs: Date.now() - t0,
        message: 'Conexión verificada con Anthropic.',
        discoveredModels: (payload.data ?? []).map((m) => m.id).slice(0, 12),
      };
    }

    if (spec.provider === 'openai') {
      const apiKey = process.env.OPENAI_API_KEY || process.env.LLM_API_KEY || '';
      if (!apiKey) {
        return {
          ok: false,
          provider: 'openai',
          model: spec.model,
          latencyMs: Date.now() - t0,
          message: 'Falta OPENAI_API_KEY (o LLM_API_KEY) en Settings > Secrets del servidor.',
        };
      }
      const baseUrl = normalizeOpenAIBaseUrl(
        process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'
      );
      const res = await fetch(`${baseUrl}/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        return {
          ok: false,
          provider: 'openai',
          model: spec.model,
          latencyMs: Date.now() - t0,
          message: `OpenAI respondió (${res.status}). Verifica tu clave en Settings > Secrets.`,
        };
      }
      return {
        ok: true,
        provider: 'openai',
        model: spec.model,
        latencyMs: Date.now() - t0,
        message: `Conexión verificada con OpenAI (${spec.model}).`,
      };
    }

    // Ollama / OpenAI-Compatible local server
    const baseUrl = normalizeOpenAIBaseUrl(
      spec.baseUrl || process.env.LLM_BASE_URL || 'http://localhost:11434/v1'
    );
    const apiKey = process.env.LLM_API_KEY || '';
    const res = await fetch(`${baseUrl}/models`, {
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      return {
        ok: false,
        provider: spec.provider,
        model: spec.model,
        latencyMs: Date.now() - t0,
        message: `El servidor respondió (${res.status}) en ${baseUrl}.`,
      };
    }
    const data = (await res.json()) as { data?: Array<{ id: string }> };
    const discoveredModels = (data.data ?? []).map((m) => m.id);
    return {
      ok: true,
      provider: spec.provider,
      model: spec.model,
      latencyMs: Date.now() - t0,
      message:
        discoveredModels.length > 0
          ? `Conectado a ${baseUrl} (${discoveredModels.length} modelos detectados).`
          : `Conectado a ${baseUrl}.`,
      discoveredModels,
    };
  } catch (err) {
    return {
      ok: false,
      provider: spec.provider,
      model: spec.model,
      latencyMs: Date.now() - t0,
      message: err instanceof Error ? err.message : 'Error probando conexión con el proveedor.',
    };
  }
}

export function resolveActiveProfileFromInput(input?: {
  schemaConfig?: SchemaConfig;
  profile?: LLMProfile;
  llmPreferences?: LLMPreferences;
}): LLMProfile {
  if (input?.profile) return input.profile;
  if (input?.schemaConfig) return getActiveLLMProfile(input.schemaConfig);
  if (input?.llmPreferences) {
    return getActiveLLMProfile({ llmPreferences: input.llmPreferences });
  }
  return getActiveLLMProfile();
}

export function createLLMProvider(preferences?: LLMPreferences): LLMProvider {
  const envProvider = (process.env.LLM_PROVIDER || 'gemini').toLowerCase();
  const selected =
    preferences?.provider ??
    (envProvider === 'openai'
      ? 'openai'
      : envProvider === 'anthropic'
        ? 'anthropic'
        : envProvider === 'ollama' || envProvider === 'openai_compatible'
          ? 'ollama'
          : 'gemini');

  if (selected === 'openai') {
    return createProviderFromEndpointSpec({
      provider: 'openai',
      model: preferences?.openaiModel?.trim() || process.env.OPENAI_MODEL || 'gpt-4o-mini',
    });
  }
  if (selected === 'anthropic') {
    return createProviderFromEndpointSpec({
      provider: 'anthropic',
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
    });
  }
  if (selected === 'ollama') {
    return createProviderFromEndpointSpec({
      provider: 'ollama',
      model: preferences?.ollamaModel?.trim() || process.env.LLM_MODEL || 'llama3.2',
      baseUrl: preferences?.ollamaBaseUrl?.trim() || process.env.LLM_BASE_URL || 'http://localhost:11434/v1',
    });
  }
  const geminiKey = process.env.GEMINI_API_KEY || '';
  return new GeminiLLMProvider(geminiKey, normalizeGeminiModelId(preferences?.geminiModel));
}
