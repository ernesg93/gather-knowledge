import React, { useState } from 'react';
import { BookOpen, Database, FileText, RefreshCw, Search } from 'lucide-react';
import { searchWikiIndexBM25 } from '../services/bm25.ts';
import { getActiveLLMProfile } from '../services/markdownUtils.ts';
import type { QAResponse, RetrievedDocCandidate, WikiIndex } from '../types.ts';
import { MarkdownView } from './MarkdownView.tsx';

interface QAConsultantViewProps {
  index: WikiIndex;
  onLoadDocumentContent: (
    fileId: string,
    knownModifiedTime?: string
  ) => Promise<{ content: string; modifiedTime: string; fromCache: boolean }>;
  onOpenWikiPage: (pageId: string) => void;
  onOpenSource: (sourceId: string) => void;
}

export function QAConsultantView({
  index,
  onLoadDocumentContent,
  onOpenWikiPage,
  onOpenSource,
}: QAConsultantViewProps) {
  const [question, setQuestion] = useState('');
  const [domainFilter, setDomainFilter] = useState<string>('');
  const [enableOneHop, setEnableOneHop] = useState(true);
  const [topK, setTopK] = useState(6);

  const [retrievedDocs, setRetrievedDocs] = useState<RetrievedDocCandidate[]>([]);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [qaResponse, setQaResponse] = useState<QAResponse | null>(null);
  const [isQuerying, setIsQuerying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retrievalMs, setRetrievalMs] = useState<number | null>(null);

  const executeQuery = async (customExcluded?: Set<string>) => {
    const q = question.trim();
    if (!q) return;
    setErrorMsg(null);
    setIsQuerying(true);

    try {
      // Stage 1: Instant BM25 + 1-hop wikilink search over compact index.json (0 LLM tokens)
      const t0 = performance.now();
      const candidates = searchWikiIndexBM25(index, q, {
        domainFilterId: domainFilter || undefined,
        topK,
        enableOneHopExpansion: enableOneHop,
      });
      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      setRetrievalMs(elapsed);

      const activeExcluded = customExcluded ?? excludedIds;
      const toFetch = candidates.filter((c) => !activeExcluded.has(c.id));

      if (toFetch.length === 0) {
        setRetrievedDocs(candidates);
        setQaResponse(null);
        setErrorMsg(
          candidates.length === 0
            ? 'Ninguna nota o fuente coincide con tu consulta o filtro actual. Prueba con términos más amplios o selecciona «Todos los ámbitos».'
            : 'Has excluido todas las notas recuperadas. Incluye al menos una para reconsultar.'
        );
        return;
      }

      // Stage 2: Progressive on-demand fetch with modifiedTime cache validation
      const loadedInputs = await Promise.all(
        toFetch.map(async (cand) => {
          const loaded = await onLoadDocumentContent(cand.driveFileId, cand.modifiedTime);
          return {
            candidate: { ...cand, loadedFromCache: loaded.fromCache },
            docInput: {
              id: cand.id,
              docType: cand.docType,
              title: cand.title,
              domainLabel: cand.domainLabel,
              content: loaded.content,
            },
          };
        })
      );

      const updatedCandidates = candidates.map((c) => {
        const hit = loadedInputs.find((l) => l.candidate.id === c.id);
        return hit ? hit.candidate : c;
      });
      setRetrievedDocs(updatedCandidates);

      const activeProfile = getActiveLLMProfile(index.schemaConfig);
      const res = await fetch('/api/qa/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          documents: loadedInputs.map((l) => l.docInput),
          language: index.schemaConfig.outputLanguage,
          activeProfile,
          llmPreferences: index.schemaConfig.llmPreferences,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error consultando la Wiki.');
      }
      setQaResponse(data as QAResponse);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error ejecutando la consulta Q&A.');
    } finally {
      setIsQuerying(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const freshExcluded = new Set<string>();
    setExcludedIds(freshExcluded);
    void executeQuery(freshExcluded);
  };

  const toggleExclude = (id: string) => {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalDocs = index.wikiPages.length + index.sources.length;

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Consultor Q&A Escalable (Recuperación Progresiva BM25)
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Filtra primero sobre el índice compacto ({totalDocs} documentos totales) y carga bajo demanda únicamente el Top-{topK} relevante para ahorrar tokens y latencia.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Pregunta sobre conceptos, comparativas entre videos o ideas guardadas..."
                disabled={isQuerying || totalDocs === 0}
                className="h-11 w-full border border-slate-200 bg-white pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              disabled={isQuerying || !question.trim() || totalDocs === 0}
              className="h-11 bg-blue-700 px-5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {isQuerying ? 'Recuperando y sintetizando...' : 'Consultar Wiki'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
            <label className="flex max-w-full items-center gap-2">
              <span className="shrink-0">Ámbito:</span>
              <select
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                className="h-8 min-w-0 max-w-full border border-slate-200 bg-white px-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="">Todos los ámbitos</option>
                {index.schemaConfig.domains.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2">
              <span>Presupuesto Top-K:</span>
              <select
                value={topK}
                onChange={(e) => setTopK(Number(e.target.value))}
                className="h-8 border border-slate-200 bg-white px-2 font-mono-tabular text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value={4}>4 notas</option>
                <option value={6}>6 notas</option>
                <option value={8}>8 notas</option>
              </select>
            </label>

            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={enableOneHop}
                onChange={(e) => setEnableOneHop(e.target.checked)}
                className="h-4 w-4 accent-blue-700"
              />
              <span>Expansión 1-hop por [[wikilinks]]</span>
            </label>
          </div>
        </form>

        {errorMsg && (
          <div className="mt-4 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
            {errorMsg}
          </div>
        )}
      </section>

      {/* Two-column Result: Stage 1 BM25 Retrieval Log + Stage 2 Grounded Answer */}
      {(retrievedDocs.length > 0 || qaResponse) && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Stage 1 Retrieval Transparency */}
          <section className="min-w-0 border border-slate-200 bg-white p-4 sm:p-5 lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Fase 1: Notas recuperadas ({retrievedDocs.length}/{totalDocs})
                </h3>
                {retrievalMs !== null && (
                  <p className="mt-0.5 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    Filtrado BM25 en {retrievalMs} ms · 0 tokens LLM usados en búsqueda
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={isQuerying}
                onClick={() => void executeQuery()}
                className="inline-flex h-8 items-center gap-1 border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                <RefreshCw className="h-3 w-3" />
                Reconsultar
              </button>
            </div>

            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/70">
              {retrievedDocs.map((doc) => {
                const isExcluded = excludedIds.has(doc.id);
                return (
                  <div
                    key={doc.id}
                    className={`py-3 ${isExcluded ? 'opacity-45' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          doc.docType === 'wiki'
                            ? onOpenWikiPage(doc.id)
                            : onOpenSource(doc.id)
                        }
                        className="flex min-w-0 items-start gap-1.5 text-left text-xs font-semibold text-slate-900 hover:text-blue-700 dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        {doc.docType === 'wiki' ? (
                          <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        )}
                        <span>{doc.title}</span>
                      </button>
                      <span className="shrink-0 font-mono-tabular text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        BM25 {doc.bm25Score}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{doc.domainLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Database className="h-3 w-3" />
                        {doc.loadedFromCache ? 'Caché local' : 'Drive'}
                      </span>
                      {doc.viaHop && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>1-hop desde «{doc.viaHop}»</span>
                        </>
                      )}
                    </div>

                    {doc.matchedTerms.length > 0 && (
                      <p className="mt-1 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        Términos: {doc.matchedTerms.join(', ')}
                      </p>
                    )}

                    <div className="mt-1.5">
                      <button
                        type="button"
                        onClick={() => toggleExclude(doc.id)}
                        className="text-[11px] font-medium text-slate-600 underline hover:text-slate-900 dark:text-slate-400"
                      >
                        {isExcluded ? 'Incluir en reconsulta' : 'Excluir y reconsultar'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Stage 2 Grounded Synthesis */}
          <section className="min-w-0 border border-slate-200 bg-white p-4 sm:p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            {qaResponse ? (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Fase 2: Respuesta fundamentada
                  </h3>
                  <span className="break-all font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
                    {qaResponse.providerUsed}
                  </span>
                </div>

                <div className="mt-4">
                  <MarkdownView markdown={qaResponse.answerMarkdown} />
                </div>

                {qaResponse.crossDomainInsights.length > 0 && (
                  <div className="mt-6 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Conexiones transversales detectadas
                    </h4>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-700 dark:text-slate-300">
                      {qaResponse.crossDomainInsights.map((insight, idx) => (
                        <li key={idx}>{insight}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {qaResponse.citations.length > 0 && (
                  <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Citas y fuentes empleadas ({qaResponse.citations.length})
                    </h4>
                    <div className="mt-2 space-y-2">
                      {qaResponse.citations.map((cit, i) => (
                        <div
                          key={`${cit.id}-${i}`}
                          className="border border-slate-200 p-3 text-xs dark:border-slate-800"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              cit.docType === 'wiki'
                                ? onOpenWikiPage(cit.id)
                                : onOpenSource(cit.id)
                            }
                            className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                          >
                            {cit.title}
                          </button>
                          <p className="mt-1 text-slate-600 dark:text-slate-400">
                            {cit.quoteOrSupport}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                Procesando síntesis con las notas recuperadas...
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
