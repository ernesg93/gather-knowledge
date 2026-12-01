import { computeBacklinksForPage } from './markdownUtils.ts';
import type { WikiAuditFlag, WikiIndex, WikiLintIssue, WikiPage } from '../types.ts';

function normalizeTokenText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenJaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeTokenText(a).split(' ').filter((t) => t.length > 2));
  const tokensB = new Set(normalizeTokenText(b).split(' ').filter((t) => t.length > 2));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function normalizedIntersectionCount(a: string[], b: string[]): number {
  const setA = new Set(a.map((v) => normalizeTokenText(v)).filter((v) => v.length > 1));
  const setB = new Set(b.map((v) => normalizeTokenText(v)).filter((v) => v.length > 1));
  let count = 0;
  for (const item of setA) {
    if (setB.has(item)) count++;
  }
  return count;
}

export function isWikiPageStub(page: WikiPage): boolean {
  const lowerTags = page.tags.map((t) => t.trim().toLowerCase());
  if (lowerTags.includes('pendiente-desarrollo') || lowerTags.includes('stub')) {
    return true;
  }
  const summary = page.oneLineSummary.trim();
  if (summary.startsWith('Página puente creada')) {
    return true;
  }
  const isQaArchive = lowerTags.includes('qa-archive');
  if (!isQaArchive && page.sourceIds.length === 0 && summary.length < 75) {
    return true;
  }
  return summary.length < 35;
}

