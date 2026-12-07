import { useState } from 'react';
import { ExampleInboxPreview } from './ExampleInboxView';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Inbox,
  Link2,
  ListVideo,
  Menu,
  Moon,
  Network,
  RefreshCw,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';

interface LandingPageViewProps {
  isLoggingIn: boolean;
  errorMessage: string | null;
  isDarkMode: boolean;
  onToggleDarkMode: () => void;
  onGoogleLogin: () => void;
  onEnterDriveSetup: () => void;
  onOpenDoc: () => void;
}

type PreviewMode = 'wiki' | 'graph' | 'notebook';

interface GraphNodeSample {
  id: string;
  label: string;
  domain: string;
  cx: number;
  cy: number;
  kind: 'wiki' | 'source' | 'export';
  summary: string;
  links: string[];
}

const GRAPH_NODES: GraphNodeSample[] = [
  {
    id: 'agentes',
    label: 'Arquitectura de Agentes',
    domain: 'IA Aplicada',
    cx: 210,
    cy: 118,
    kind: 'wiki',
    summary:
      'Página conceptual consolidada desde 3 videos y 2 artículos técnicos con reglas de enrutamiento y memoria.',
    links: ['[[memoria-episodica]]', '[[evaluacion-rag]]', 'Puente: IA Aplicada'],
  },
  {
    id: 'memoria',
    label: 'Memoria Episódica',
    domain: 'IA Aplicada',
    cx: 86,
    cy: 64,
    kind: 'wiki',
    summary:
      'Nota Markdown sobre recuperación por contexto temporal y compresión de historial entre sesiones.',
    links: ['[[arquitectura-agentes]]', 'Fuente: Curso Sistemas IA #04'],
  },
  {
    id: 'rag',
    label: 'Evaluación RAG',
    domain: 'IA Aplicada',
    cx: 96,
    cy: 176,
    kind: 'wiki',
    summary:
      'Métricas de fidelidad de citas, segmentación semántica y detección de alucinaciones sobre documentos largos.',
    links: ['[[arquitectura-agentes]]', 'Fuente: Paper Retrieval Eval'],
  },
  {
    id: 'playlist',
    label: 'Curso Sistemas IA (18 videos)',
    domain: 'YouTube Playlist',
    cx: 332,
    cy: 62,
    kind: 'source',
    summary:
      'Lista de reproducción procesada en lote con ficha inmutable en sources/ y trazabilidad por episodio.',
    links: ['[[arquitectura-agentes]]', '[[memoria-episodica]]'],
  },
  {
    id: 'notebook',
    label: 'Ambito — IA Aplicada.gdoc',
    domain: 'notebooks-export/',
    cx: 334,
    cy: 174,
    kind: 'export',
    summary:
      'Documento Google Docs consolidado con 9 páginas Wiki y 14 fuentes listo para importar en NotebookLM.',
    links: ['9 páginas Wiki', 'Sincronizado en Drive'],
  },
];

const GRAPH_EDGES: Array<[string, string]> = [
  ['memoria', 'agentes'],
  ['rag', 'agentes'],
  ['playlist', 'agentes'],
  ['playlist', 'memoria'],
  ['agentes', 'notebook'],
  ['rag', 'notebook'],
];

const FLOW_STEPS = [
  {
    step: '01',
    title: 'Captura multiformato y listas de YouTube',
    detail:
      'Pega enlaces web, videos individuales o listas completas de YouTube de hasta 250 videos con barra de progreso en vivo, o sube archivos PDF y DOCX.',
    artifact: 'sources/ · fichas inmutables',
  },
  {
    step: '02',
    title: 'Revisión y decisión en tres vías',
    detail:
      'Antes de escribir en tu bóveda decides el destino de cada análisis: guardar en Semillero como borrador, promover a Wiki o descartar.',
    artifact: 'semillero/ · triaje sin ruido',
  },
  {
    step: '03',
    title: 'Compilación Wiki con enlaces transversales',
    detail:
      'Los conceptos nuevos se fusionan en páginas Markdown acumulativas con enlaces [[wikilink]] y detección de clústeres entre notas relacionadas.',
    artifact: 'wiki/ · Markdown estándar',
  },
  {
    step: '04',
    title: 'Exportación por ámbitos hacia NotebookLM',
    detail:
      'Genera y actualiza un Google Doc maestro por cada ámbito temático dentro de tu Drive para cargarlo como fuente directa en NotebookLM.',
    artifact: 'notebooks-export/ · Google Docs',
  },
];

