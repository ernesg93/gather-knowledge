import type {
  AnalyzeResult,
  DomainCategory,
  LLMProfile,
  ModelEndpointSpec,
  RawSource,
  SchemaConfig,
  WikiIndex,
  WikiPage,
} from '../types.ts';

export function slugifyText(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 64) || 'nota'
  );
}

export function normalizeGeminiModelId(model?: string): string {
  const clean = (model || '').trim();
  if (
    !clean ||
    clean.startsWith('gemini-1.5') ||
    clean.startsWith('gemini-2.0') ||
    clean.startsWith('gemini-2.5')
  ) {
    return 'gemini-4-hydrogen';
  }
  return clean;
}

export function normalizeEndpointSpec(spec: ModelEndpointSpec): ModelEndpointSpec {
  return {
    ...spec,
    model:
      spec.provider === 'gemini'
        ? normalizeGeminiModelId(spec.model)
        : spec.model.trim() ||
          (spec.provider === 'openai'
            ? 'gpt-4o-mini'
            : spec.provider === 'anthropic'
              ? 'claude-sonnet-4-20250514'
              : 'llama3.2'),
    effort: spec.effort ?? 'balanced',
  };
}

export function createDefaultLLMProfiles(): LLMProfile[] {
  return [
    {
      id: 'prof_gemini_multimodal',
      name: 'Multimodal + Respaldo Automático',
      description:
        'Perfil principal con Gemini 4 Hydrogen (YouTube, PDF, imágenes) y salto automático a Flash Lite si hay alta demanda (503).',
      primary: {
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        effort: 'balanced',
      },
      fallbacks: [
        {
          provider: 'gemini',
          model: 'gemini-3.1-flash-lite',
          effort: 'low',
        },
      ],
    },
    {
      id: 'prof_local_ollama',
      name: 'Local / Privado (Ollama)',
      description:
        'Ejecuta modelos locales vía Ollama/LM Studio con respaldo opcional en la nube.',
      primary: {
        provider: 'ollama',
        model: 'llama3.2',
        baseUrl: 'http://localhost:11434/v1',
        effort: 'balanced',
      },
      fallbacks: [
        {
          provider: 'gemini',
          model: 'gemini-3.1-flash-lite',
          effort: 'low',
        },
      ],
    },
  ];
}

export function getEffectiveLLMPreferences(
  config?: Partial<SchemaConfig>
): NonNullable<SchemaConfig['llmPreferences']> {
  return {
    provider: config?.llmPreferences?.provider ?? 'gemini',
    geminiModel: normalizeGeminiModelId(config?.llmPreferences?.geminiModel),
    openaiModel: config?.llmPreferences?.openaiModel || 'gpt-4o-mini',
    ollamaBaseUrl: config?.llmPreferences?.ollamaBaseUrl || 'http://localhost:11434/v1',
    ollamaModel: config?.llmPreferences?.ollamaModel || 'llama3.2',
  };
}

export function getEffectiveLLMProfiles(config?: Partial<SchemaConfig>): {
  activeLlmProfileId: string;
  llmProfiles: LLMProfile[];
} {
  if (config?.llmProfiles && config.llmProfiles.length > 0) {
    const normalized = config.llmProfiles.map((p) => ({
      ...p,
      primary: normalizeEndpointSpec(p.primary),
      fallbacks: (p.fallbacks ?? []).map(normalizeEndpointSpec),
    }));
    const activeId =
      normalized.some((p) => p.id === config.activeLlmProfileId) && config.activeLlmProfileId
        ? config.activeLlmProfileId
        : normalized[0].id;
    return { activeLlmProfileId: activeId, llmProfiles: normalized };
  }

  const defaults = createDefaultLLMProfiles();
  if (config?.llmPreferences) {
    const legacy = getEffectiveLLMPreferences(config);
    if (legacy.provider === 'openai') {
      defaults.unshift({
        id: 'prof_custom_migrated',
        name: 'Perfil OpenAI',
        primary: { provider: 'openai', model: legacy.openaiModel || 'gpt-4o-mini', effort: 'balanced' },
        fallbacks: [{ provider: 'gemini', model: 'gemini-4-hydrogen', effort: 'balanced' }],
      });
      return { activeLlmProfileId: 'prof_custom_migrated', llmProfiles: defaults };
    }
    if (legacy.provider === 'ollama') {
      defaults[1] = {
        ...defaults[1],
        primary: {
          provider: 'ollama',
          model: legacy.ollamaModel || 'llama3.2',
          baseUrl: legacy.ollamaBaseUrl || 'http://localhost:11434/v1',
          effort: 'balanced',
        },
      };
      return { activeLlmProfileId: defaults[1].id, llmProfiles: defaults };
    }
    defaults[0].primary.model = normalizeGeminiModelId(legacy.geminiModel);
  }

  return { activeLlmProfileId: defaults[0].id, llmProfiles: defaults };
}

