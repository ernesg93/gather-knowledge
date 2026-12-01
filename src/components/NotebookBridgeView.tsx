import { useState } from 'react';
import { Check, Copy, ExternalLink, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { formatSourceBundleForNotebookLM } from '../services/markdownUtils.ts';
import type { DomainCategory, WikiIndex } from '../types.ts';

interface NotebookBridgeViewProps {
  index: WikiIndex;
  isSyncingDomainId: string | null;
  onRequestSyncNotebookDoc: (domain: DomainCategory) => void;
}

export function NotebookBridgeView({
  index,
  isSyncingDomainId,
  onRequestSyncNotebookDoc,
}: NotebookBridgeViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyBundle = async (domain: DomainCategory) => {
    const domainSources = index.sources.filter(
      (s) => s.triageStatus === 'assigned' && s.domainId === domain.id
    );
    const text = formatSourceBundleForNotebookLM(domain, domainSources);
    await navigator.clipboard.writeText(text);
    setCopiedId(domain.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Puente a NotebookLM (Exportación manual · en pausa)
            </h2>
            <span className="font-mono-tabular text-xs font-medium text-slate-500 dark:text-slate-400">
              Exportador estático hacia /notebooks-export/
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Esta vista funciona como exportador manual mientras la hoja de ruta prioriza la
            consolidación de tu Wiki. Genera o actualiza un Google Doc por ámbito en{' '}
            <span className="font-mono-tabular">/notebooks-export/</span> para importarlo manualmente
            en NotebookLM (o copia enlaces y síntesis al portapapeles). Las fuentes del Semillero
            permanecen excluidas hasta ser asignadas.
          </p>
        </div>

        {index.schemaConfig.domains.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
            Aún no hay ámbitos creados. Captura tu primera fuente o configura ámbitos iniciales para generar cuadernos exportables.
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {index.schemaConfig.domains.map((domain) => {
              const domainSources = index.sources.filter(
                (s) => s.triageStatus === 'assigned' && s.domainId === domain.id
              );
              const domainWiki = index.wikiPages.filter((w) => w.domainIds.includes(domain.id));
              const isSyncing = isSyncingDomainId === domain.id;

              return (
                <div
                  key={domain.id}
                  className="flex min-w-0 flex-col justify-between border border-slate-200 bg-slate-50/50 p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="min-w-0">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-xs font-medium text-slate-500 dark:text-slate-400">
                          Cuaderno sugerido: {domain.notebookName}
                        </p>
                        <h3 className="mt-0.5 break-words text-base font-semibold text-slate-950 dark:text-white">
                          {domain.name}
                        </h3>
                      </div>
                      <span className="shrink-0 font-mono-tabular text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {domainSources.length} fuentes · {domainWiki.length} wiki
                      </span>
                    </div>

                    <p className="mt-2 break-words text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {domain.description}
                    </p>

                    {domain.notebookDocUpdatedAt && (
                      <p className="mt-2 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                        Última exportación a Google Doc: {domain.notebookDocUpdatedAt.slice(0, 16).replace('T', ' ')}
                      </p>
                    )}

                    {domainSources.length > 0 && (
                      <ul className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                        {domainSources.slice(0, 4).map((s) => (
                          <li key={s.id} className="truncate">
                            · {s.title}
                          </li>
                        ))}
                        {domainSources.length > 4 && (
                          <li className="text-slate-500">
                            · ...y {domainSources.length - 4} fuente(s) más
                          </li>
                        )}
                      </ul>
                    )}
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={isSyncing || domainSources.length === 0}
                      onClick={() => onRequestSyncNotebookDoc(domain)}
                      className="inline-flex h-10 w-full items-center justify-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 sm:h-9 sm:w-auto sm:whitespace-nowrap sm:shrink-0"
                    >
                      {isSyncing ? (
                        <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        {domain.notebookDocId
                          ? 'Actualizar Google Doc'
                          : 'Crear Google Doc en Drive'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={domainSources.length === 0}
                      onClick={() => void handleCopyBundle(domain)}
                      className="inline-flex h-10 w-full items-center justify-center gap-1.5 border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 sm:h-9 sm:w-auto sm:whitespace-nowrap sm:shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                    >
                      {copiedId === domain.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 shrink-0" />
                          <span>Copiar enlaces y síntesis</span>
                        </>
                      )}
                    </button>

                    {domain.notebookDocId && (
                      <a
                        href={`https://docs.google.com/document/d/${domain.notebookDocId}/edit`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-9 items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        Abrir Doc
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