const DRIVE_STRUCTURE = [
  {
    path: 'SCHEMA.md',
    role: 'Constitución y reglas',
    description:
      'Define tus ámbitos temáticos, idioma de salida, política de enlaces y nivel de rigor aplicado en cada captura.',
  },
  {
    path: 'INDEX.md + index.json',
    role: 'Catálogo compacto',
    description:
      'Índice legible para humanos y metadatos estructurales para abrir búsquedas, grafos y referencias en segundos.',
  },
  {
    path: 'sources/',
    role: 'Fichas de origen',
    description:
      'Registro inmutable de cada video, artículo o documento procesado, conservando URL original, resumen y fecha.',
  },
  {
    path: 'semillero/',
    role: 'Triaje y binarios',
    description:
      'Notas preliminares pendientes de madurar junto con los PDFs, documentos o imágenes originales que subas.',
  },
  {
    path: 'wiki/',
    role: 'Base conceptual Markdown',
    description:
      'Páginas temáticas acumulativas con frontmatter YAML y enlaces [[wikilink]] compatibles de forma directa con Obsidian.',
  },
  {
    path: 'notebooks-export/',
    role: 'Puente a NotebookLM',
    description:
      'Un Google Doc consolidado por cada ámbito, listo para añadirlo como fuente viva dentro de Google NotebookLM.',
  },
];

const FAQ_ITEMS = [
  {
    q: '¿Synapse Wiki guarda mis notas o archivos en sus propios servidores?',
    a: 'No. Tu información se almacena exclusivamente dentro de la carpeta que elijas en tu propio Google Drive. Las consultas de análisis procesan únicamente la fuente actual para generar el borrador que tú apruebas antes de guardar.',
  },
  {
    q: '¿Qué permisos de Google solicita al iniciar sesión?',
    a: 'Solicita autenticación con tu cuenta de Google y permiso temporal de lectura y escritura en Google Drive para crear o abrir la carpeta de tu bóveda, guardar archivos Markdown, subir PDFs y actualizar tus Google Docs de exportación.',
  },
  {
    q: '¿Qué pasa si pego una lista de reproducción larga de YouTube?',
    a: 'El extractor lee los metadatos de la lista completa (hasta 250 videos) para que selecciones los episodios que te interesan y los procesa uno por uno con seguimiento visual de progreso.',
  },
  {
    q: '¿Es obligatorio usar Obsidian para aprovechar la bóveda?',
    a: 'No es obligatorio. Puedes capturar, explorar notas, navegar el grafo, hacer preguntas con citas y exportar a NotebookLM directamente desde la web. Si además sincronizas esa carpeta con Obsidian, todo funcionará de inmediato.',
  },
  {
    q: '¿Por qué Google Drive pide reconectar después de un tiempo?',
    a: 'Por seguridad de OAuth en navegador, los permisos temporales caducan tras un periodo de inactividad. Cuando ocurre, Synapse Wiki recuerda tu última carpeta y te permite reabrir la misma bóveda en un clic.',
  },
  {
    q: '¿Puedo empezar en una carpeta de Drive que ya tiene apuntes o PDFs?',
    a: 'Sí. Al elegir cualquier carpeta existente, la aplicación inspecciona su contenido sin borrar ni sobrescribir nada y te pregunta si deseas indexar los documentos previos dentro de tu catálogo.',
  },
];

