import { useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import type { WikiIndex } from '../types.ts';

interface KnowledgeGraphViewProps {
  index: WikiIndex;
  onOpenWikiPage: (pageId: string) => void;
  onOpenSource: (sourceId: string) => void;
}

interface GraphNode {
  id: string;
  rawId: string;
  kind: 'domain' | 'wiki' | 'source';
  label: string;
  domainNames: string[];
  x: number;
  y: number;
  isBridge: boolean;
}

interface GraphEdge {
  from: string;
  to: string;
  isCrossDomain: boolean;
}

type LegendCategory = 'domain' | 'wiki' | 'bridge' | 'source' | 'cross_edge';

const LEGEND_LABELS: Record<LegendCategory, string> = {
  domain: 'Ámbitos',
  wiki: 'Páginas Wiki',
  bridge: 'Puente transversal',
  source: 'Fuentes',
  cross_edge: 'Enlace transversal',
};

export function KnowledgeGraphView({
  index,
  onOpenWikiPage,
  onOpenSource,
}: KnowledgeGraphViewProps) {
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredLegend, setHoveredLegend] = useState<LegendCategory | null>(null);
  const [lockedLegend, setLockedLegend] = useState<LegendCategory | null>(null);
  const [zoom, setZoom] = useState<number>(1);

  const activeLegend = hoveredLegend ?? lockedLegend;

  const { nodes, edges } = useMemo(() => {
    const W = 960;
    const H = 560;
    const cx = W / 2;
    const cy = H / 2;

    const listNodes: GraphNode[] = [];
    const listEdges: GraphEdge[] = [];

    const activeDomains =
      domainFilter === 'all'
        ? index.schemaConfig.domains
        : index.schemaConfig.domains.filter((d) => d.id === domainFilter);

    // Place Domain hubs on inner ring
    const domainPositions = new Map<string, { x: number; y: number }>();
    activeDomains.forEach((d, idx) => {
      const angle = (idx / Math.max(1, activeDomains.length)) * Math.PI * 2 - Math.PI / 2;
      const rx = activeDomains.length === 1 ? 0 : 120;
      const ry = activeDomains.length === 1 ? 0 : 95;
      const x = cx + Math.cos(angle) * rx;
      const y = cy + Math.sin(angle) * ry;
      domainPositions.set(d.id, { x, y });
      listNodes.push({
        id: `dom:${d.id}`,
        rawId: d.id,
        kind: 'domain',
        label: d.name,
        domainNames: [d.name],
        x,
        y,
        isBridge: false,
      });
    });

    const filteredWiki = index.wikiPages.filter(
      (p) => domainFilter === 'all' || p.domainIds.includes(domainFilter)
    );

    const wikiByTitle = new Map<string, string>();
    filteredWiki.forEach((page, idx) => {
      const angle = (idx / Math.max(1, filteredWiki.length)) * Math.PI * 2;
      const radius = 200 + (idx % 2) * 32;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * (radius * 0.72);
      const isBridge = page.domainNames.length > 1;
      const nodeId = `wiki:${page.id}`;
      wikiByTitle.set(page.title.toLowerCase(), nodeId);
      listNodes.push({
        id: nodeId,
        rawId: page.id,
        kind: 'wiki',
        label: page.title,
        domainNames: page.domainNames,
        x,
        y,
        isBridge,
      });

      for (const did of page.domainIds) {
        if (domainPositions.has(did)) {
          listEdges.push({ from: `dom:${did}`, to: nodeId, isCrossDomain: isBridge });
        }
      }
    });

    const filteredSources = index.sources
      .filter((s) => domainFilter === 'all' || s.domainId === domainFilter)
      .slice(0, 36);

    filteredSources.forEach((src, idx) => {
      const angle = (idx / Math.max(1, filteredSources.length)) * Math.PI * 2 + 0.35;
      const radius = 275 + (idx % 3) * 18;
      const x = cx + Math.cos(angle) * Math.min(410, radius * 1.3);
      const y = cy + Math.sin(angle) * Math.min(230, radius * 0.75);
      const nodeId = `src:${src.id}`;
      listNodes.push({
        id: nodeId,
        rawId: src.id,
        kind: 'source',
        label: src.title,
        domainNames: [src.domainName ?? 'Semillero'],
        x,
        y,
        isBridge: false,
      });

      if (src.domainId && domainPositions.has(src.domainId)) {
        listEdges.push({ from: `dom:${src.domainId}`, to: nodeId, isCrossDomain: false });
      }
      for (const link of src.wikilinks) {
        const targetWiki = wikiByTitle.get(link.toLowerCase());
        if (targetWiki) {
          listEdges.push({ from: nodeId, to: targetWiki, isCrossDomain: false });
        }
      }
    });

    // Wiki-to-Wiki cross-domain edges
    for (const page of filteredWiki) {
      const fromId = `wiki:${page.id}`;
      for (const link of page.wikilinks) {
        const toId = wikiByTitle.get(link.toLowerCase());
        if (toId && toId !== fromId) {
          listEdges.push({ from: fromId, to: toId, isCrossDomain: true });
        }
      }
    }

    return { nodes: listNodes, edges: listEdges };
  }, [index, domainFilter]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const { legendCounts, crossEdgeNodeIds } = useMemo(() => {
    const crossIds = new Set<string>();
    let crossCount = 0;
    for (const edge of edges) {
      if (edge.isCrossDomain) {
        crossCount += 1;
        crossIds.add(edge.from);
        crossIds.add(edge.to);
      }
    }
    return {
      legendCounts: {
        domain: nodes.filter((n) => n.kind === 'domain').length,
        wiki: nodes.filter((n) => n.kind === 'wiki').length,
        bridge: nodes.filter((n) => n.isBridge).length,
        source: nodes.filter((n) => n.kind === 'source').length,
        cross_edge: crossCount,
      } satisfies Record<LegendCategory, number>,
      crossEdgeNodeIds: crossIds,
    };
  }, [nodes, edges]);

  const isNodeInLegend = (node: GraphNode, category: LegendCategory): boolean => {
    switch (category) {
      case 'domain':
        return node.kind === 'domain';
      case 'wiki':
        return node.kind === 'wiki';
      case 'bridge':
        return node.isBridge;
      case 'source':
        return node.kind === 'source';
      case 'cross_edge':
        return crossEdgeNodeIds.has(node.id);
    }
  };

  const activeInspectId = hoveredId ?? selectedId;
  const inspectedNode = activeInspectId ? nodeMap.get(activeInspectId) ?? null : null;

  const viewWidth = 960 / zoom;
  const viewHeight = 560 / zoom;
  const viewX = (960 - viewWidth) / 2;
  const viewY = (560 - viewHeight) / 2;

  const handleNodeClick = (node: GraphNode) => {
    const isTouchDevice =
      typeof window !== 'undefined' &&
      window.matchMedia('(pointer: coarse)').matches;

    if (isTouchDevice && selectedId !== node.id) {
      setSelectedId(node.id);
      return;
    }

    setSelectedId(node.id);
    if (node.kind === 'wiki') onOpenWikiPage(node.rawId);
    else if (node.kind === 'source') onOpenSource(node.rawId);
    else if (node.kind === 'domain') {
      setDomainFilter((prev) => (prev === node.rawId ? 'all' : node.rawId));
    }
  };

  const toggleLegendLock = (category: LegendCategory) => {
    setLockedLegend((prev) => (prev === category ? null : category));
  };

  const legendItems: { id: LegendCategory; label: string; symbol: ReactNode }[] = [
    {
      id: 'domain',
      label: LEGEND_LABELS.domain,
      symbol: (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle
            cx="8"
            cy="8"
            r="6"
            className="fill-slate-900 stroke-slate-300 dark:fill-slate-100 dark:stroke-slate-700"
            strokeWidth="1.5"
          />
        </svg>
      ),
    },
    {
      id: 'wiki',
      label: LEGEND_LABELS.wiki,
      symbol: (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="5" fill="#2563eb" stroke="#ffffff" strokeWidth="1.5" />
        </svg>
      ),
    },
    {
      id: 'bridge',
      label: LEGEND_LABELS.bridge,
      symbol: (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="#1d4ed8" strokeWidth="1.2" />
          <circle cx="8" cy="8" r="4" fill="#1d4ed8" />
        </svg>
      ),
    },
    {
      id: 'source',
      label: LEGEND_LABELS.source,
      symbol: (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="4" fill="#64748b" stroke="#ffffff" strokeWidth="1.2" />
        </svg>
      ),
    },
    {
      id: 'cross_edge',
      label: LEGEND_LABELS.cross_edge,
      symbol: (
        <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
          <line
            x1="1"
            y1="6"
            x2="23"
            y2="6"
            stroke="#1d4ed8"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
        </svg>
      ),
    },
  ];

  return (
    <div className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
            Mapa de Conocimiento y Puentes Transversales
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Haz clic o toca cualquier nodo para inspeccionarlo o abrir la nota. Las líneas discontinuas azules indican puentes entre ámbitos distintos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar grafo por ámbito"
            value={domainFilter}
            onChange={(e) => {
              setDomainFilter(e.target.value);
              setSelectedId(null);
            }}
            className="h-10 border border-slate-200 bg-white px-3 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">Todos los ámbitos</option>
            {index.schemaConfig.domains.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <div className="flex items-center border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
              aria-label="Alejar grafo"
              className="flex h-10 w-10 items-center justify-center text-slate-600 hover:bg-white hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="min-w-12 text-center font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
              aria-label="Acercar grafo"
              className="flex h-10 w-10 items-center justify-center text-slate-600 hover:bg-white hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-900"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {zoom !== 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                aria-label="Restablecer zoom"
                className="flex h-10 w-10 items-center justify-center border-l border-slate-200 text-slate-600 hover:bg-white hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-900"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {nodes.length === 0 ? (
        <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
          Captura al menos una fuente para visualizar tu grafo de conocimiento.
        </div>
      ) : (
        <div className="mt-4 border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
          {/* Interactive Visual Legend with Real Geometric Symbols */}
          <div
            role="group"
            aria-label="Leyenda interactiva del grafo"
            className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 sm:px-4"
          >
            {legendItems.map((item) => {
              const isLocked = lockedLegend === item.id;
              const isHighlighted = activeLegend === item.id;
              const isDimmed = activeLegend !== null && !isHighlighted;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isLocked}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== 'touch') setHoveredLegend(item.id);
                  }}
                  onPointerLeave={(e) => {
                    if (e.pointerType !== 'touch') {
                      setHoveredLegend((prev) => (prev === item.id ? null : prev));
                    }
                  }}
                  onClick={() => toggleLegendLock(item.id)}
                  className={`inline-flex min-h-[36px] items-center gap-2 border px-2.5 py-1.5 text-xs transition-colors ${
                    isHighlighted
                      ? 'border-blue-600/50 bg-blue-50 text-slate-950 dark:border-blue-500/60 dark:bg-blue-950/50 dark:text-white'
                      : isDimmed
                        ? 'border-transparent bg-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-700 dark:text-slate-500 dark:hover:border-slate-700 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                        : 'border-transparent bg-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-50 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:bg-slate-800/70'
                  }`}
                >
                  {item.symbol}
                  <span className={isHighlighted ? 'font-medium' : undefined}>{item.label}</span>
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    {legendCounts[item.id]}
                  </span>
                </button>
              );
            })}

            {lockedLegend && (
              <button
                type="button"
                onClick={() => {
                  setLockedLegend(null);
                  setHoveredLegend(null);
                }}
                className="ml-auto inline-flex min-h-[36px] items-center border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                Quitar resaltado
              </button>
            )}
          </div>

          <div className="overflow-hidden">
            <svg
              viewBox={`${viewX} ${viewY} ${viewWidth} ${viewHeight}`}
              preserveAspectRatio="xMidYMid meet"
              onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setSelectedId(null);
                  setLockedLegend(null);
                }
              }}
              className="h-[320px] w-full select-none sm:h-[420px] lg:h-[520px]"
            >
              {edges.map((edge, i) => {
                const a = nodeMap.get(edge.from);
                const b = nodeMap.get(edge.to);
                if (!a || !b) return null;
                const inspectHighlight =
                  activeInspectId && (activeInspectId === a.id || activeInspectId === b.id);
                const matchesLegend =
                  activeLegend === null
                    ? false
                    : activeLegend === 'cross_edge'
                      ? edge.isCrossDomain
                      : activeLegend === 'bridge'
                        ? edge.isCrossDomain || a.isBridge || b.isBridge
                        : isNodeInLegend(a, activeLegend) || isNodeInLegend(b, activeLegend);

                const edgeOpacity = activeLegend
                  ? matchesLegend
                    ? edge.isCrossDomain || activeLegend === 'cross_edge'
                      ? 0.98
                      : 0.78
                    : 0.1
                  : inspectHighlight
                    ? 0.95
                    : edge.isCrossDomain
                      ? 0.72
                      : 0.55;

                const edgeWidth =
                  activeLegend && matchesLegend
                    ? edge.isCrossDomain
                      ? 2.4
                      : 1.5
                    : edge.isCrossDomain
                      ? 1.8
                      : 1;

                return (
                  <line
                    key={i}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={
                      edge.isCrossDomain
                        ? '#1d4ed8'
                        : inspectHighlight || (activeLegend && matchesLegend)
                          ? '#475569'
                          : '#cbd5e1'
                    }
                    strokeOpacity={edgeOpacity}
                    strokeWidth={edgeWidth}
                    strokeDasharray={edge.isCrossDomain ? '4 3' : undefined}
                    className="transition-opacity duration-150"
                  />
                );
              })}

              {nodes.map((node) => {
                const radius =
                  node.kind === 'domain' ? 14 : node.kind === 'wiki' ? 9 : 6;
                const isInspected = activeInspectId === node.id;
                const matchesLegend = activeLegend ? isNodeInLegend(node, activeLegend) : false;
                const isDimmedByLegend = activeLegend !== null && !matchesLegend;
                const fill =
                  node.kind === 'domain'
                    ? undefined
                    : node.isBridge
                      ? '#1d4ed8'
                      : node.kind === 'wiki'
                        ? '#2563eb'
                        : '#64748b';
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => handleNodeClick(node)}
                    style={{ opacity: isDimmedByLegend ? 0.18 : 1 }}
                    className="cursor-pointer transition-opacity duration-150"
                  >
                    {matchesLegend && (
                      <circle
                        r={radius + (node.isBridge ? 8 : 6)}
                        fill="none"
                        stroke={node.kind === 'source' ? '#475569' : '#2563eb'}
                        strokeWidth={2}
                        strokeOpacity={0.55}
                      />
                    )}
                    {node.isBridge && (
                      <circle
                        r={radius + 4}
                        fill="none"
                        stroke="#1d4ed8"
                        strokeWidth={1.2}
                        strokeOpacity={0.65}
                      />
                    )}
                    <circle
                      r={isInspected ? radius + 3 : matchesLegend ? radius + 2 : radius}
                      fill={fill}
                      className={
                        node.kind === 'domain'
                          ? 'fill-slate-900 stroke-white dark:fill-slate-100 dark:stroke-slate-900'
                          : 'stroke-white dark:stroke-slate-950'
                      }
                      strokeWidth={2}
                    />
                    <text
                      y={radius + 15}
                      textAnchor="middle"
                      className={`text-[11px] font-medium ${
                        matchesLegend
                          ? 'fill-slate-950 font-semibold dark:fill-white'
                          : 'fill-slate-700 dark:fill-slate-300'
                      }`}
                    >
                      {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Touch & Hover Node Inspector Footer */}
          <div className="flex flex-col gap-3 border-t border-slate-200 bg-white px-4 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
            {inspectedNode ? (
              <>
                <div className="min-w-0 flex-1">
                  <span className="font-mono-tabular uppercase text-slate-500 dark:text-slate-400">
                    {inspectedNode.kind === 'domain'
                      ? 'Ámbito'
                      : inspectedNode.kind === 'wiki'
                        ? inspectedNode.isBridge
                          ? 'Puente Wiki'
                          : 'Página Wiki'
                        : 'Fuente'}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-slate-400">
                    ·
                  </span>
                  <span className="font-semibold text-slate-950 dark:text-white">
                    {inspectedNode.label}
                  </span>
                  <span className="ml-2 text-slate-500 dark:text-slate-400">
                    ({inspectedNode.domainNames.join(', ')})
                  </span>
                </div>
                {inspectedNode.kind !== 'domain' ? (
                  <button
                    type="button"
                    onClick={() =>
                      inspectedNode.kind === 'wiki'
                        ? onOpenWikiPage(inspectedNode.rawId)
                        : onOpenSource(inspectedNode.rawId)
                    }
                    className="inline-flex h-8 items-center gap-1.5 bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Abrir nota
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      setDomainFilter((prev) =>
                        prev === inspectedNode.rawId ? 'all' : inspectedNode.rawId
                      )
                    }
                    className="inline-flex h-8 items-center border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    {domainFilter === inspectedNode.rawId ? 'Mostrar todos' : 'Filtrar este ámbito'}
                  </button>
                )}
              </>
            ) : activeLegend ? (
              <span className="text-slate-600 dark:text-slate-300">
                Resaltando <span className="font-semibold text-slate-950 dark:text-white">{LEGEND_LABELS[activeLegend]}</span>{' '}
                <span className="font-mono-tabular">({legendCounts[activeLegend]})</span>.{' '}
                {lockedLegend
                  ? 'Toca de nuevo o haz clic en el fondo del mapa para restablecer.'
                  : 'Haz clic o toca para fijar el resaltado.'}
              </span>
            ) : (
              <span className="text-slate-500 dark:text-slate-400">
                Pasa el cursor o toca un nodo para inspeccionarlo, o selecciona una leyenda para resaltar sus puntos.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
