import { useEffect, useMemo, useState } from 'react';
import { FileText, BookOpen, Search, X } from 'lucide-react';
import type { WikiIndex } from '../types.ts';

interface CommandPaletteProps {
  isOpen: boolean;
  index: WikiIndex;
  onClose: () => void;
  onOpenWikiPage: (pageId: string) => void;
  onOpenSource: (sourceId: string) => void;
  onNavigateTab: (tab: 'capture' | 'wiki' | 'graph' | 'seedbed' | 'qa' | 'notebooklm' | 'settings' | 'doc') => void;
}

export function CommandPalette({
  isOpen,
  index,
  onClose,
  onOpenWikiPage,
  onOpenSource,
  onNavigateTab,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (isOpen) setQuery('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pages = index.wikiPages
      .filter(
        (p) =>
          !q ||
          p.title.toLowerCase().includes(q) ||
          p.oneLineSummary.toLowerCase().includes(q) ||
          p.tags.some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 6);

    const sources = index.sources
      .filter(
        (s) =>
          !q ||
          s.title.toLowerCase().includes(q) ||
          s.oneLineSummary.toLowerCase().includes(q) ||
          s.tags.some((t) => t.toLowerCase().includes(q))
      )
      .slice(0, 6);

    return { pages, sources };
  }, [index, query]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar página Wiki, fuente, etiqueta o vista..."
            className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3">
          <div className="mb-3">
            <p className="px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
              Accesos rápidos
            </p>
            <div className="mt-1 grid grid-cols-2 gap-1.5 text-xs sm:grid-cols-3">
              {(
                [
                  ['capture', 'Nueva captura'],
                  ['graph', 'Ver grafo'],
                  ['qa', 'Consultor Q&A'],
                  ['seedbed', 'Semillero'],
                  ['notebooklm', 'NotebookLM'],
                  ['settings', 'Configuración'],
                  ['doc', 'Guía (/doc)'],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => {
                    onNavigateTab(tab);
                    onClose();
                  }}
                  className="min-h-[40px] border border-slate-200 px-2.5 py-2 text-left font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {results.pages.length > 0 && (
            <div className="mb-3">
              <p className="px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                Páginas Wiki ({results.pages.length})
              </p>
              <div className="mt-1 space-y-0.5">
                {results.pages.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onOpenWikiPage(p.id);
                      onClose();
                    }}
                    className="flex w-full min-w-0 items-center justify-between gap-3 px-2.5 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                      <BookOpen className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400" />
                      <span className="truncate">{p.title}</span>
                    </span>
                    <span className="max-w-[40%] shrink-0 truncate text-xs text-slate-500 dark:text-slate-400">
                      {p.domainNames.join(', ') || 'Transversal'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.sources.length > 0 && (
            <div>
              <p className="px-2 py-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                Fuentes capturadas ({results.sources.length})
              </p>
              <div className="mt-1 space-y-0.5">
                {results.sources.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onOpenSource(s.id);
                      onClose();
                    }}
                    className="flex w-full min-w-0 items-center justify-between gap-3 px-2.5 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2 font-medium text-slate-900 dark:text-slate-100">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                      <span className="truncate">{s.title}</span>
                    </span>
                    <span className="max-w-[40%] shrink-0 truncate text-xs text-slate-500 dark:text-slate-400">
                      {s.domainName ?? 'Semillero'} · {s.kind}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {results.pages.length === 0 && results.sources.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              No hay coincidencias en tu Wiki todavía.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