export function LandingPageView({
  isLoggingIn,
  errorMessage,
  isDarkMode,
  onToggleDarkMode,
  onGoogleLogin,
  onEnterDriveSetup,
  onOpenDoc,
}: LandingPageViewProps) {
  const [previewMode, setPreviewMode] = useState<PreviewMode>('wiki');
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string>('agentes');
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const selectedNode =
    GRAPH_NODES.find((node) => node.id === selectedGraphNodeId) ?? GRAPH_NODES[0];

  const scrollToSection = (id: string) => {
    setIsMobileMenuOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Navigation Bar (3 clean zones) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Clean Wordmark Lockup */}
          <a
            href="#top"
            className="flex shrink-0 items-center gap-2.5 text-slate-950 dark:text-white"
          >
            <span
              className="flex h-7 w-7 items-center justify-center border border-slate-300 bg-slate-950 text-xs font-bold text-white dark:border-slate-700 dark:bg-blue-700"
              aria-hidden="true"
            >
              SW
            </span>
            <span className="text-base font-bold tracking-tight whitespace-nowrap">
              Synapse Wiki
            </span>
          </a>

          {/* Center: Single-line Navigation */}
          <nav
            aria-label="Navegación de portada"
            className="hidden items-center gap-6 text-xs font-medium text-slate-600 lg:flex dark:text-slate-300"
          >
            <button
              type="button"
              onClick={() => scrollToSection('flujo')}
              className="whitespace-nowrap shrink-0 hover:text-slate-950 dark:hover:text-white"
            >
              Flujo
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('privacidad-drive')}
              className="whitespace-nowrap shrink-0 hover:text-slate-950 dark:hover:text-white"
            >
              Privacidad y Drive
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('obsidian')}
              className="whitespace-nowrap shrink-0 hover:text-slate-950 dark:hover:text-white"
            >
              Obsidian y Markdown
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('faq')}
              className="whitespace-nowrap shrink-0 hover:text-slate-950 dark:hover:text-white"
            >
              Preguntas frecuentes
            </button>
            <button
              type="button"
              onClick={onOpenDoc}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-blue-700 hover:underline dark:text-blue-400"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Guía (/doc)
            </button>
          </nav>

          {/* Right: Theme + Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="inline-flex h-10 w-10 items-center justify-center border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label={isDarkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            >
              {isDarkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={isLoggingIn}
              className="hidden h-10 items-center gap-2 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 sm:inline-flex whitespace-nowrap shrink-0"
            >
              <HardDrive className="h-3.5 w-3.5" />
              {isLoggingIn ? 'Conectando...' : 'Iniciar sesión'}
            </button>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-10 w-10 items-center justify-center border border-slate-200 bg-white text-slate-700 lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              aria-label={isMobileMenuOpen ? 'Cerrar menú' : 'Abrir menú'}
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {isMobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-4 lg:hidden dark:border-slate-800 dark:bg-slate-900">
            <div className="grid grid-cols-2 gap-2 text-xs font-medium">
              <button
                type="button"
                onClick={() => scrollToSection('flujo')}
                className="min-h-[42px] border border-slate-200 bg-slate-50 px-3 text-left text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                Flujo de trabajo
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('privacidad-drive')}
                className="min-h-[42px] border border-slate-200 bg-slate-50 px-3 text-left text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                Privacidad y Drive
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('obsidian')}
                className="min-h-[42px] border border-slate-200 bg-slate-50 px-3 text-left text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                Obsidian y Markdown
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('faq')}
                className="min-h-[42px] border border-slate-200 bg-slate-50 px-3 text-left text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                Preguntas frecuentes
              </button>
            </div>
            <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={onGoogleLogin}
                disabled={isLoggingIn}
                className="inline-flex h-11 w-full items-center justify-center gap-2 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                <HardDrive className="h-4 w-4" />
                {isLoggingIn ? 'Conectando...' : 'Conectar con Google Drive'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onOpenDoc();
                }}
                className="inline-flex h-10 w-full items-center justify-center gap-2 border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Ver guía completa (/doc)
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="top">
        {/* Hero Section */}
        <section className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/40">
          <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16 lg:py-20">
            {errorMessage && (
              <div className="mb-8 break-words border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {errorMessage}
              </div>
            )}

            <div className="grid gap-10 lg:grid-cols-12 lg:items-start lg:gap-12">
              {/* Left Column: Value Proposition & Primary CTA */}
              <div className="min-w-0 lg:col-span-5">
                <p className="font-mono-tabular text-xs font-medium text-blue-700 dark:text-blue-400">
                  Markdown local en tu Drive · Puente directo a NotebookLM
                </p>

                <h1 className="mt-3 text-[clamp(2.25rem,4vw,3.75rem)] font-bold leading-[1.06] tracking-tight text-slate-950 dark:text-white">
                  Tu conocimiento en Drive, listo para Wiki y NotebookLM.
                </h1>

                <p className="mt-5 text-base leading-relaxed text-slate-600 dark:text-slate-300">
                  Synapse Wiki transforma videos, listas completas de YouTube, artículos web y PDFs
                  en páginas Markdown interconectadas dentro de tu propia carpeta de Google Drive,
                  compatibles con Obsidian y exportables por ámbitos a NotebookLM.
                </p>

                <ExampleInboxPreview />

                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={onGoogleLogin}
                    disabled={isLoggingIn}
                    className="inline-flex h-12 items-center justify-center gap-2.5 bg-blue-700 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    {isLoggingIn ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        <span>Conectando con Google...</span>
                      </>
                    ) : (
                      <>
                        <HardDrive className="h-4 w-4" />
                        <span>Conectar con Google Drive</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onOpenDoc}
                    className="inline-flex h-12 items-center justify-center gap-2 border border-slate-300 bg-white px-5 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    <BookOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                    <span>Leer guía (/doc)</span>
                  </button>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
                  <button
                    type="button"
                    onClick={onEnterDriveSetup}
                    className="font-medium text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-blue-700 dark:text-slate-300 dark:decoration-slate-700 dark:hover:text-blue-400"
                  >
                    Ya tengo una bóveda o quiero elegir carpeta
                  </button>
                  <span aria-hidden="true">·</span>
                  <span>Sin base de datos externa</span>
                </div>

                <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-slate-200 pt-6 dark:border-slate-800">
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Playlists YouTube
                    </dt>
                    <dd className="mt-1 font-mono-tabular text-base font-semibold text-slate-950 dark:text-white">
                      Hasta 250
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Formato nativo
                    </dt>
                    <dd className="mt-1 font-mono-tabular text-base font-semibold text-slate-950 dark:text-white">
                      .md + [[links]]
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Almacenamiento
                    </dt>
                    <dd className="mt-1 font-mono-tabular text-base font-semibold text-slate-950 dark:text-white">
                      100% tu Drive
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Right Column: Interactive Visual Preview (Wiki, Graph, NotebookLM) */}
              <div className="min-w-0 lg:col-span-7">
                <div className="border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
                  {/* Preview Top Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
                    <span className="font-mono-tabular text-xs font-medium text-slate-600 dark:text-slate-300">
                      Vista previa · Bóveda /Mi unidad/Synapse-Wiki
                    </span>
                    <div className="flex items-center border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-950">
                      <button
                        type="button"
                        onClick={() => setPreviewMode('wiki')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors ${
                          previewMode === 'wiki'
                            ? 'bg-blue-700 text-white'
                            : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>Wiki</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('graph')}
                        className={`inline-flex items-center gap-1.5 border-l border-slate-200 px-3 py-1.5 text-xs font-medium transition-colors dark:border-slate-700 ${
                          previewMode === 'graph'
                            ? 'bg-blue-700 text-white'
                            : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                        }`}
                      >
                        <Network className="h-3.5 w-3.5" />
                        <span>Grafo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewMode('notebook')}
                        className={`inline-flex items-center gap-1.5 border-l border-slate-200 px-3 py-1.5 text-xs font-medium transition-colors dark:border-slate-700 ${
                          previewMode === 'notebook'
                            ? 'bg-blue-700 text-white'
                            : 'text-slate-600 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                        }`}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        <span>NotebookLM</span>
                      </button>
                    </div>
                  </div>

                  {/* Mode 1: Wiki & Source Compilation Preview */}
                  {previewMode === 'wiki' && (
                    <div className="grid divide-y divide-slate-200 md:grid-cols-12 md:divide-x md:divide-y-0 dark:divide-slate-800">
                      {/* Source Input Card */}
                      <div className="min-w-0 bg-slate-50/70 p-4 sm:p-5 md:col-span-5 dark:bg-slate-900/40">
                        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <ListVideo className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                            Fuente capturada
                          </span>
                          <span className="font-mono-tabular">18/18 lista</span>
                        </div>
                        <p className="mt-2.5 text-sm font-semibold text-slate-950 dark:text-white">
                          Curso: Sistemas con Agentes y Memoria
                        </p>
                        <p className="mt-1 break-all font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                          sources/curso-sistemas-ia-04.md
                        </p>

                        <div className="mt-4 space-y-2 border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                          <div className="flex items-center justify-between">
                            <span>Ámbito</span>
                            <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                              IA Aplicada
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Decisión</span>
                            <span className="font-mono-tabular font-medium text-emerald-700 dark:text-emerald-400">
                              Promovido a Wiki
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span>Enlaces detectados</span>
                            <span className="font-mono-tabular font-medium text-slate-900 dark:text-slate-100">
                              3 conceptos
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Resulting Markdown Wiki Note */}
                      <div className="min-w-0 p-4 sm:p-5 md:col-span-7">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono-tabular text-xs font-semibold text-blue-700 dark:text-blue-400">
                            wiki/arquitectura-agentes.md
                          </span>
                          <span className="shrink-0 font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                            Obsidian OK
                          </span>
                        </div>

                        <pre className="mt-3 overflow-x-auto border border-slate-200 bg-slate-50 p-3 font-mono-tabular text-[11px] leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
{`---
title: Arquitectura de Agentes
domain: IA Aplicada
sources: 5
---`}
                        </pre>

                        <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                          <p>
                            Un flujo confiable separa la extracción inicial en{' '}
                            <span className="font-mono-tabular font-medium text-blue-700 dark:text-blue-400">
                              [[memoria-episodica]]
                            </span>{' '}
                            del paso de verificación mediante{' '}
                            <span className="font-mono-tabular font-medium text-blue-700 dark:text-blue-400">
                              [[evaluacion-rag]]
                            </span>
                            .
                          </p>
                          <p className="border-t border-slate-200 pt-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            Actualizado acumulativamente sin sobrescribir conclusiones previas; cada
                            afirmación conserva referencia a su ficha en{' '}
                            <span className="font-mono-tabular">sources/</span>.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Interactive Knowledge Graph Preview */}
                  {previewMode === 'graph' && (
                    <div className="grid divide-y divide-slate-200 md:grid-cols-12 md:divide-x md:divide-y-0 dark:divide-slate-800">
                      <div className="min-w-0 bg-slate-50/70 p-3 sm:p-4 md:col-span-7 dark:bg-slate-900/40">
                        <p className="mb-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Haz clic en un nodo para inspeccionar sus enlaces transversales
                        </p>
                        <svg
                          viewBox="0 0 420 230"
                          className="h-56 w-full border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950"
                          role="img"
                          aria-label="Vista previa interactiva del grafo de conocimiento"
                        >
                          {GRAPH_EDGES.map(([fromId, toId]) => {
                            const from = GRAPH_NODES.find((n) => n.id === fromId);
                            const to = GRAPH_NODES.find((n) => n.id === toId);
                            if (!from || !to) return null;
                            const isHighlighted =
                              selectedNode.id === from.id || selectedNode.id === to.id;
                            return (
                              <line
                                key={`${fromId}-${toId}`}
                                x1={from.cx}
                                y1={from.cy}
                                x2={to.cx}
                                y2={to.cy}
                                stroke={isHighlighted ? '#1d4ed8' : '#94a3b8'}
                                strokeOpacity={isHighlighted ? 0.9 : 0.4}
                                strokeWidth={isHighlighted ? 2 : 1.25}
                                strokeDasharray={
                                  from.kind === 'export' || to.kind === 'export' ? '4 3' : undefined
                                }
                              />
                            );
                          })}

                          {GRAPH_NODES.map((node) => {
                            const isSelected = node.id === selectedNode.id;
                            const fill =
                              node.kind === 'wiki'
                                ? isSelected
                                  ? '#1d4ed8'
                                  : '#2563eb'
                                : node.kind === 'export'
                                  ? '#059669'
                                  : '#475569';
                            return (
                              <g
                                key={node.id}
                                onClick={() => setSelectedGraphNodeId(node.id)}
                                className="cursor-pointer"
                              >
                                <circle
                                  cx={node.cx}
                                  cy={node.cy}
                                  r={isSelected ? 11 : 8}
                                  fill={fill}
                                  stroke="#ffffff"
                                  strokeWidth={2}
                                />
                                <text
                                  x={node.cx}
                                  y={node.cy + 22}
                                  textAnchor="middle"
                                  className="fill-slate-700 text-[10px] font-medium dark:fill-slate-300"
                                >
                                  {node.label.length > 22
                                    ? `${node.label.slice(0, 21)}…`
                                    : node.label}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      <div className="min-w-0 p-4 sm:p-5 md:col-span-5">
                        <p className="font-mono-tabular text-[11px] font-medium text-blue-700 dark:text-blue-400">
                          {selectedNode.domain}
                        </p>
                        <h3 className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          {selectedNode.label}
                        </h3>
                        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {selectedNode.summary}
                        </p>
                        <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
                          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Conexiones directas
                          </p>
                          <ul className="mt-2 space-y-1.5">
                            {selectedNode.links.map((linkLabel) => (
                              <li
                                key={linkLabel}
                                className="font-mono-tabular text-[11px] text-slate-600 dark:text-slate-400"
                              >
                                → {linkLabel}
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mode 3: NotebookLM Export Preview */}
                  {previewMode === 'notebook' && (
                    <div className="p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                        <div>
                          <p className="font-mono-tabular text-xs font-semibold text-slate-950 dark:text-white">
                            notebooks-export/Ámbito — IA Aplicada.gdoc
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Documento consolidado de Google Docs listo para añadir como fuente en
                            NotebookLM
                          </p>
                        </div>
                        <span className="font-mono-tabular text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                          Sincronizado
                        </span>
                      </div>

                      <div className="mt-4 grid gap-3 sm:grid-cols-2">
                        <div className="border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900">
                          <p className="font-mono-tabular text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                            Bloque compilado: IA Aplicada
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            Reúne en un solo Google Doc las 9 páginas Wiki del ámbito, el índice de
                            relaciones y los resúmenes trazables de las 14 fuentes aprobadas.
                          </p>
                        </div>
                        <div className="border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-900">
                          <p className="font-mono-tabular text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                            Uso directo en Google NotebookLM
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                            En NotebookLM pulsa «Añadir fuente → Google Drive», selecciona el
                            documento del ámbito y genera resúmenes de audio o guías de estudio sin
                            copiar y pegar enlaces manualmente.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Block 01: Step-by-Step Flow (Capture -> NotebookLM) */}
        <section
          id="flujo"
          className="border-b border-slate-200 bg-slate-50 py-14 sm:py-16 dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-2xl">
              <p className="font-mono-tabular text-xs font-medium text-blue-700 dark:text-blue-400">
                01. Flujo de trabajo
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
                De fuentes dispersas a un ámbito compilado para NotebookLM
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Cada entrada pasa por un flujo controlado donde tú decides qué se descarta, qué queda
                en borrador y qué se integra a la Wiki permanente.
              </p>
            </div>

            <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
              {FLOW_STEPS.map((item) => (
                <article
                  key={item.step}
                  className="flex flex-col justify-between border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono-tabular text-xs font-bold text-blue-700 dark:text-blue-400">
                        {item.step}.
                      </span>
                      {item.step === '01' && <ListVideo className="h-4 w-4 text-slate-400" />}
                      {item.step === '02' && <Inbox className="h-4 w-4 text-slate-400" />}
                      {item.step === '03' && <Link2 className="h-4 w-4 text-slate-400" />}
                      {item.step === '04' && <FileSpreadsheet className="h-4 w-4 text-slate-400" />}
                    </div>
                    <h3 className="mt-3 text-base font-semibold text-slate-950 dark:text-white">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {item.detail}
                    </p>
                  </div>
                  <p className="mt-5 border-t border-slate-200 pt-3 font-mono-tabular text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    {item.artifact}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Block 02: Privacy & Google Drive Vault Structure */}
        <section
          id="privacidad-drive"
          className="border-b border-slate-200 bg-white py-14 sm:py-16 dark:border-slate-800 dark:bg-slate-900/40"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid gap-10 lg:grid-cols-12 lg:items-start">
              <div className="min-w-0 lg:col-span-5">
                <p className="font-mono-tabular text-xs font-medium text-blue-700 dark:text-blue-400">
                  02. Privacidad y control en Google Drive
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
                  Tus archivos permanecen en tu propia cuenta
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Synapse Wiki no replica tu biblioteca en bases de datos propietarias ni bloquea tu
                  contenido detrás de formatos cerrados. Todo se escribe directamente en la carpeta
                  de Google Drive que tú seleccionas.
                </p>

                <div className="mt-6 space-y-4 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                    <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      <strong className="text-slate-900 dark:text-slate-100">
                        Sin sobrescrituras silenciosas:
                      </strong>{' '}
                      cada edición importante o eliminación en Drive pide confirmación explícita y
                      conserva tus archivos previos si conectas una carpeta ya existente.
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <FolderOpen className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                    <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      <strong className="text-slate-900 dark:text-slate-100">
                        Múltiples bóvedas independientes:
                      </strong>{' '}
                      crea una carpeta distinta para investigación personal, proyectos de trabajo o
                      cursos y cambia entre ellas en un clic.
                    </div>
                  </div>
                </div>
              </div>

              <div className="min-w-0 lg:col-span-7">
                <div className="border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                  <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                    <span className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Estructura transparente dentro de tu carpeta elegida
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                      6 elementos raíz
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {DRIVE_STRUCTURE.map((entry) => (
                      <div
                        key={entry.path}
                        className="grid gap-2 px-4 py-3.5 sm:grid-cols-12 sm:items-baseline"
                      >
                        <div className="min-w-0 sm:col-span-4">
                          <p className="font-mono-tabular text-xs font-semibold text-blue-700 dark:text-blue-400">
                            {entry.path}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {entry.role}
                          </p>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-600 sm:col-span-8 dark:text-slate-300">
                          {entry.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Block 03: Obsidian & Markdown Native Compatibility */}
        <section
          id="obsidian"
          className="border-b border-slate-200 bg-slate-50 py-14 sm:py-16 dark:border-slate-800 dark:bg-slate-950"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid gap-8 lg:grid-cols-12 lg:items-stretch">
              <div className="flex flex-col justify-between border border-slate-200 bg-white p-6 sm:p-7 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <p className="font-mono-tabular text-xs font-medium text-blue-700 dark:text-blue-400">
                    03. Obsidian y Markdown estándar
                  </p>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                    Abre la misma bóveda en Obsidian sin exportar ni migrar nada
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Todas las notas conceptuales se generan en texto plano Markdown con frontmatter
                    YAML y referencias{' '}
                    <span className="font-mono-tabular text-slate-900 dark:text-slate-200">
                      [[wikilink]]
                    </span>
                    . Si sincronizas tu Google Drive en escritorio, puedes abrir esa carpeta
                    directamente como Vault de Obsidian.
                  </p>
                </div>

                <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-5 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
                  <li>
                    <span className="font-mono-tabular font-semibold text-slate-950 dark:text-white">
                      1.
                    </span>{' '}
                    Grafo de conexiones compatible al instante con Obsidian Graph View.
                  </li>
                  <li>
                    <span className="font-mono-tabular font-semibold text-slate-950 dark:text-white">
                      2.
                    </span>{' '}
                    Metadatos YAML limpios para filtros con Dataview, propiedades o scripts propios.
                  </li>
                  <li>
                    <span className="font-mono-tabular font-semibold text-slate-950 dark:text-white">
                      3.
                    </span>{' '}
                    Si dejas de usar Synapse Wiki, conservas el 100% de tus notas legibles para
                    siempre.
                  </li>
                </ul>
              </div>

              <div className="border border-slate-200 bg-white p-6 sm:p-7 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                  <span className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Ejemplo real de nota generada
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                    wiki/evaluacion-rag.md
                  </span>
                </div>
                <pre className="mt-4 overflow-x-auto border border-slate-200 bg-slate-50 p-4 font-mono-tabular text-xs leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
{`---
title: Evaluación RAG
domain: IA Aplicada
aliases: ["Retrieval Eval", "Fidelidad de Citas"]
updated: 2026-11-30
---

# Evaluación RAG

Para medir sistemas de recuperación se separan dos ejes:
1. Precisión del contexto recuperado frente a la consulta.
2. Fidelidad de la respuesta respecto a las citas originales.

## Conexiones relacionadas
- [[arquitectura-agentes]]
- [[memoria-episodica]]

## Fuentes integradas
- [[sources/paper-retrieval-eval]]
- [[sources/curso-sistemas-ia-04]]`}
                </pre>
              </div>
            </div>
          </div>
        </section>

        {/* Block 04: Pre-Login FAQ */}
        <section
          id="faq"
          className="border-b border-slate-200 bg-white py-14 sm:py-16 dark:border-slate-800 dark:bg-slate-900/40"
        >
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <p className="font-mono-tabular text-xs font-medium text-blue-700 dark:text-blue-400">
              04. Preguntas frecuentes
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
              Dudas habituales antes de conectar tu cuenta
            </h2>

            <div className="mt-8 divide-y divide-slate-200 border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIndex === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-slate-950 hover:bg-slate-50 dark:text-white dark:hover:bg-slate-900/60"
                    >
                      <span>{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${
                          isOpen ? 'rotate-180 text-blue-700 dark:text-blue-400' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 text-sm leading-relaxed text-slate-600 dark:border-slate-800/70 dark:bg-slate-900/40 dark:text-slate-300">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final Conversion CTA */}
        <section className="bg-slate-50 py-14 sm:py-16 dark:bg-slate-950">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-6 border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:p-10 dark:border-slate-800 dark:bg-slate-900">
              <div className="max-w-2xl">
                <h2 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Prepara tu primera bóveda en menos de un minuto
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Inicia sesión con Google, elige una carpeta nueva o existente en Drive y empieza a
                  compilar tus fuentes con trazabilidad completa.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onGoogleLogin}
                  disabled={isLoggingIn}
                  className="inline-flex h-12 items-center justify-center gap-2 bg-blue-700 px-6 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                >
                  <HardDrive className="h-4 w-4" />
                  <span>{isLoggingIn ? 'Conectando...' : 'Conectar con Google Drive'}</span>
                </button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="font-semibold text-slate-900 dark:text-slate-100">Synapse Wiki</span>
            <span aria-hidden="true">·</span>
            <span>Base de conocimiento Markdown en Google Drive</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => scrollToSection('flujo')}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              Flujo
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('privacidad-drive')}
              className="hover:text-slate-900 dark:hover:text-slate-200"
            >
              Privacidad
            </button>
            <button
              type="button"
              onClick={onOpenDoc}
              className="font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Manual de uso (/doc)
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
