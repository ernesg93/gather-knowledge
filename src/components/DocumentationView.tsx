import {
  ArrowLeft,
  BookOpen,
  FileSpreadsheet,
  FolderOpen,
  Inbox,
  ListVideo,
  MessageSquare,
  Moon,
  Network,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';

export type DocNavTarget =
  | 'capture'
  | 'wiki'
  | 'graph'
  | 'seedbed'
  | 'qa'
  | 'notebooklm'
  | 'settings';

interface DocumentationViewProps {
  standalone?: boolean;
  isAuthenticated?: boolean;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onExitDoc?: () => void;
  onNavigateTab?: (tab: DocNavTarget) => void;
}

interface DocSectionLink {
  id: string;
  label: string;
}

const TOC_ITEMS: DocSectionLink[] = [
  { id: 'doc-vision', label: '01. Arquitectura, log.md y compatibilidad Obsidian' },
  { id: 'doc-drive', label: '02. Conexión y cambio de bóveda' },
  { id: 'doc-capture', label: '03. Captura y fusión consciente' },
  { id: 'doc-seedbed', label: '04. Decisión en 3 vías y Semillero' },
  { id: 'doc-wiki-graph', label: '05. Explorador, Salud/Lint y Bitácora' },
  { id: 'doc-qa-notebook', label: '06. Consultor Q&A (Archivar) y NotebookLM' },
  { id: 'doc-settings', label: '07. Esquema, rigor y perfiles de IA' },
  { id: 'doc-shortcuts', label: '08. Atajos rápidos y privacidad' },
  { id: 'doc-credits', label: '09. Inspiraciones y créditos (Prior Art)' },
];

export function DocumentationView({
  standalone = false,
  isAuthenticated = false,
  isDarkMode = false,
  onToggleDarkMode,
  onExitDoc,
  onNavigateTab,
}: DocumentationViewProps) {
  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const body = (
    <div className="space-y-6">
      {/* Intro & Quick Table of Contents */}
      <section className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-start sm:justify-between dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <p className="font-mono-tabular text-xs font-medium text-blue-700 dark:text-blue-400">
              /doc · Manual de referencia
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
              Guía de uso de Synapse Wiki
            </h2>
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
              Synapse Wiki convierte videos, listas de YouTube, artículos web y documentos en una
              base de conocimiento Markdown estilo Karpathy guardada directamente en tu Google
              Drive, lista para editar en Obsidian y exportar por ámbitos hacia NotebookLM.
            </p>
          </div>
          {!standalone && onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('capture')}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Ir a Captura rápida
            </button>
          )}
        </div>

        <nav aria-label="Índice de documentación" className="mt-4">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Contenido de la guía
          </p>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {TOC_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => scrollToSection(item.id)}
                className="min-w-0 border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-blue-600 hover:bg-white hover:text-blue-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-blue-500 dark:hover:text-blue-400"
              >
                <span className="block break-words">{item.label}</span>
              </button>
            ))}
          </div>
        </nav>
      </section>

      {/* 01. Architecture */}
      <section
        id="doc-vision"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <FolderOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          <span>01. Arquitectura y bóveda en Google Drive</span>
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Tu conocimiento vive en carpetas estándar dentro de tu propio Drive
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          No existe una base de datos externa propietaria: todo se almacena como archivos Markdown y
          Google Docs dentro de la carpeta elegida en tu Google Drive. Los archivos son compatibles
          en formato con Obsidian (<span className="font-mono-tabular">Markdown + [[wikilinks]] + YAML</span>
          ): si espejas esa carpeta de Google Drive en tu ordenador (Google Drive for Desktop) o
          con una app de sincronización en móvil, podrás abrirla como vault en Obsidian (no equivale
          a Obsidian Sync nativo).
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
              SCHEMA.md &amp; INDEX.md
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Reglas de clasificación, ámbitos activos, rigor y catálogo compacto de fuentes y
              páginas Wiki para búsquedas rápidas.
            </p>
          </div>
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
              log.md
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Bitácora cronológica de ingestas, promociones del Semillero, ediciones en{' '}
              <span className="font-mono-tabular">/wiki</span>, archivados de Q&amp;A y reparaciones
              de Lint.
            </p>
          </div>
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
              sources/ &amp; semillero/
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Fichas inmutables de cada video, web o documento capturado, más los archivos binarios
              originales (PDF, DOCX, imágenes) que subas.
            </p>
          </div>
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-mono-tabular text-xs font-semibold text-slate-900 dark:text-slate-100">
              wiki/ &amp; notebooks-export/
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Páginas conceptuales consolidadas en Markdown y documentos Google Docs exportados
              manualmente por ámbito hacia NotebookLM.
            </p>
          </div>
        </div>
      </section>

      {/* 02. Drive connection & Vault Switcher */}
      <section
        id="doc-drive"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <FolderOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          <span>02. Conexión, auto-reconexión y cambio de bóveda</span>
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Vuelve directo a tu última carpeta o cambia de bóveda sin salir
        </h3>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            <p>
              <strong className="text-slate-900 dark:text-slate-100">
                Auto-reconexión e historial:
              </strong>{' '}
              cuando te conectas, la app recuerda tu última bóveda usada y la abre automáticamente en
              el siguiente acceso. Además detecta otras bóvedas existentes en tu Drive para abrirlas
              en un clic.
            </p>
            <p>
              <strong className="text-slate-900 dark:text-slate-100">
                Carpetas con archivos previos:
              </strong>{' '}
              si eliges una carpeta que ya tiene PDFs o apuntes, puedes indexarlos como catálogo
              inicial sin modificar ni borrar ningún archivo original.
            </p>
          </div>
          <div className="min-w-0 space-y-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            <p>
              <strong className="text-slate-900 dark:text-slate-100">
                Cambio rápido de carpeta:
              </strong>{' '}
              desde la barra lateral (botón con la ruta de tu carpeta activa) o desde{' '}
              <span className="font-medium text-slate-800 dark:text-slate-200">
                Esquema y rigor
              </span>{' '}
              puedes cambiar entre distintas bóvedas personales o compartidas en cualquier momento.
            </p>
            <p>
              <strong className="text-slate-900 dark:text-slate-100">
                Nota sobre permisos temporales:
              </strong>{' '}
              el token de acceso a Google Drive caduca tras un tiempo por seguridad; si expira, solo
              pulsa «Reconectar» sin perder tu historial de carpetas.
            </p>
          </div>
        </div>
      </section>

      {/* 03. Capture, Batches & YouTube Playlists */}
      <section
        id="doc-capture"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <ListVideo className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <span>03. Captura rápida, lotes y listas de YouTube</span>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('capture')}
              className="self-start text-xs font-semibold text-blue-700 hover:underline sm:self-auto dark:text-blue-400"
            >
              Abrir Captura rápida →
            </button>
          )}
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Ingesta aislada para enlaces, listas de reproducción y archivos
        </h3>
        <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              Validación en tiempo real de YouTube:
            </strong>{' '}
            al pegar un video (<span className="font-mono-tabular">/watch?v=...</span>,{' '}
            <span className="font-mono-tabular">youtu.be/...</span>,{' '}
            <span className="font-mono-tabular">/shorts/...</span>), la app comprueba que sea válido
            y público mostrando su título y canal antes de analizarlo. Si ya existe en tu biblioteca
            bajo cualquier formato de URL, te avisará para evitar duplicados.
          </li>
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              Listas de reproducción completas:
            </strong>{' '}
            pega un enlace <span className="font-mono-tabular">/playlist?list=...</span> (o pulsa{' '}
            <em>Expandir playlist completa</em> en un video que incluya{' '}
            <span className="font-mono-tabular">&amp;list=</span>) para cargar hasta{' '}
            <span className="font-mono-tabular">250</span> videos públicos de la lista, marcar solo
            los nuevos y mandarlos en lote a la cola.
          </li>
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              Documentos y transcripción de respaldo:
            </strong>{' '}
            arrastra múltiples archivos (<span className="font-mono-tabular">PDF, MD, TXT, DOCX, CSV, PNG/JPG/WEBP</span>{' '}
            de hasta <span className="font-mono-tabular">18 MB</span>) o pega una transcripción
            manual si un video es privado o requiere acceso especial.
          </li>
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              Análisis aislado, fusión consciente y revisión:
            </strong>{' '}
            cada fuente en cola se procesa de manera independiente (sin mezclar contextos). Cuando
            una captura toca una página que ya existe en <span className="font-mono-tabular">/wiki/</span>,
            la app lee su contenido previo en Drive, sintetiza la fusión para evitar duplicados,
            señala posibles contradicciones o matices y te muestra la vista consolidada antes de
            guardar.
          </li>
        </ul>
      </section>

      {/* 04. Three-way decision & Seedbed */}
      <section
        id="doc-seedbed"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Inbox className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <span>04. Decisión en 3 vías y Semillero</span>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('seedbed')}
              className="self-start text-xs font-semibold text-blue-700 hover:underline sm:self-auto dark:text-blue-400"
            >
              Abrir Semillero →
            </button>
          )}
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Taxonomía emergente sin forzar categorías artificiales
        </h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              1. Asignar a ámbito existente
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Cuando la afinidad temática supera el umbral de tu modo de rigor y no hay empate con
              otra categoría.
            </p>
          </div>
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              2. Proponer nuevo ámbito
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Cuando el tema es muy definido pero no encaja en ningún ámbito actual (o inaugura el
              primero en arranque en frío).
            </p>
          </div>
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              3. Incubar en el Semillero
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Cuando un tema es exploratorio o hay empate cercano. Desde el Semillero puedes detectar
              clústeres automáticamente para promover grupos de fuentes afines a un ámbito nuevo.
            </p>
          </div>
        </div>
      </section>

      {/* 05. Wiki Explorer & Knowledge Graph */}
      <section
        id="doc-wiki-graph"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Network className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <span>05. Explorador Wiki, Mapa de conocimiento y Enlaces transversales</span>
          </div>
          {onNavigateTab && (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigateTab('wiki')}
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                Wiki y fuentes →
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('graph')}
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                Mapa de conocimiento →
              </button>
            </div>
          )}
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Lectura limpia, edición en Drive y puentes entre disciplinas
        </h3>
        <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          <p>
            <strong className="text-slate-900 dark:text-slate-100">
              Wiki y fuentes:
            </strong>{' '}
            filtra por ámbito o busca por palabra clave, abre cualquier página Wiki o ficha original,
            sigue sus enlaces internos (<span className="font-mono-tabular">[[wikilinks]]</span>) y
            retroenlaces (<em>backlinks</em>), o edita el Markdown guardando los cambios en Drive
            con confirmación previa.
          </p>
          <p>
            <strong className="text-slate-900 dark:text-slate-100">
              Salud y Lint (auditoría estructural + semántica):
            </strong>{' '}
            dentro de <em>Wiki y fuentes</em> tienes una pestaña dedicada para detectar enlaces rotos{' '}
            <span className="font-mono-tabular">[[wikilink]]</span> (con creación de página puente en
            1 clic), páginas huérfanas, fuentes sin enlace Wiki y títulos casi duplicados, además de
            una auditoría semántica bajo demanda con IA para revisar contradicciones entre páginas.
          </p>
          <p>
            <strong className="text-slate-900 dark:text-slate-100">
              Bitácora cronológica (<span className="font-mono-tabular">log.md</span>):
            </strong>{' '}
            cada ingesta, promoción del Semillero, edición en Wiki, archivado de Q&amp;A o
            reparación de Lint queda registrada en <span className="font-mono-tabular">log.md</span>{' '}
            con filtros por operación dentro del propio Explorador.
          </p>
          <p>
            <strong className="text-slate-900 dark:text-slate-100">
              Qué es un «Enlace transversal» en el Mapa:
            </strong>{' '}
            es una conexión (mostrada como línea discontinua azul) que une dos conceptos o páginas
            pertenecientes a <strong>ámbitos distintos</strong> (por ejemplo, conectar{' '}
            <em>Hardening de Servidor</em> con <em>Automatización</em> si están en categorías
            separadas). Pasa el puntero o toca cualquier elemento de la leyenda del grafo para
            resaltar ámbitos, páginas Wiki, puentes transversales o fuentes.
          </p>
        </div>
      </section>

      {/* 06. QA Consultant & NotebookLM */}
      <section
        id="doc-qa-notebook"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <MessageSquare className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <span>06. Consultor Q&amp;A (Archivar en Wiki) y Puente NotebookLM</span>
          </div>
          {onNavigateTab && (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => onNavigateTab('qa')}
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                Consultor Q&amp;A →
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('notebooklm')}
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                NotebookLM →
              </button>
            </div>
          )}
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Cierra el ciclo archivando síntesis de Q&amp;A y exporta manualmente a Google Docs
        </h3>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <BookOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              Consultor Q&amp;A en 2 etapas + Archivar en Wiki
            </p>
            <p>
              Primero localiza en el índice los documentos más relevantes (incluyendo saltos por{' '}
              <em>wikilinks</em>), luego descarga desde tu Drive únicamente los textos necesarios y
              genera una respuesta con citas clicables. Con <strong>Archivar en Wiki</strong> puedes
              guardar esa síntesis como nueva página en <span className="font-mono-tabular">/wiki</span>{' '}
              o fusionarla conscientemente en una página existente.
            </p>
          </div>
          <div className="min-w-0 space-y-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            <p className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <FileSpreadsheet className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              Puente a NotebookLM (exportación manual en pausa)
            </p>
            <p>
              Por cada ámbito puedes generar manualmente un Google Doc en{' '}
              <span className="font-mono-tabular">/notebooks-export/</span> o copiar enlaces y
              síntesis al portapapeles para importarlos en NotebookLM (las fuentes del Semillero
              quedan excluidas). La automatización bidireccional queda en pausa mientras se consolida
              la Wiki.
            </p>
          </div>
        </div>
      </section>

      {/* 07. Settings & LLM profiles */}
      <section
        id="doc-settings"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Settings className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <span>07. Esquema, rigor y perfiles de modelos IA</span>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('settings')}
              className="self-start text-xs font-semibold text-blue-700 hover:underline sm:self-auto dark:text-blue-400"
            >
              Abrir Esquema y rigor →
            </button>
          )}
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Ajusta el criterio de clasificación y configura respaldos entre modelos
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          En <strong>Esquema y rigor</strong> puedes ajustar el nivel de exigencia (
          <em>Conservador</em>, <em>Equilibrado</em> o <em>Proactivo</em>), la política de enlaces
          transversales, el idioma de salida, el detalle de los resúmenes, exclusiones globales y la
          lista de ámbitos activos. También puedes definir múltiples perfiles de IA (con modelo
          principal, nivel de esfuerzo y modelos de respaldo automático ante fallos o límites de
          cuota).
        </p>
      </section>

      {/* 08. Shortcuts & Privacy */}
      <section
        id="doc-shortcuts"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          <span>08. Atajos útiles y privacidad</span>
        </div>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <Search className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              Paleta de comandos e índice rápido
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Pulsa <span className="font-mono-tabular font-semibold">Ctrl+K</span> (o{' '}
              <span className="font-mono-tabular font-semibold">Cmd+K</span> en Mac) desde cualquier
              pantalla del espacio de trabajo para buscar páginas Wiki, fuentes originales, ámbitos o
              abrir esta guía rápidamente.
            </p>
          </div>
          <div className="min-w-0 border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
              Control de escritura y datos privados
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Cada escritura o eliminación importante en Google Drive muestra un resumen de los
              archivos afectados para tu confirmación explícita. Tus credenciales de Drive nunca se
              guardan de forma persistente en el navegador ni se comparten entre cuentas.
            </p>
          </div>
        </div>
      </section>

      {/* 09. Prior Art & Credits */}
      <section
        id="doc-credits"
        className="border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <BookOpen className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          <span>09. Inspiraciones y créditos (Prior Art)</span>
        </div>
        <h3 className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
          Arquitectura alineada con el patrón LLM Wiki y referentes abiertos
        </h3>
        <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              Andrej Karpathy — LLM Wiki:
            </strong>{' '}
            separación de tres capas entre fuentes crudas inmutables (<span className="font-mono-tabular">/sources</span>),
            wiki compilada y mantenida por IA (<span className="font-mono-tabular">/wiki</span>) y
            esquema/bitácora operativos (<span className="font-mono-tabular">SCHEMA.md</span>,{' '}
            <span className="font-mono-tabular">INDEX.md</span>,{' '}
            <span className="font-mono-tabular">log.md</span>), junto con las operaciones de
            ingesta, consulta y lint.
          </li>
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              GD4AI/obsidian-llm-wiki (Apache 2.0) y Astro-Han/karpathy-llm-wiki (MIT):
            </strong>{' '}
            referencias prácticas sobre lectura previa antes de fusionar páginas, detección de
            contradicciones, auditoría estructural (<span className="font-mono-tabular">Lint</span>)
            y archivo de respuestas Q&amp;A de vuelta en la Wiki.
          </li>
          <li>
            <strong className="text-slate-900 dark:text-slate-100">
              Obsidian y NotebookLM:
            </strong>{' '}
            inspiración para el almacenamiento portátil en Markdown con{' '}
            <span className="font-mono-tabular">[[wikilinks]]</span> y para el exportador manual de
            cuadernos por ámbito.
          </li>
        </ul>
      </section>
    </div>
  );

  if (!standalone) {
    return body;
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-base font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0 dark:text-white">
              Synapse Wiki
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              /
            </span>
            <span className="font-mono-tabular text-xs font-medium text-slate-600 whitespace-nowrap shrink-0 dark:text-slate-400">
              doc
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="inline-flex h-10 items-center gap-1.5 border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {isDarkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{isDarkMode ? 'Modo claro' : 'Modo oscuro'}</span>
              </button>
            )}
            {onExitDoc && (
              <button
                type="button"
                onClick={onExitDoc}
                className="inline-flex h-10 items-center gap-1.5 bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{isAuthenticated ? 'Volver al espacio' : 'Ir a la aplicación'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">{body}</main>
    </div>
  );
}