export function getActiveLLMProfile(config?: Partial<SchemaConfig>): LLMProfile {
  const { activeLlmProfileId, llmProfiles } = getEffectiveLLMProfiles(config);
  return llmProfiles.find((p) => p.id === activeLlmProfileId) ?? llmProfiles[0];
}

export function createDefaultSchemaConfig(): SchemaConfig {
  const { activeLlmProfileId, llmProfiles } = getEffectiveLLMProfiles();
  return {
    strictness: 'balanced',
    crossLinkPolicy: 'broad_discovery',
    analysisProfile: 'fast',
    summaryGranularity: 'detailed',
    outputLanguage: 'es',
    includeObsidianFrontmatter: true,
    globalExclusions: '',
    notebookSyncBehavior: 'prompt_after_save',
    maxSourcesPerNotebookDoc: 40,
    activeLlmProfileId,
    llmProfiles,
    llmPreferences: getEffectiveLLMPreferences(),
    domains: [],
  };
}

export function formatEndpointSpecLabel(spec: ModelEndpointSpec): string {
  const base =
    spec.provider === 'gemini'
      ? `Gemini · ${spec.model}`
      : spec.provider === 'openai'
        ? `OpenAI · ${spec.model}`
        : spec.provider === 'anthropic'
          ? `Anthropic · ${spec.model}`
          : spec.provider === 'ollama'
            ? `Ollama · ${spec.model}${spec.baseUrl ? ` (${spec.baseUrl})` : ''}`
            : `OpenAI-Compatible · ${spec.model}`;
  return spec.effort ? `${base} [${spec.effort}]` : base;
}

export function renderSchemaMarkdown(config: SchemaConfig): string {
  const activeProfile = getActiveLLMProfile(config);
  const { llmProfiles } = getEffectiveLLMProfiles(config);
  const fallbacksText =
    activeProfile.fallbacks.length > 0
      ? activeProfile.fallbacks.map((f, i) => `${i + 1}. ${formatEndpointSpecLabel(f)}`).join(' → ')
      : 'Ninguno';

  const domainsSection =
    config.domains.length > 0
      ? config.domains
          .map(
            (d) =>
              `### ${d.name}\n- **ID**: \`${d.id}\`\n- **Cuaderno NotebookLM**: ${d.notebookName}\n- **Descripción**: ${d.description}\n- **Palabras clave**: ${d.keywords.join(', ') || 'N/A'}`
          )
          .join('\n\n')
      : '_Sin ámbitos fijos aún — taxonomía emergente activa desde el arranque en frío._';

  return [
    '# SCHEMA.md — Constitución de la Wiki (Patrón Karpathy)',
    '',
    'Este archivo define las reglas explícitas que la IA aplica al clasificar fuentes, redactar fichas en `/sources` y compilar páginas conceptuales en `/wiki`.',
    '',
    '## Perfiles de Conexión LLM (Patrón gentle-shell)',
    `- **Perfil activo**: **${activeProfile.name}** (\`${activeProfile.id}\`)`,
    `- **Modelo principal**: ${formatEndpointSpecLabel(activeProfile.primary)}`,
    `- **Cadena de respaldo (Failover)**: ${fallbacksText}`,
    `- **Perfiles guardados**: ${llmProfiles.map((p) => p.name).join(' · ')}`,
    '',
    '## Reglas Operativas',
    `- **Rigor de clasificación (Semillero)**: \`${config.strictness}\``,
    `- **Política de enlaces transversales**: \`${config.crossLinkPolicy}\``,
    `- **Perfil de análisis**: \`${config.analysisProfile}\``,
    `- **Granularidad de síntesis**: \`${config.summaryGranularity}\``,
    `- **Idioma de salida**: \`${config.outputLanguage}\``,
    `- **Frontmatter YAML para Obsidian**: \`${config.includeObsidianFrontmatter ? 'activo' : 'desactivado'}\``,
    config.globalExclusions?.trim()
      ? `- **Exclusiones globales**: ${config.globalExclusions.trim()}`
      : '- **Exclusiones globales**: Ninguna',
    '',
    '## Ámbitos Vigentes',
    domainsSection,
    '',
    '## Convenciones de Compilación',
    '- Las fuentes originales en `/sources` son inmutables.',
    '- Las páginas conceptuales en `/wiki` enlazan entre ámbitos usando `[[Nombre del Concepto]]`.',
    '- Las fuentes dudosas o exploratorias se incuban en `/sources/semillero` antes de promoverse a un cuaderno.',
  ].join('\n');
}