export function runStructuralWikiLint(index: WikiIndex): WikiLintIssue[] {
  const issues: WikiLintIssue[] = [];
  const pageTitleMap = new Map(
    index.wikiPages.map((p) => [p.title.trim().toLowerCase(), p])
  );
  const pageSlugMap = new Map(index.wikiPages.map((p) => [p.slug.toLowerCase(), p]));

  // 1. Broken [[wikilinks]] across Wiki pages and assigned sources
  const brokenRefs = new Map<
    string,
    {
      displayLink: string;
      wikiIds: Set<string>;
      sourceIds: Set<string>;
      referencingTitles: Set<string>;
    }
  >();

  const registerBrokenLink = (
    rawLink: string,
    docType: 'wiki' | 'source',
    docId: string,
    docTitle: string
  ) => {
    const clean = rawLink.replace(/^\[\[|\]\]$/g, '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (pageTitleMap.has(key) || pageSlugMap.has(key)) return;

    const existing = brokenRefs.get(key) ?? {
      displayLink: clean,
      wikiIds: new Set<string>(),
      sourceIds: new Set<string>(),
      referencingTitles: new Set<string>(),
    };
    if (docType === 'wiki') existing.wikiIds.add(docId);
    else existing.sourceIds.add(docId);
    existing.referencingTitles.add(docTitle);
    brokenRefs.set(key, existing);
  };

  for (const page of index.wikiPages) {
    for (const link of page.wikilinks) {
      registerBrokenLink(link, 'wiki', page.id, page.title);
    }
  }

  for (const src of index.sources) {
    if (src.triageStatus !== 'assigned') continue;
    for (const link of src.wikilinks) {
      registerBrokenLink(link, 'source', src.id, src.title);
    }
  }

  for (const [key, entry] of brokenRefs.entries()) {
    const refTitles = Array.from(entry.referencingTitles);
    // Find closest existing page candidate if similarity is reasonably high
    let bestMatchTitle: string | undefined;
    let bestSim = 0;
    for (const p of index.wikiPages) {
      const sim = tokenJaccardSimilarity(entry.displayLink, p.title);
      if (sim > bestSim) {
        bestSim = sim;
        bestMatchTitle = p.title;
      }
    }

    issues.push({
      id: `broken_${key}`,
      kind: 'broken_wikilink',
      severity: 'warning',
      sourceType: 'structural',
      title: `Enlace roto: [[${entry.displayLink}]]`,
      description: `Referenciado en ${refTitles.slice(0, 3).join(', ')}${refTitles.length > 3 ? ` y ${refTitles.length - 3} más` : ''}, pero aún no existe ninguna página en /wiki con ese título.`,
      affectedWikiIds: Array.from(entry.wikiIds),
      affectedSourceIds: Array.from(entry.sourceIds),
      affectedTitles: refTitles,
      missingLinkTitle: entry.displayLink,
      suggestedTargetTitle: bestSim >= 0.5 ? bestMatchTitle : undefined,
      suggestedActionLabel: 'Crear página puente',
    });
  }

  // 2. Stub pages needing development or consolidation
  for (const page of index.wikiPages) {
    if (!isWikiPageStub(page)) continue;

    let bestCandidate: WikiPage | undefined;
    let bestScore = 0;
    const pageTitleLower = page.title.trim().toLowerCase();

    for (const other of index.wikiPages) {
      if (other.id === page.id || isWikiPageStub(other)) continue;
      const titleSim = tokenJaccardSimilarity(page.title, other.title);
      const sharedEntities = normalizedIntersectionCount(page.entities, other.entities);
      const sharedTags = normalizedIntersectionCount(
        page.tags.filter((t) => t !== 'pendiente-desarrollo'),
        other.tags
      );
      const linksTogether =
        page.wikilinks.some((l) => l.trim().toLowerCase() === other.title.trim().toLowerCase()) ||
        other.wikilinks.some((l) => l.trim().toLowerCase() === pageTitleLower);

      const candidateScore =
        titleSim * 1.2 +
        (sharedEntities >= 1 ? 0.25 : 0) +
        (sharedTags >= 1 ? 0.15 : 0) +
        (linksTogether ? 0.2 : 0);

      if ((titleSim >= 0.34 || (linksTogether && (sharedEntities >= 1 || sharedTags >= 1))) && candidateScore > bestScore) {
        bestScore = candidateScore;
        bestCandidate = other;
      }
    }

    issues.push({
      id: `stub_${page.id}`,
      kind: 'stub_page',
      severity: 'warning',
      sourceType: 'structural',
      title: `Stub por desarrollar o consolidar: «${page.title}»`,
      description: bestCandidate
        ? `Es un borrador o página puente con poca profundidad (${page.sourceIds.length} fuentes). Puede consolidarse dentro de «${bestCandidate.title}» o ampliarse con nuevas fuentes.`
        : `Es un borrador o página puente pendiente de desarrollo (${page.sourceIds.length} fuentes). Conviene ampliarla o fusionarla con una página relacionada.`,
      affectedWikiIds: bestCandidate ? [page.id, bestCandidate.id] : [page.id],
      affectedSourceIds: [],
      affectedTitles: bestCandidate ? [page.title, bestCandidate.title] : [page.title],
      suggestedTargetTitle: bestCandidate?.title,
      suggestedActionLabel: bestCandidate ? 'Consolidar stub' : 'Abrir o consolidar',
    });
  }

  // 3. Orphan Wiki pages (no incoming backlinks when wiki has >= 2 pages, or 0 linked sources)
  if (index.wikiPages.length >= 2) {
    for (const page of index.wikiPages) {
      const backlinks = computeBacklinksForPage(page.title, index);
      if (backlinks.length === 0 && page.wikilinks.length === 0) {
        issues.push({
          id: `orphan_${page.id}`,
          kind: 'orphan_page',
          severity: 'warning',
          sourceType: 'structural',
          title: `Página aislada: ${page.title}`,
          description:
            'No recibe enlaces entrantes desde otras notas ni enlaza hacia ningún concepto de la Wiki.',
          affectedWikiIds: [page.id],
          affectedSourceIds: [],
          affectedTitles: [page.title],
          suggestedActionLabel: 'Abrir y enlazar',
        });
      } else if (backlinks.length === 0) {
        issues.push({
          id: `no_backlinks_${page.id}`,
          kind: 'orphan_page',
          severity: 'info',
          sourceType: 'structural',
          title: `Sin retroenlaces: ${page.title}`,
          description:
            'Ninguna otra página o fuente apunta todavía hacia este concepto mediante [[wikilinks]].',
          affectedWikiIds: [page.id],
          affectedSourceIds: [],
          affectedTitles: [page.title],
          suggestedActionLabel: 'Abrir página',
        });
      }
    }
  }

  // 4. Assigned sources not referenced by any Wiki page
  const referencedSourceIds = new Set<string>();
  for (const page of index.wikiPages) {
    for (const sid of page.sourceIds) {
      referencedSourceIds.add(sid);
    }
  }

  for (const src of index.sources) {
    if (src.triageStatus === 'assigned' && !referencedSourceIds.has(src.id)) {
      issues.push({
        id: `unlinked_src_${src.id}`,
        kind: 'unlinked_source',
        severity: 'info',
        sourceType: 'structural',
        title: `Fuente sin página Wiki: ${src.title}`,
        description: `Está asignada al ámbito «${src.domainName ?? 'General'}», pero no está vinculada a ninguna página conceptual en /wiki.`,
        affectedWikiIds: [],
        affectedSourceIds: [src.id],
        affectedTitles: [src.title],
        suggestedActionLabel: 'Ver ficha de fuente',
      });
    }
  }

  // 5. Redundant or near-duplicate Wiki pages (title similarity OR high domain/entity/summary overlap)
  for (let i = 0; i < index.wikiPages.length; i++) {
    for (let j = i + 1; j < index.wikiPages.length; j++) {
      const a = index.wikiPages[i];
      const b = index.wikiPages[j];
      const normA = normalizeTokenText(a.title);
      const normB = normalizeTokenText(b.title);
      const titleSim = tokenJaccardSimilarity(a.title, b.title);
      const contains =
        normA.length >= 5 &&
        normB.length >= 5 &&
        (normA.includes(normB) || normB.includes(normA));

      const isTitleDuplicate = normA === normB || titleSim >= 0.68 || contains;

      const sameDomain =
        a.domainIds.some((d) => b.domainIds.includes(d)) ||
        (a.domainIds.length === 0 && b.domainIds.length === 0);
      const sharedEntities = normalizedIntersectionCount(a.entities, b.entities);
      const sharedTags = normalizedIntersectionCount(
        a.tags.filter((t) => t !== 'pendiente-desarrollo' && t !== 'qa-archive'),
        b.tags.filter((t) => t !== 'pendiente-desarrollo' && t !== 'qa-archive')
      );
      const summarySim = tokenJaccardSimilarity(a.oneLineSummary, b.oneLineSummary);
      const isContentRedundant =
        sameDomain &&
        (sharedEntities >= 2 ||
          (summarySim >= 0.55 && (titleSim >= 0.28 || sharedTags >= 1 || sharedEntities >= 1)) ||
          (sharedTags >= 2 && titleSim >= 0.34));

      if (isTitleDuplicate || isContentRedundant) {
        issues.push({
          id: `sim_page_${a.id}_${b.id}`,
          kind: 'similar_titles',
          severity: 'warning',
          sourceType: 'structural',
          title: isTitleDuplicate
            ? `Posibles páginas duplicadas: «${a.title}» y «${b.title}»`
            : `Páginas redundantes para consolidar: «${a.title}» y «${b.title}»`,
          description: isTitleDuplicate
            ? 'Los títulos comparten alta similitud léxica. Conviene consolidarlas en una sola página o diferenciarlas claramente.'
            : 'Comparten ámbito y alta superposición en entidades, etiquetas o resumen. Conviene evaluar su fusión.',
          affectedWikiIds: [a.id, b.id],
          affectedSourceIds: [],
          affectedTitles: [a.title, b.title],
          suggestedActionLabel: 'Consolidar y fusionar',
        });
      }
    }
  }

  // 6. Near-duplicate domain names
  for (let i = 0; i < index.schemaConfig.domains.length; i++) {
    for (let j = i + 1; j < index.schemaConfig.domains.length; j++) {
      const d1 = index.schemaConfig.domains[i];
      const d2 = index.schemaConfig.domains[j];
      const sim = tokenJaccardSimilarity(d1.name, d2.name);
      if (sim >= 0.65) {
        issues.push({
          id: `sim_dom_${d1.id}_${d2.id}`,
          kind: 'similar_tags',
          severity: 'info',
          sourceType: 'structural',
          title: `Ámbitos muy similares: «${d1.name}» y «${d2.name}»`,
          description:
            'Dos categorías de tu esquema tienen nombres muy cercanos; considera consolidarlos en Esquema y rigor.',
          affectedWikiIds: [],
          affectedSourceIds: [],
          affectedTitles: [d1.name, d2.name],
        });
      }
    }
  }

  const severityRank: Record<WikiLintIssue['severity'], number> = {
    conflict: 0,
    warning: 1,
    info: 2,
  };
  return issues.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
}

export interface WikiAuditResult {
  auditedAt: string;
  stubPageIds: string[];
  redundantPageIds: string[];
  flaggedMap: Record<string, WikiAuditFlag[]>;
  issues: WikiLintIssue[];
  changedPageFlaggedCount: number;
  headline: string | null;
}

export function runSimpleWikiChangeAudit(
  index: WikiIndex,
  changedPageIds: string[] = []
): WikiAuditResult {
  const allIssues = runStructuralWikiLint(index);
  const stubSet = new Set<string>();
  const redundantSet = new Set<string>();

  for (const page of index.wikiPages) {
    if (isWikiPageStub(page)) {
      stubSet.add(page.id);
    }
  }

  const relevantIssues = allIssues.filter((issue) => {
    if (issue.kind === 'stub_page') {
      if (issue.affectedWikiIds[0]) stubSet.add(issue.affectedWikiIds[0]);
      return true;
    }
    if (issue.kind === 'similar_titles' || issue.kind === 'merge_suggestion') {
      for (const id of issue.affectedWikiIds) {
        redundantSet.add(id);
      }
      return true;
    }
    return false;
  });

  const flaggedMap: Record<string, WikiAuditFlag[]> = {};
  for (const page of index.wikiPages) {
    const flags: WikiAuditFlag[] = [];
    if (stubSet.has(page.id)) flags.push('stub');
    if (redundantSet.has(page.id)) flags.push('redundant');
    if (flags.length > 0) {
      flaggedMap[page.id] = flags;
    }
  }

  const changedSet = new Set(changedPageIds);
  const changedPageFlaggedCount = Array.from(changedSet).filter(
    (id) => Boolean(flaggedMap[id]?.length)
  ).length;

  // Prioritize issues touching recently changed Wiki pages
  const sortedIssues = [...relevantIssues].sort((a, b) => {
    const aTouchesChanged = a.affectedWikiIds.some((id) => changedSet.has(id)) ? 0 : 1;
    const bTouchesChanged = b.affectedWikiIds.some((id) => changedSet.has(id)) ? 0 : 1;
    return aTouchesChanged - bTouchesChanged;
  });

  const stubCount = stubSet.size;
  const redundantIssueCount = relevantIssues.filter(
    (i) => i.kind === 'similar_titles' || i.kind === 'merge_suggestion'
  ).length;

  let headline: string | null = null;
  if (stubCount > 0 || redundantIssueCount > 0) {
    const parts: string[] = [];
    if (stubCount > 0) {
      parts.push(`${stubCount} stub${stubCount === 1 ? '' : 's'}`);
    }
    if (redundantIssueCount > 0) {
      parts.push(
        `${redundantIssueCount} grupo${redundantIssueCount === 1 ? '' : 's'} redundante${redundantIssueCount === 1 ? '' : 's'}`
      );
    }
    headline = `Auditoría automática: ${parts.join(' y ')} marcado${stubCount + redundantIssueCount === 1 ? '' : 's'} para consolidación.`;
  }

  return {
    auditedAt: new Date().toISOString(),
    stubPageIds: Array.from(stubSet),
    redundantPageIds: Array.from(redundantSet),
    flaggedMap,
    issues: sortedIssues,
    changedPageFlaggedCount,
    headline,
  };
}

export function applySimpleWikiAuditFlags(
  index: WikiIndex,
  changedPageIds: string[] = []
): { index: WikiIndex; audit: WikiAuditResult } {
  const audit = runSimpleWikiChangeAudit(index, changedPageIds);
  const nextPages: WikiPage[] = index.wikiPages.map((page) => {
    const flags = audit.flaggedMap[page.id];
    if (flags && flags.length > 0) {
      return { ...page, auditFlags: flags };
    }
    if (page.auditFlags) {
      const { auditFlags: _removed, ...rest } = page;
      return rest;
    }
    return page;
  });

  return {
    index: {
      ...index,
      wikiPages: nextPages,
    },
    audit,
  };
}
