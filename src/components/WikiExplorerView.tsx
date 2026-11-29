import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  BookOpen,
  Edit3,
  ExternalLink,
  FileText,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { computeBacklinksForPage } from '../services/markdownUtils.ts';
import type { RawSource, WikiIndex, WikiPage } from '../types.ts';
import { MarkdownView } from './MarkdownView.tsx';

export type SelectedWikiItem =
  | { docType: 'wiki'; id: string }
  | { docType: 'source'; id: string }
  | null;

interface WikiExplorerViewProps {
  index: WikiIndex;
  selectedItem: SelectedWikiItem;
  onSelectItem: (item: SelectedWikiItem) => void;
  onLoadDocumentContent: (
    fileId: string,
    knownModifiedTime?: string
  ) => Promise<{ content: string; modifiedTime: string }>;
  onRequestSaveWikiEdit: (page: WikiPage, newContent: string) => void;
  onRequestDeleteItem: (item: { docType: 'wiki' | 'source'; id: string; title: string; driveFileId: string }) => void;
  onOpenWikiByTitle: (title: string) => void;
}

export function WikiExplorerView({
  index,
  selectedItem,
  onSelectItem,
  onLoadDocumentContent,
  onRequestSaveWikiEdit,
  onRequestDeleteItem,
  onOpenWikiByTitle,
}: WikiExplorerViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [listMode, setListMode] = useState<'all' | 'wiki' | 'sources'>('all');
  const [loadedMarkdown, setLoadedMarkdown] = useState<string>('');
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [draftMarkdown, setDraftMarkdown] = useState('');

  const selectedWikiPage = useMemo(
    () =>
      selectedItem?.docType === 'wiki'
        ? index.wikiPages.find((p) => p.id === selectedItem.id) ?? null
        : null,
    [index.wikiPages, selectedItem]
  );

  const selectedSource = useMemo(
    () =>
      selectedItem?.docType === 'source'
        ? index.sources.find((s) => s.id === selectedItem.id) ?? null
        : null,
    [index.sources, selectedItem]
  );

  useEffect(() => {
    setIsEditing(false);
    setDocError(null);
    const fileId = selectedWikiPage?.driveFileId ?? selectedSource?.sourceMarkdownFileId;
    const modTime = selectedWikiPage?.modifiedTime ?? selectedSource?.sourceMarkdownModifiedTime;

    if (!fileId) {
      setLoadedMarkdown('');
      return;
    }

    let cancelled = false;
    setIsLoadingDoc(true);
    onLoadDocumentContent(fileId, modTime)
      .then((res) => {
        if (cancelled) return;
        setLoadedMarkdown(res.content);
        setDraftMarkdown(res.content);
      })
      .catch((err) => {
        if (cancelled) return;
        setDocError(err instanceof Error ? err.message : 'No se pudo cargar el archivo desde Drive.');
      })
      .finally(() => {
        if (!cancelled) setIsLoadingDoc(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedWikiPage, selectedSource, onLoadDocumentContent]);

  const filteredPages = useMemo(() => {
    if (listMode === 'sources') return [];
    const q = searchQuery.trim().toLowerCase();
    return index.wikiPages.filter((p) => {
      if (domainFilter !== 'all' && !p.domainIds.includes(domainFilter)) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.oneLineSummary.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [index.wikiPages, listMode, domainFilter, searchQuery]);

  const filteredSources = useMemo(() => {
    if (listMode === 'wiki') return [];
    const q = searchQuery.trim().toLowerCase();
    return index.sources.filter((s: RawSource) => {
      if (domainFilter === 'seedbed' && s.triageStatus !== 'seedbed') return false;
      if (domainFilter !== 'all' && domainFilter !== 'seedbed' && s.domainId !== domainFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.oneLineSummary.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [index.sources, listMode, domainFilter, searchQuery]);

  const backlinks = useMemo(() => {
    if (!selectedWikiPage) return [];
    return computeBacklinksForPage(selectedWikiPage.title, index);
  }, [selectedWikiPage, index]);

  const hasSelection = Boolean(selectedWikiPage || selectedSource);

  return (
    <div className="grid min-h-[560px] lg:min-h-[640px] border border-slate-200 bg-white lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-900">
      {/* Left Explorer Column (Master on mobile when nothing selected) */}
      <div
        className={`${
          hasSelection ? 'hidden lg:flex' : 'flex'
        } min-w-0 flex-col border-b border-slate-200 lg:col-span-4 lg:border-r lg:border-b-0 dark:border-slate-800`}
      >
        <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar notas y fuentes..."
              className="h-9 w-full border border-slate-200 bg-slate-50 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 border border-slate-200 bg-slate-50 p-1 dark:border-slate-800 dark:bg-slate-950">
            {(
              [
                ['all', 'Todo'],
                ['wiki', 'Wiki'],
                ['sources', 'Fuentes'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setListMode(mode)}
                className={`flex-1 py-1 text-xs font-medium transition-colors ${
                  listMode === mode
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">Todos los ámbitos</option>
            <option value="seedbed">Solo en Semillero</option>
            {index.schemaConfig.domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/70">
          {filteredPages.map((page) => {
            const isActive =
              selectedItem?.docType === 'wiki' && selectedItem.id === page.id;
            return (
              <button
                key={page.id}
                type="button"
                onClick={() => onSelectItem({ docType: 'wiki', id: page.id })}
                className={`flex w-full flex-col items-start px-4 py-3 text-left transition-colors ${
                  isActive
                    ? 'bg-slate-100/90 dark:bg-slate-800/80'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex w-full min-w-0 items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
                  <span className="truncate">{page.title}</span>
                </div>
                <p className="mt-1 line-clamp-2 w-full text-xs text-slate-500 dark:text-slate-400">
                  {page.oneLineSummary}
                </p>
                <div className="mt-1.5 flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="break-words">{page.domainNames.join(', ') || 'Transversal'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{page.sourceIds.length} fuentes</span>
                </div>
              </button>
            );
          })}

          {filteredSources.map((src) => {
            const isActive =
              selectedItem?.docType === 'source' && selectedItem.id === src.id;
            return (
              <button
                key={src.id}
                type="button"
                onClick={() => onSelectItem({ docType: 'source', id: src.id })}
                className={`flex w-full flex-col items-start px-4 py-3 text-left transition-colors ${
                  isActive
                    ? 'bg-slate-100/90 dark:bg-slate-800/80'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex w-full min-w-0 items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <span className="truncate">{src.title}</span>
                </div>
                <div className="mt-1 flex w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="font-mono-tabular uppercase">{src.kind}</span>
                  <span aria-hidden="true">·</span>
                  <span className="break-words">{src.domainName ?? 'Semillero'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">{src.capturedAt.slice(0, 10)}</span>
                </div>
              </button>
            );
          })}

          {filteredPages.length === 0 && filteredSources.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No hay notas o fuentes que coincidan con este filtro.
            </div>
          )}
        </div>
      </div>

      {/* Right Reader / Editor Column (Detail on mobile when item selected) */}
      <div
        className={`${
          hasSelection ? 'flex' : 'hidden lg:flex'
        } min-w-0 flex-col p-4 sm:p-6 lg:col-span-8`}
      >
        {!selectedWikiPage && !selectedSource ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
            <BookOpen className="h-8 w-8 text-slate-300 dark:text-slate-700" />
            <h3 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
              Selecciona una página Wiki o fuente
            </h3>
            <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
              Navega entre tus conceptos enlazados mediante [[wikilinks]], revisa sus backlinks o edita el Markdown sincronizado con Google Drive.
            </p>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="mb-3 border-b border-slate-200 pb-2.5 lg:hidden dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsEditing(false);
                  onSelectItem(null);
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                <ArrowLeft className="h-4 w-4" />
                Volver a la lista
              </button>
            </div>

            <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{selectedWikiPage ? 'Página Wiki' : `Fuente (${selectedSource?.kind})`}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedWikiPage
                      ? selectedWikiPage.domainNames.join(', ') || 'Transversal'
                      : selectedSource?.domainName ?? 'Semillero'}
                  </span>
                  {(selectedWikiPage?.tags ?? selectedSource?.tags ?? []).length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {(selectedWikiPage?.tags ?? selectedSource?.tags ?? []).join(' · ')}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                  {selectedWikiPage?.title ?? selectedSource?.title}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                {selectedSource &&
                  (selectedSource.kind === 'youtube' || selectedSource.kind === 'web') && (
                    <a
                      href={selectedSource.origin}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Abrir origen
                    </a>
                  )}

                {selectedWikiPage && (
                  <>
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setDraftMarkdown(loadedMarkdown);
                            setIsEditing(false);
                          }}
                          className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => onRequestSaveWikiEdit(selectedWikiPage, draftMarkdown)}
                          className="inline-flex h-10 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                        >
                          <Save className="h-3.5 w-3.5" />
                          Guardar en Drive
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftMarkdown(loadedMarkdown);
                          setIsEditing(true);
                        }}
                        className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Editar Markdown
                      </button>
                    )}
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (selectedWikiPage) {
                      onRequestDeleteItem({
                        docType: 'wiki',
                        id: selectedWikiPage.id,
                        title: selectedWikiPage.title,
                        driveFileId: selectedWikiPage.driveFileId,
                      });
                    } else if (selectedSource) {
                      onRequestDeleteItem({
                        docType: 'source',
                        id: selectedSource.id,
                        title: selectedSource.title,
                        driveFileId: selectedSource.sourceMarkdownFileId,
                      });
                    }
                  }}
                  className="inline-flex h-10 items-center gap-1.5 border border-slate-200 px-3 text-xs font-medium text-red-700 hover:bg-red-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Eliminar
                </button>
              </div>
            </div>

            <div className="mt-5 flex-1">
              {isLoadingDoc ? (
                <div className="space-y-3 animate-pulse">
                  <div className="h-4 w-3/4 bg-slate-200 dark:bg-slate-800" />
                  <div className="h-4 w-full bg-slate-100 dark:bg-slate-800/60" />
                  <div className="h-4 w-5/6 bg-slate-100 dark:bg-slate-800/60" />
                </div>
              ) : docError ? (
                <div className="border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                  {docError}
                </div>
              ) : isEditing ? (
                <textarea
                  rows={18}
                  value={draftMarkdown}
                  onChange={(e) => setDraftMarkdown(e.target.value)}
                  className="w-full border border-slate-200 bg-slate-50 p-4 font-mono-tabular text-xs leading-relaxed text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              ) : (
                <MarkdownView
                  markdown={loadedMarkdown || selectedSource?.fullSummary || ''}
                  onWikiLinkClick={onOpenWikiByTitle}
                />
              )}
            </div>

            {/* Backlinks Panel (Obsidian-style) */}
            {selectedWikiPage && (
              <div className="mt-8 border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-slate-500" />
                  Backlinks — Mencionado en ({backlinks.length})
                </div>
                {backlinks.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Ninguna otra página enlaza aún hacia «{selectedWikiPage.title}».
                  </p>
                ) : (
                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                    {backlinks.map((ref) => (
                      <button
                        key={`${ref.docType}-${ref.id}`}
                        type="button"
                        onClick={() => onSelectItem({ docType: ref.docType, id: ref.id })}
                        className="flex min-w-0 items-center justify-between gap-2 border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs transition-colors hover:border-blue-700 dark:border-slate-800 dark:bg-slate-950"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium text-slate-900 dark:text-slate-100">
                          {ref.title}
                        </span>
                        <span className="shrink-0 text-slate-500 dark:text-slate-400">
                          {ref.domainLabel}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