export function renderIndexMarkdown(index: WikiIndex): string {
  const domainLines =
    index.schemaConfig.domains.length > 0
      ? index.schemaConfig.domains
          .map((d) => {
            const count = index.sources.filter(
              (s) => s.triageStatus === 'assigned' && s.domainId === d.id
            ).length;
            return `- **${d.name}** (${count} fuentes) → Cuaderno: *${d.notebookName}*`;
          })
          .join('\n')
      : '- Sin ámbitos creados todavía.';

  const seedbedList = index.sources.filter((s) => s.triageStatus === 'seedbed');
  const seedbedLines =
    seedbedList.length > 0
      ? seedbedList
          .map((s) => `- **${s.title}** (${s.kind}) — ${s.oneLineSummary}`)
          .join('\n')
      : '- Semillero vacío.';

  const wikiLines =
    index.wikiPages.length > 0
      ? index.wikiPages
          .map(
            (w) =>
              `- [[${w.title}]] (${w.domainNames.join(', ') || 'Transversal'}) — ${w.oneLineSummary}`
          )
          .join('\n')
      : '- Aún no hay páginas compiladas en `/wiki`.';

  const sourceLines =
    index.sources.length > 0
      ? index.sources
          .map(
            (s) =>
              `- **${s.title}** [${s.domainName ?? 'Semillero'}] (${s.kind}) · ${s.capturedAt.slice(0, 10)}`
          )
          .join('\n')
      : '- Aún no hay fuentes capturadas.';

  return [
    `# INDEX.md — Catálogo de ${index.workspaceName}`,
    '',
    `Actualizado: ${index.updatedAt}`,
    `Total fuentes: ${index.sources.length} · Páginas Wiki: ${index.wikiPages.length} · En Semillero: ${seedbedList.length}`,
    '',
    '## Ámbitos Activos',
    domainLines,
    '',
    '## Páginas Conceptuales (`/wiki`)',
    wikiLines,
    '',
    '## Semillero (`/sources/semillero`)',
    seedbedLines,
    '',
    '## Registro Cronológico de Fuentes (`/sources`)',
    sourceLines,
  ].join('\n');
}

export function renderSourceMarkdown(
  source: RawSource,
  bodyMarkdown: string,
  includeFrontmatter: boolean
): string {
  if (!includeFrontmatter) return bodyMarkdown;

  const fm = [
    '---',
    `id: "${source.id}"`,
    `title: "${source.title.replace(/"/g, '\\"')}"`,
    `kind: ${source.kind}`,
    `origin: "${source.origin.replace(/"/g, '\\"')}"`,
    `author: "${source.author.replace(/"/g, '\\"')}"`,
    `domain: "${source.domainName ?? 'Semillero'}"`,
    `triage_status: ${source.triageStatus}`,
    `captured_at: ${source.capturedAt}`,
    `added_by: "${source.addedBy}"`,
    `tags: [${source.tags.map((t) => `"${t.replace(/"/g, '')}"`).join(', ')}]`,
    `entities: [${source.entities.map((e) => `"${e.replace(/"/g, '')}"`).join(', ')}]`,
    '---',
    '',
  ].join('\n');

  return `${fm}${bodyMarkdown}`;
}

