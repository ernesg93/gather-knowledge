import type { RetrievedDocCandidate, WikiIndex } from '../types.ts';

const STOPWORDS = new Set([
  // Spanish
  'a', 'al', 'algo', 'algunas', 'algunos', 'ante', 'antes', 'como', 'con', 'contra', 'cual',
  'cuando', 'de', 'del', 'desde', 'donde', 'durante', 'e', 'el', 'ella', 'ellas', 'ellos',
  'en', 'entre', 'era', 'es', 'esa', 'esas', 'ese', 'eso', 'esos', 'esta', 'estas', 'este',
  'esto', 'estos', 'fue', 'ha', 'han', 'hasta', 'hay', 'la', 'las', 'le', 'les', 'lo', 'los',
  'mas', 'me', 'mi', 'muy', 'ni', 'no', 'nos', 'o', 'otra', 'otro', 'para', 'pero', 'por',
  'que', 'quien', 'se', 'si', 'sin', 'sobre', 'son', 'su', 'sus', 'te', 'tiene', 'todo', 'tu',
  'un', 'una', 'uno', 'unos', 'y', 'ya',
  // English
  'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he', 'in', 'is', 'it',
  'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were', 'will', 'with', 'what', 'how',
  'why', 'when', 'which', 'about', 'can', 'this', 'these', 'those',
]);

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !STOPWORDS.has(token));
}

interface IndexedDoc {
  id: string;
  docType: 'wiki' | 'source';
  title: string;
  domainLabel: string;
  domainId?: string | null;
  oneLineSummary: string;
  tags: string[];
  wikilinks: string[];
  driveFileId: string;
  modifiedTime?: string;
  fieldTokens: {
    title: string[];
    tagsAndEntities: string[];
    summary: string[];
    domain: string[];
  };
}

const FIELD_WEIGHTS = {
  title: 3.0,
  tagsAndEntities: 2.5,
  summary: 1.5,
  domain: 1.2,
};

function computeFieldBM25(
  queryTerms: string[],
  docsTokens: string[][],
  docIndex: number,
  k1 = 1.5,
  b = 0.75
): { score: number; matched: string[] } {
  const N = docsTokens.length;
  if (N === 0) return { score: 0, matched: [] };

  const targetTokens = docsTokens[docIndex];
  if (targetTokens.length === 0) return { score: 0, matched: [] };

  const totalLen = docsTokens.reduce((acc, t) => acc + t.length, 0);
  const avgLen = Math.max(1, totalLen / N);
  const dl = targetTokens.length;

  const tfMap = new Map<string, number>();
  for (const t of targetTokens) {
    tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
  }

  let score = 0;
  const matched: string[] = [];

  for (const term of queryTerms) {
    const tf = tfMap.get(term) ?? 0;
    if (tf === 0) continue;

    let df = 0;
    for (const tokens of docsTokens) {
      if (tokens.includes(term)) df += 1;
    }

    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    const tfNorm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * dl) / avgLen));
    score += idf * tfNorm;
    matched.push(term);
  }

  return { score, matched };
}

export interface SearchBM25Options {
  domainFilterId?: string;
  topK?: number;
  enableOneHopExpansion?: boolean;
}

