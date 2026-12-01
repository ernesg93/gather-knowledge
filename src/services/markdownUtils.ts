import type {
  AnalyzeResult,
  DomainCategory,
  LLMProfile,
  ModelEndpointSpec,
  RawSource,
  SchemaConfig,
  VaultLogEntry,
  VaultLogOperation,
  VaultPersistLogContext,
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
    '- Las páginas conceptuales en `/wiki` se sintetizan sobre su estado previo y enlazan entre ámbitos usando `[[Nombre del Concepto]]`.',
    '- Las fuentes dudosas o exploratorias se incuban en `/sources/semillero` antes de promoverse a un cuaderno.',
    '- La bitácora cronológica de operaciones se registra en `log.md`.',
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
          .map((w) => {
            const flagLabel =
              w.auditFlags && w.auditFlags.length > 0
                ? ` [${w.auditFlags
                    .map((f) => (f === 'stub' ? 'stub' : 'consolidar'))
                    .join(' · ')}]`
                : '';
            return `- [[${w.title}]] (${w.domainNames.join(', ') || 'Transversal'})${flagLabel} — ${w.oneLineSummary}`;
          })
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

export function renderConsciousMergedWikiPageMarkdown(
  mergedBodyMarkdown: string,
  title: string,
  domainNames: string[],
  tags: string[],
  includeFrontmatter: boolean
): string {
  const cleanBody = mergedBodyMarkdown.replace(/^---[\s\S]*?---\n+/, '').trim();
  if (!includeFrontmatter) return `${cleanBody}\n`;

  const fmHeader = [
    '---',
    `title: "${title.replace(/"/g, '\\"')}"`,
    `domains: [${domainNames.map((d) => `"${d.replace(/"/g, '')}"`).join(', ')}]`,
    `tags: [${tags.map((t) => `"${t.replace(/"/g, '')}"`).join(', ')}]`,
    `updated_at: ${new Date().toISOString()}`,
    '---',
    '',
  ].join('\n');

  return `${fmHeader}${cleanBody}\n`;
}

export function renderNewWikiStubMarkdown(
  title: string,
  domainNames: string[],
  referencingTitles: string[],
  includeFrontmatter: boolean
): string {
  const fmHeader = includeFrontmatter
    ? [
        '---',
        `title: "${title.replace(/"/g, '\\"')}"`,
        `domains: [${domainNames.map((d) => `"${d.replace(/"/g, '')}"`).join(', ')}]`,
        `tags: ["pendiente-desarrollo"]`,
        `updated_at: ${new Date().toISOString()}`,
        '---',
        '',
      ].join('\n')
    : '';

  const refsBlock =
    referencingTitles.length > 0
      ? `\n## Mencionado en\n${referencingTitles.map((t) => `- [[${t}]]`).join('\n')}`
      : '';

  return [
    `${fmHeader}# ${title}`,
    '',
    `> Página puente creada desde Salud y Lint para resolver enlaces existentes.`,
    '',
    `## Síntesis`,
    `Concepto pendiente de ampliar al capturar o consolidar nuevas fuentes relacionadas.`,
    refsBlock,
  ]
    .filter(Boolean)
    .join('\n');
}

const LOG_HEADER = [
  '# log.md — Bitácora Cronológica de la Bóveda',
  '',
  'Registro cronológico de ingestas, promociones del Semillero, consolidaciones en `/wiki`, archivados de Q&A y reparaciones de Lint.',
  '',
].join('\n');

export function createInitialVaultLogMarkdown(): string {
  return LOG_HEADER;
}

export function appendVaultLogMarkdown(
  existingLogMarkdown: string | null,
  entry: VaultLogEntry
): string {
  const base = existingLogMarkdown?.trim() ? existingLogMarkdown.trimEnd() : LOG_HEADER.trimEnd();
  const stamp = entry.timestamp.slice(0, 16).replace('T', ' ');
  const targetsPart =
    entry.targets.length > 0 ? ` — ${entry.targets.map((t) => `\`${t}\``).join(', ')}` : '';
  const line = `- **${stamp}** · \`${entry.operation}\` · ${entry.summary}${targetsPart}`;
  return `${base}\n${line}\n`;
}

const VALID_LOG_OPS = new Set<VaultLogOperation>([
  'INGEST',
  'SEEDBED_PROMOTE',
  'WIKI_EDIT',
  'QA_ARCHIVE',
  'LINT_FIX',
  'DELETE',
  'SCHEMA_UPDATE',
  'UNDO',
]);