export function buildMergedWikiPageMarkdown(
  existingMarkdown: string | null,
  title: string,
  oneLineSummary: string,
  domainNames: string[],
  tags: string[],
  wikilinks: string[],
  newSectionMarkdown: string,
  sourceTitle: string,
  includeFrontmatter: boolean
): string {
  const fmHeader = includeFrontmatter
    ? [
        '---',
        `title: "${title.replace(/"/g, '\\"')}"`,
        `domains: [${domainNames.map((d) => `"${d.replace(/"/g, '')}"`).join(', ')}]`,
        `tags: [${tags.map((t) => `"${t.replace(/"/g, '')}"`).join(', ')}]`,
        `updated_at: ${new Date().toISOString()}`,
        '---',
        '',
      ].join('\n')
    : '';

  if (existingMarkdown) {
    // Strip old frontmatter if present before updating header
    const withoutFm = existingMarkdown.replace(/^---[\s\S]*?---\n+/, '').trim();
    const linkLines = wikilinks
      .map((l) => `- [[${l.replace(/^\[\[|\]\]$/g, '')}]]`)
      .join('\n');
    const addition = [
      '',
      `### Aporte desde: ${sourceTitle}`,
      newSectionMarkdown.trim(),
      linkLines ? `\n**Conexiones sugeridas**:\n${linkLines}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return `${fmHeader}${withoutFm}\n${addition}\n`;
  }

  const linkSection =
    wikilinks.length > 0
      ? `\n## Enlaces Transversales\n${wikilinks.map((l) => `- [[${l.replace(/^\[\[|\]\]$/g, '')}]]`).join('\n')}`
      : '';

  return [
    `${fmHeader}# ${title}`,
    '',
    `> ${oneLineSummary}`,
    '',
    `### Síntesis inicial desde: ${sourceTitle}`,
    newSectionMarkdown.trim(),
    linkSection,
  ]
    .filter(Boolean)
    .join('\n');
}

export function computeBacklinksForPage(
  targetTitle: string,
  index: WikiIndex
): Array<{ id: string; docType: 'wiki' | 'source'; title: string; domainLabel: string }> {
  const normalized = targetTitle.toLowerCase();
  const refs: Array<{ id: string; docType: 'wiki' | 'source'; title: string; domainLabel: string }> =
    [];

  for (const page of index.wikiPages) {
    if (page.title.toLowerCase() === normalized) continue;
    if (page.wikilinks.some((l) => l.toLowerCase() === normalized)) {
      refs.push({
        id: page.id,
        docType: 'wiki',
        title: page.title,
        domainLabel: page.domainNames.join(', ') || 'Transversal',
      });
    }
  }

  for (const src of index.sources) {
    if (src.wikilinks.some((l) => l.toLowerCase() === normalized)) {
      refs.push({
        id: src.id,
        docType: 'source',
        title: src.title,
        domainLabel: src.domainName ?? 'Semillero',
      });
    }
  }

  return refs;
}

export function renderNotebookCategoryHtml(
  domain: DomainCategory,
  sources: RawSource[],
  wikiPages: WikiPage[]
): string {
  const escapeHtml = (str: string) =>
    str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const sourceBlocks = sources
    .map(
      (s) => `
      <h2>${escapeHtml(s.title)}</h2>
      <p><strong>Tipo:</strong> ${escapeHtml(s.kind)} | <strong>Origen:</strong> ${escapeHtml(s.origin)} | <strong>Autor:</strong> ${escapeHtml(s.author)} | <strong>Fecha:</strong> ${escapeHtml(s.capturedAt.slice(0, 10))}</p>
      <p><strong>Etiquetas:</strong> ${escapeHtml(s.tags.join(', '))}</p>
      <p>${escapeHtml(s.fullSummary)}</p>
      <ul>${s.keyTakeaways.map((k) => `<li>${escapeHtml(k)}</li>`).join('')}</ul>
      <hr />
    `
    )
    .join('\n');

  const conceptBlocks = wikiPages
    .map(
      (w) =>
        `<li><strong>${escapeHtml(w.title)}</strong>: ${escapeHtml(w.oneLineSummary)}</li>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escapeHtml(domain.notebookName)}</title></head>
<body>
  <h1>${escapeHtml(domain.notebookName)}</h1>
  <p><strong>Ámbito:</strong> ${escapeHtml(domain.name)} — ${escapeHtml(domain.description)}</p>
  <p><em>Documento compilado automáticamente por Synapse Wiki para importar en NotebookLM.</em></p>
  <p><strong>Total de fuentes incluidas:</strong> ${sources.length}</p>
  <h2>Conceptos Wiki Vinculados</h2>
  <ul>${conceptBlocks || '<li>Sin conceptos compilados aún.</li>'}</ul>
  <hr />
  <h1>Fuentes y Síntesis</h1>
  ${sourceBlocks || '<p>Aún no hay fuentes asignadas a este ámbito.</p>'}
</body>
</html>`;
}

export function formatSourceBundleForNotebookLM(
  domain: DomainCategory,
  sources: RawSource[]
): string {
  const urls = sources
    .filter((s) => s.kind === 'youtube' || s.kind === 'web')
    .map((s) => s.origin);

  const summaries = sources
    .map(
      (s) =>
        `### ${s.title} (${s.kind})\nOrigen: ${s.origin}\nEtiquetas: ${s.tags.join(', ')}\nResumen: ${s.oneLineSummary}\nPuntos clave:\n${s.keyTakeaways.map((k) => `- ${k}`).join('\n')}`
    )
    .join('\n\n---\n\n');

  return [
    `CUADERNO NOTEBOOKLM: ${domain.notebookName}`,
    `ÁMBITO: ${domain.name}`,
    '',
    urls.length > 0 ? `ENLACES DIRECTOS PARA "AÑADIR FUENTE -> SITIO WEB / YOUTUBE":\n${urls.join('\n')}` : '',
    '',
    `SÍNTESIS COMPILADA:\n${summaries}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildSourceFromAnalyzeResult(
  result: AnalyzeResult,
  params: {
    id: string;
    addedBy: string;
    focusPrompt?: string;
    triageStatus: 'assigned' | 'seedbed';
    domainId: string | null;
    domainName: string | null;
    sourceMarkdownFileId: string;
    sourceMarkdownPath: string;
    sourceMarkdownModifiedTime?: string;
    attachmentFileId?: string;
    attachmentFileName?: string;
  }
): RawSource {
  return {
    id: params.id,
    kind: result.kind,
    origin: result.origin,
    mimeType: result.mimeType,
    dedupeKey: result.dedupeKey,
    title: result.title,
    author: result.author,
    capturedAt: new Date().toISOString(),
    addedBy: params.addedBy,
    focusPrompt: params.focusPrompt,
    triageStatus: params.triageStatus,
    domainId: params.domainId,
    domainName: params.domainName,
    affinityScore: result.topAffinityScore,
    decisionReason: result.decisionReason,
    suggestedCandidates: result.candidates,
    proposedNewDomainName: result.proposedNewDomain?.name,
    tags: result.tags,
    entities: result.entities,
    oneLineSummary: result.oneLineSummary,
    fullSummary: result.fullSummary,
    keyTakeaways: result.keyTakeaways,
    wikilinks: result.wikilinks,
    sourceMarkdownFileId: params.sourceMarkdownFileId,
    sourceMarkdownPath: params.sourceMarkdownPath,
    sourceMarkdownModifiedTime: params.sourceMarkdownModifiedTime,
    attachmentFileId: params.attachmentFileId,
    attachmentFileName: params.attachmentFileName,
  };
}
