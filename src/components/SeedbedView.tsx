import { useState } from 'react';
import { FolderPlus, Layers, Sparkles } from 'lucide-react';
import type { ClusterProposal, DomainCategory, RawSource, WikiIndex } from '../types.ts';

interface SeedbedViewProps {
  index: WikiIndex;
  isDetectingClusters: boolean;
  clusterProposals: ClusterProposal[];
  onDetectClusters: () => void;
  onAssignSeedbedSource: (source: RawSource, domainId: string) => void;
  onPromoteClusterToNewDomain: (proposal: ClusterProposal) => void;
  onCreateDomainAndAssign: (source: RawSource, newDomainName: string, description: string) => void;
  onOpenSource: (sourceId: string) => void;
}

export function SeedbedView({
  index,
  isDetectingClusters,
  clusterProposals,
  onDetectClusters,
  onAssignSeedbedSource,
  onPromoteClusterToNewDomain,
  onCreateDomainAndAssign,
  onOpenSource,
}: SeedbedViewProps) {
  const [newDomainInputs, setNewDomainInputs] = useState<Record<string, string>>({});
  const seedbedSources = index.sources.filter((s) => s.triageStatus === 'seedbed');

  return (
    <div className="space-y-6">
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Semillero de Fuentes en Incubación ({seedbedSources.length})
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Fuentes que cayeron en zona intermedia o aún están explorando un ámbito propio. No ensucian tus cuadernos de NotebookLM hasta que las promuevas.
            </p>
          </div>
          <button
            type="button"
            disabled={seedbedSources.length < 2 || isDetectingClusters}
            onClick={onDetectClusters}
            className="inline-flex h-10 w-full items-center justify-center gap-2 bg-blue-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 sm:w-auto sm:whitespace-nowrap sm:shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            {isDetectingClusters ? 'Agrupando fuentes...' : 'Detectar clústeres sugeridos'}
          </button>
        </div>

        {/* Cluster Proposals */}
        {clusterProposals.length > 0 && (
          <div className="mt-5 space-y-3 border-b border-slate-200 pb-6 dark:border-slate-800">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Layers className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              Clústeres emergentes detectados ({clusterProposals.length})
            </h3>
            <div className="grid gap-4 md:grid-cols-2">
              {clusterProposals.map((proposal, idx) => (
                <div
                  key={idx}
                  className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <h4 className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Nuevo ámbito sugerido: {proposal.proposedDomainName}
                      </h4>
                      <p className="mt-1 break-words text-xs text-slate-600 dark:text-slate-400">
                        {proposal.description}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono-tabular text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {proposal.sourceIds.length} fuentes
                    </span>
                  </div>
                  <p className="mt-2 break-words text-xs text-slate-500 dark:text-slate-400">
                    {proposal.rationale}
                  </p>
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => onPromoteClusterToNewDomain(proposal)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 bg-slate-900 px-3 py-2 text-left text-xs font-semibold text-white hover:bg-slate-800 dark:bg-blue-700 dark:hover:bg-blue-800"
                    >
                      <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                      <span>Crear ámbito y mover estas {proposal.sourceIds.length} fuentes</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Seedbed List */}
        {seedbedSources.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
            El Semillero está vacío. Todas tus fuentes actuales ya pertenecen a un ámbito definido.
          </div>
        ) : (
          <div className="mt-5 divide-y divide-slate-200 dark:divide-slate-800">
            {seedbedSources.map((src) => {
              const draftName =
                newDomainInputs[src.id] ?? src.proposedNewDomainName ?? '';
              return (
                <div key={src.id} className="py-5 first:pt-2 last:pb-2">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono-tabular uppercase">{src.kind}</span>
                        <span aria-hidden="true">·</span>
                        <span>{src.author}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">{src.capturedAt.slice(0, 10)}</span>
                        {src.tags.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{src.tags.join(' · ')}</span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenSource(src.id)}
                        className="mt-1 text-left text-base font-semibold text-slate-950 hover:text-blue-700 dark:text-white dark:hover:text-blue-400"
                      >
                        {src.title}
                      </button>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                        {src.oneLineSummary}
                      </p>
                      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                        Motivo Semillero: {src.decisionReason}
                      </p>
                    </div>

                    <div className="w-full space-y-2 lg:w-80">
                      {src.suggestedCandidates.length > 0 && (
                        <div className="space-y-1">
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Mover a ámbito sugerido:
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {src.suggestedCandidates.map((cand) => (
                              <button
                                key={cand.domainId}
                                type="button"
                                onClick={() => onAssignSeedbedSource(src, cand.domainId)}
                                className="border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:border-blue-700 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                              >
                                {cand.domainName} ({cand.affinityScore}%)
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {index.schemaConfig.domains.length > 0 && (
                        <select
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) {
                              onAssignSeedbedSource(src, e.target.value);
                            }
                          }}
                          className="h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                        >
                          <option value="" disabled>
                            Asignar a otro ámbito existente...
                          </option>
                          {index.schemaConfig.domains.map((d: DomainCategory) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={draftName}
                          onChange={(e) =>
                            setNewDomainInputs((prev) => ({
                              ...prev,
                              [src.id]: e.target.value,
                            }))
                          }
                          placeholder="O crear nuevo ámbito..."
                          className="h-9 min-w-0 flex-1 border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          disabled={!draftName.trim()}
                          onClick={() =>
                            onCreateDomainAndAssign(
                              src,
                              draftName.trim(),
                              src.oneLineSummary
                            )
                          }
                          className="h-9 border border-slate-300 bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-700"
                        >
                          Crear
                        </button>
                      </div>
                    </div>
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