export function inferVaultLogEntryFromDiff(
  prevIndex: WikiIndex | null,
  nextIndex: WikiIndex,
  explicitContext?: VaultPersistLogContext
): VaultLogEntry | null {
  if (explicitContext?.skipLog) {
    return null;
  }

  const timestamp = new Date().toISOString();
  if (explicitContext) {
    return {
      timestamp,
      operation: explicitContext.operation,
      summary: explicitContext.summary,
      targets: explicitContext.targets,
    };
  }

  if (!prevIndex) {
    return {
      timestamp,
      operation: 'SCHEMA_UPDATE',
      summary: `Índice de bóveda actualizado (${nextIndex.wikiPages.length} páginas Wiki · ${nextIndex.sources.length} fuentes)`,
      targets: ['index.json', 'INDEX.md'],
    };
  }

  const prevPageMap = new Map(prevIndex.wikiPages.map((p) => [p.id, p]));
  const nextPageMap = new Map(nextIndex.wikiPages.map((p) => [p.id, p]));
  const addedPages = nextIndex.wikiPages.filter((p) => !prevPageMap.has(p.id));
  const removedPages = prevIndex.wikiPages.filter((p) => !nextPageMap.has(p.id));
  const updatedPages = nextIndex.wikiPages.filter((p) => {
    const prev = prevPageMap.get(p.id);
    return prev && (prev.updatedAt !== p.updatedAt || prev.modifiedTime !== p.modifiedTime);
  });

  const prevSourceIds = new Set(prevIndex.sources.map((s) => s.id));
  const nextSourceIds = new Set(nextIndex.sources.map((s) => s.id));
  const addedSources = nextIndex.sources.filter((s) => !prevSourceIds.has(s.id));
  const removedSources = prevIndex.sources.filter((s) => !nextSourceIds.has(s.id));

  if (addedSources.length > 0) {
    const targets = [
      ...addedSources.slice(0, 3).map((s) => s.title),
      ...addedPages.slice(0, 3).map((p) => p.filePath),
      ...updatedPages.slice(0, 3).map((p) => p.filePath),
    ];
    return {
      timestamp,
      operation: 'INGEST',
      summary:
        addedSources.length === 1
          ? `Escritura automática: ingesta de «${addedSources[0].title}»`
          : `Escritura automática: ingesta en lote de ${addedSources.length} fuentes`,
      targets: Array.from(new Set(targets)),
    };
  }

  if (removedPages.length > 0 && updatedPages.length > 0) {
    return {
      timestamp,
      operation: 'LINT_FIX',
      summary: `Fusión automática: «${updatedPages[0].title}» consolidó ${removedPages.length} página(s)`,
      targets: [updatedPages[0].filePath, ...removedPages.slice(0, 4).map((p) => p.filePath)],
    };
  }

  if (removedPages.length > 0 || removedSources.length > 0) {
    return {
      timestamp,
      operation: 'DELETE',
      summary: `Elemento(s) movido(s) a la Papelera de Drive`,
      targets: [
        ...removedPages.map((p) => p.title),
        ...removedSources.map((s) => s.title),
      ].slice(0, 5),
    };
  }

  if (addedPages.length > 0 || updatedPages.length > 0) {
    const touched = [...addedPages, ...updatedPages];
    return {
      timestamp,
      operation: 'WIKI_EDIT',
      summary:
        touched.length === 1
          ? `Actualización en «${touched[0].title}»`
          : `Actualización en ${touched.length} páginas Wiki`,
      targets: touched.slice(0, 5).map((p) => p.filePath),
    };
  }

  return {
    timestamp,
    operation: 'SCHEMA_UPDATE',
    summary: `Actualización de metadatos y esquema de bóveda`,
    targets: ['index.json', 'INDEX.md'],
  };
}

export function parseVaultLogEntries(logMarkdown: string): VaultLogEntry[] {
  const entries: VaultLogEntry[] = [];
  const lines = logMarkdown.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    const match = line.match(
      /^-\s+\*\*([^*]+)\*\*\s+·\s+`([A-Z_]+)`\s+·\s+(.+)$/
    );
    if (!match) continue;
    const timestamp = match[1].trim();
    const opRaw = match[2].trim() as VaultLogOperation;
    const operation: VaultLogOperation = VALID_LOG_OPS.has(opRaw) ? opRaw : 'WIKI_EDIT';
    const rest = match[3].trim();
    const dashIdx = rest.lastIndexOf(' — ');
    let summary = rest;
    let targets: string[] = [];
    if (dashIdx > 0) {
      summary = rest.slice(0, dashIdx).trim();
      const targetStr = rest.slice(dashIdx + 3).trim();
      targets = targetStr
        .split(',')
        .map((t) => t.trim().replace(/^`|`$/g, ''))
        .filter(Boolean);
    }
    entries.push({ timestamp, operation, summary, targets });
  }
  return entries.reverse();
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