export function searchWikiIndexBM25(
  index: WikiIndex,
  query: string,
  options: SearchBM25Options = {}
): RetrievedDocCandidate[] {
  const { domainFilterId, topK = 7, enableOneHopExpansion = true } = options;
  const queryTerms = Array.from(new Set(tokenizeText(query)));

  const corpus: IndexedDoc[] = [];

  for (const page of index.wikiPages) {
    if (domainFilterId && !page.domainIds.includes(domainFilterId)) continue;
    corpus.push({
      id: page.id,
      docType: 'wiki',
      title: page.title,
      domainLabel: page.domainNames.join(', ') || 'Transversal',
      oneLineSummary: page.oneLineSummary,
      tags: page.tags,
      wikilinks: page.wikilinks,
      driveFileId: page.driveFileId,
      modifiedTime: page.modifiedTime,
      fieldTokens: {
        title: tokenizeText(page.title),
        tagsAndEntities: tokenizeText([...page.tags, ...page.entities].join(' ')),
        summary: tokenizeText(page.oneLineSummary),
        domain: tokenizeText(page.domainNames.join(' ')),
      },
    });
  }

  for (const src of index.sources) {
    if (domainFilterId && src.domainId !== domainFilterId) continue;
    corpus.push({
      id: src.id,
      docType: 'source',
      title: src.title,
      domainLabel: src.domainName ?? 'Semillero',
      domainId: src.domainId,
      oneLineSummary: src.oneLineSummary,
      tags: src.tags,
      wikilinks: src.wikilinks,
      driveFileId: src.sourceMarkdownFileId,
      modifiedTime: src.sourceMarkdownModifiedTime,
      fieldTokens: {
        title: tokenizeText(src.title),
        tagsAndEntities: tokenizeText([...src.tags, ...src.entities].join(' ')),
        summary: tokenizeText(`${src.oneLineSummary} ${src.keyTakeaways.join(' ')}`),
        domain: tokenizeText(src.domainName ?? 'semillero'),
      },
    });
  }

  if (corpus.length === 0) return [];

  // Fallback if query is empty or only stopwords: return most recent items
  if (queryTerms.length === 0) {
    return corpus.slice(0, topK).map((doc) => ({
      id: doc.id,
      docType: doc.docType,
      title: doc.title,
      domainLabel: doc.domainLabel,
      oneLineSummary: doc.oneLineSummary,
      tags: doc.tags,
      driveFileId: doc.driveFileId,
      modifiedTime: doc.modifiedTime,
      bm25Score: 0,
      matchedTerms: [],
    }));
  }

  const titleLists = corpus.map((d) => d.fieldTokens.title);
  const tagLists = corpus.map((d) => d.fieldTokens.tagsAndEntities);
  const summaryLists = corpus.map((d) => d.fieldTokens.summary);
  const domainLists = corpus.map((d) => d.fieldTokens.domain);

  const scored: RetrievedDocCandidate[] = corpus.map((doc, idx) => {
    const t = computeFieldBM25(queryTerms, titleLists, idx);
    const tg = computeFieldBM25(queryTerms, tagLists, idx);
    const s = computeFieldBM25(queryTerms, summaryLists, idx);
    const dm = computeFieldBM25(queryTerms, domainLists, idx);

    const total =
      t.score * FIELD_WEIGHTS.title +
      tg.score * FIELD_WEIGHTS.tagsAndEntities +
      s.score * FIELD_WEIGHTS.summary +
      dm.score * FIELD_WEIGHTS.domain;

    const matchedTerms = Array.from(
      new Set([...t.matched, ...tg.matched, ...s.matched, ...dm.matched])
    );

    return {
      id: doc.id,
      docType: doc.docType,
      title: doc.title,
      domainLabel: doc.domainLabel,
      oneLineSummary: doc.oneLineSummary,
      tags: doc.tags,
      driveFileId: doc.driveFileId,
      modifiedTime: doc.modifiedTime,
      bm25Score: Number(total.toFixed(3)),
      matchedTerms,
    };
  });

  scored.sort((a, b) => b.bm25Score - a.bm25Score);
  const directHits = scored.filter((item) => item.bm25Score > 0).slice(0, topK);

  if (!enableOneHopExpansion || directHits.length === 0 || directHits.length >= topK) {
    return directHits;
  }

  // Stage 1B: 1-hop wikilink graph expansion from top 2 direct hits
  const selectedIds = new Set(directHits.map((h) => h.id));
  const corpusById = new Map(corpus.map((c) => [c.id, c]));
  const corpusByTitleLower = new Map(corpus.map((c) => [c.title.toLowerCase(), c]));
  const expanded: RetrievedDocCandidate[] = [...directHits];

  for (const hit of directHits.slice(0, 2)) {
    const fullDoc = corpusById.get(hit.id);
    if (!fullDoc) continue;
    for (const link of fullDoc.wikilinks) {
      if (expanded.length >= topK) break;
      const linkedDoc = corpusByTitleLower.get(link.toLowerCase());
      if (linkedDoc && !selectedIds.has(linkedDoc.id)) {
        selectedIds.add(linkedDoc.id);
        expanded.push({
          id: linkedDoc.id,
          docType: linkedDoc.docType,
          title: linkedDoc.title,
          domainLabel: linkedDoc.domainLabel,
          oneLineSummary: linkedDoc.oneLineSummary,
          tags: linkedDoc.tags,
          driveFileId: linkedDoc.driveFileId,
          modifiedTime: linkedDoc.modifiedTime,
          bm25Score: Number((hit.bm25Score * 0.45).toFixed(3)),
          matchedTerms: [],
          viaHop: hit.title,
        });
      }
    }
  }

  return expanded;
}