export async function parseApiJson<T>(res: Response, fallbackMessage: string): Promise<T> {
  const rawText = await res.text();
  const contentType = res.headers.get('content-type') || '';
  const trimmed = rawText.trim();

  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`${fallbackMessage} (HTTP ${res.status}).`);
    }
    return {} as T;
  }

  const looksLikeHtml =
    contentType.includes('text/html') || /^<(?:!doctype|html)/i.test(trimmed);

  if (looksLikeHtml) {
    const titleMatch = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i);
    const htmlTitle = titleMatch?.[1]?.replace(/\s+/g, ' ').trim();
    const redirectNote = res.redirected ? ' · redirigido por sesión/proxy' : '';

    if (res.status === 504 || res.status === 408) {
      throw new Error(
        `El servidor tardó demasiado en responder (HTTP ${res.status}). Reintenta en unos segundos o usa «Análisis rápido» / transcripción manual.`
      );
    }
    if (res.status === 502 || res.status === 503) {
      throw new Error(
        `El servicio no está disponible temporalmente (HTTP ${res.status}). Vuelve a intentarlo en unos segundos.`
      );
    }
    if (res.redirected || (htmlTitle && /sign in|iniciar sesi[oó]n|google accounts/i.test(htmlTitle))) {
      throw new Error(
        `La sesión del proxy de vista previa redirigió la petición (${htmlTitle || 'autenticación'} · HTTP ${res.status}). Recarga la página e intenta de nuevo.`
      );
    }
    if (htmlTitle && /starting server/i.test(htmlTitle)) {
      throw new Error(
        `El servidor de vista previa está iniciando o reiniciándose («${htmlTitle}»). Espera unos segundos y vuelve a intentarlo.`
      );
    }
    const detail = htmlTitle ? `«${htmlTitle}» · HTTP ${res.status}${redirectNote}` : `HTTP ${res.status}${redirectNote}`;
    throw new Error(
      `${fallbackMessage} (el servidor devolvió HTML en lugar de JSON · ${detail}).`
    );
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new Error(
      res.ok
        ? `${fallbackMessage} (respuesta JSON inválida del servidor).`
        : `${fallbackMessage} (HTTP ${res.status}): ${trimmed.slice(0, 180)}`
    );
  }
}

export async function fetchApiJsonWithRetry<T>(
  url: string,
  init: RequestInit,
  fallbackMessage: string
): Promise<{ res: Response; data: T }> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      ...init,
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        ...(init.headers ?? {}),
      },
    });
    try {
      const data = await parseApiJson<T>(res, fallbackMessage);
      return { res, data };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      const isTransientHtmlOrGateway =
        attempt === 0 &&
        (msg.includes('devolvió HTML') ||
          msg.includes('HTTP 502') ||
          msg.includes('HTTP 503'));
      if (!isTransientHtmlOrGateway) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 1200));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(fallbackMessage);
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

export function stripYamlFrontmatter(markdown: string): string {
  return markdown.replace(/^---[\s\S]*?---\r?\n+/, '').trim();
}

export function rewriteWikilinksInMarkdown(
  markdown: string,
  oldTitles: string[],
  newTitle: string
): { updated: string; changed: boolean } {
  const normalizedOlds = new Set(
    oldTitles
      .map((t) => t.replace(/^\[\[|\]\]$/g, '').trim().toLowerCase())
      .filter((t) => t && t !== newTitle.trim().toLowerCase())
  );
  if (normalizedOlds.size === 0) {
    return { updated: markdown, changed: false };
  }

  let changed = false;
  const updated = markdown.replace(/\[\[([^\]]+)\]\]/g, (full, inner: string) => {
    const clean = inner.trim();
    if (normalizedOlds.has(clean.toLowerCase())) {
      changed = true;
      return `[[${newTitle.trim()}]]`;
    }
    return full;
  });

  return { updated, changed };
}

