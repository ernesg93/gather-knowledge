# Synapse Wiki

Sistema híbrido de gestión de conocimiento personal que combina **captura multimodal**, **taxonomía emergente**, una **Wiki estilo Karpathy almacenada en Google Drive** y un **puente a NotebookLM**.

## ¿Qué es?

Synapse Wiki te permite capturar cualquier tipo de fuente (artículos web, PDFs, documentos `.docx`, imágenes, notas Markdown/texto, videos y playlists de YouTube), analizarla con IA y organizarla automáticamente en una wiki personal en Markdown vivo almacenada en tu propio Google Drive. Además, prepara documentos consolidados por ámbito para importar en NotebookLM y ofrece un consultor de preguntas y respuestas con citas sobre tu base de conocimiento.

## Funcionalidades principales

- **Captura multimodal y por lotes (`CaptureWorkspace`)**: soporta enlaces web, videos y playlists completas de YouTube (con transcripción manual opcional) y archivos locales (`.pdf`, `.md`, `.txt`, `.csv`, `.json`, `.docx`, `.png`, `.jpg`, `.webp`, hasta 18 MB). El servidor extrae metadatos de YouTube y normaliza las fuentes (`RawSource`).
- **Análisis con IA y fusión consciente**: cada fuente se procesa de forma aislada mediante un perfil LLM configurable. Cuando una captura toca una página que ya existe en `/wiki/`, la app lee el Markdown previo desde Google Drive, ejecuta una fusión consciente (`/api/wiki/merge`), detecta redundancias o contradicciones y previsualiza el resultado antes de guardar.
- **Semillero / Taxonomía emergente (`SeedbedView`)**: incuba fuentes sin clasificar o exploratorias y propone clústeres temáticos antes de fijar nuevos ámbitos, permitiendo que la taxonomía emerja de tus datos.
- **Wiki Explorer, Salud/Lint y Bitácora (`WikiExplorerView`)**: navega y edita las páginas conceptuales (`WikiPage`) y fichas (`RawSource`), ejecuta auditorías estructurales (enlaces `[[wikilink]]` rotos con creación de páginas puente en 1 clic, páginas huérfanas, fuentes sin enlace, títulos similares) + auditoría semántica bajo demanda (`/api/wiki/lint`), y consulta la bitácora cronológica `log.md`.
- **Mapa de conocimiento (`KnowledgeGraphView`)**: visualiza relaciones, backlinks y enlaces transversales entre páginas y fuentes según la política configurada (`CrossLinkPolicy`).
- **Consultor Q&A y archivado en Wiki (`QAConsultantView`)**: responde preguntas sobre tu wiki usando búsqueda **BM25** local + saltos 1-hop por wikilinks, y permite **Archivar en Wiki** cualquier síntesis verificada como nueva página o fusión consciente en una página existente.
- **Puente a NotebookLM (`NotebookBridgeView` — exportación manual en pausa)**: genera manualmente un Google Doc por ámbito en `/notebooks-export/` o copia enlaces y síntesis al portapapeles mientras se prioriza la consolidación interna de la Wiki.
- **Esquema y rigor (`SettingsView`) y Guía integrada (`/doc`, `DocumentationView`)**: configura la constitución `SCHEMA.md`, el nivel de rigor del Semillero, idioma de salida (`es`/`en`), exclusiones globales y perfiles LLM con failover.
- **Paleta de comandos (`CommandPalette`) y selector de Vault (`VaultSwitcherModal`)**: búsqueda rápida (`Ctrl+K` / `Cmd+K`) y cambio directo entre múltiples carpetas/bóvedas de tu Google Drive mediante detección automática o Google Picker.

> **Compatibilidad con Obsidian**: las notas usan Markdown estándar, `[[wikilinks]]` y frontmatter YAML opcional. Al espejar la carpeta de Google Drive en tu ordenador (Google Drive for Desktop) o con una app de sincronización en móvil, puedes abrirla como vault de Obsidian (no equivale a Obsidian Sync nativo).

## Stack técnico

| Capa        | Tecnología                                                                 |
| ----------- | -------------------------------------------------------------------------- |
| Frontend    | React 19, TypeScript, Vite 8, Tailwind CSS 4, Motion, lucide-react         |
| Backend     | Express (servidor Node vía `tsx`), integrado con Vite (dev middleware SPA) |
| IA          | `@google/genai` (Gemini) + abstracción multi-proveedor con failover        |
| Auth/Cloud  | Firebase Auth (Google Sign-In), Google Drive API v3, Google Picker         |
| Búsqueda    | BM25 implementado en el cliente (`src/services/bm25.ts`)                   |
| Parsing     | mammoth (lectura de `.docx`)                                               |

### Proveedores de LLM soportados

El servidor expone una capa de abstracción (`server/llmProvider.ts`) que soporta perfiles con failover entre:

- **Gemini** (por defecto, con soporte nativo de YouTube y PDF)
- **OpenAI**
- **Anthropic (Claude)**
- **Ollama / endpoints compatibles con OpenAI** (modelos locales)

Las claves API permanecen **solo del lado del servidor**; el frontend nunca las ve.

## Estructura en Google Drive (Bóveda)

Al conectar una carpeta en Google Drive (por defecto `Synapse-Wiki`), la aplicación crea y mantiene:

```
Synapse-Wiki/
├── SCHEMA.md             # Reglas operativas, perfiles LLM y ámbitos vigentes
├── INDEX.md              # Catálogo legible en Markdown de ámbitos, wiki y fuentes
├── log.md                # Bitácora cronológica de ingestas, ediciones, Q&A y Lint
├── index.json            # Índice estructurado maestro para la app y BM25
├── sources/              # Fichas Markdown de fuentes asignadas (+ copia de adjuntos locales)
│   └── semillero/        # Fuentes en incubación pendientes de clasificar
├── wiki/                 # Páginas conceptuales compiladas en Markdown con [[wikilinks]]
└── notebooks-export/     # Google Docs exportados manualmente por ámbito para NotebookLM
```

## Estructura del proyecto

```
├── server.ts                  # Servidor Express + Vite (punto de entrada)
├── server/
│   ├── llmProvider.ts         # Abstracción multi-proveedor LLM con failover
│   └── youtubeMetadata.ts     # Extracción de metadatos de YouTube/playlists
├── src/
│   ├── App.tsx                # Shell de la aplicación y enrutado de vistas
│   ├── types.ts               # Modelo de dominio compartido (WikiPage, RawSource, etc.)
│   ├── components/            # Vistas: Capture, Seedbed, Wiki, Graph, NotebookLM, Q&A, Settings, Doc…
│   └── services/              # googleDrive, firebaseAuth, bm25, wikiLint, markdownUtils…
├── firebase-applet-config.json
├── metadata.json
└── .env.example
```

## API del servidor

| Método | Ruta                       | Descripción                                              |
| ------ | -------------------------- | -------------------------------------------------------- |
| GET    | `/api/health`              | Estado del servicio                                      |
| GET    | `/api/provider-status`     | Proveedor LLM activo y capacidades                       |
| POST   | `/api/provider-test`       | Prueba de conectividad de un endpoint configurado        |
| POST   | `/api/youtube/metadata`    | Extrae metadatos de video/playlist de YouTube            |
| POST   | `/api/analyze`             | Analiza una fuente cruda y genera borrador wiki          |
| POST   | `/api/wiki/merge`          | Fusión consciente leyendo la página previa + conflictos  |
| POST   | `/api/wiki/lint`           | Auditoría semántica bajo demanda sobre páginas Wiki      |
| POST   | `/api/seedbed/clusters`    | Propone clústeres de dominio para el Semillero           |
| POST   | `/api/qa/ask`              | Pregunta al consultor Q&A con citas BM25 + LLM           |

## Configuración

1. Copia `.env.example` a `.env` y completa:

```bash
GEMINI_API_KEY="tu_clave"       # Requerida (o inyectada por AI Studio)
APP_URL="url_del_servicio"      # Para callbacks OAuth y enlaces propios

# Opcional — proveedores alternativos:
# LLM_PROVIDER="openai" | "anthropic" | "ollama" | "openai_compatible"
# OPENAI_API_KEY / OPENAI_MODEL
# ANTHROPIC_API_KEY / ANTHROPIC_MODEL
# LLM_BASE_URL / LLM_MODEL / LLM_API_KEY
```

2. Configura las credenciales de Firebase/Google OAuth (ver `firebase-applet-config.json`) y autoriza el acceso a Google Drive desde la vista de configuración inicial (`DriveSetupView`).

## Desarrollo

```bash
npm install        # o: bun install
npm run dev        # Levanta Express + Vite (middleware SPA) en el puerto 3000
npm run build      # Build de producción del cliente (Vite)
npm run lint       # Chequeo de tipos (tsc --noEmit)
npm test           # Pruebas del prototipo de captura Android
```

Las pruebas se verificaron con Node.js 26.14.0 y usan el ejecutor de pruebas de Node con soporte para archivos TypeScript. Este comando ejecuta únicamente las pruebas de `pruebas/share-android/tests/`.

Por defecto, el servidor HTTP escucha en todas las interfaces (`0.0.0.0`). Para limitar el servidor y el WebSocket de Vite a la computadora local, usa `HOST=127.0.0.1 npm run dev`. La variable `PORT` permite cambiar el puerto.

## Inspiraciones y créditos (Prior Art)

- **Andrej Karpathy — LLM Wiki**: arquitectura de tres capas (`/sources`, `/wiki`, `SCHEMA.md` / `INDEX.md` / `log.md`) y ciclo operativo de ingesta, consulta y lint.
- **`GD4AI/obsidian-llm-wiki` (Apache 2.0)** y **`Astro-Han/karpathy-llm-wiki` (MIT)**: referencias sobre fusión consciente leyendo páginas previas, detección de contradicciones, lint estructural/semántico y archivado de respuestas Q&A.
- **Obsidian** y **NotebookLM**: formatos portables en Markdown/`[[wikilinks]]` y exportación manual por ámbito.

## Licencia

Uso privado / por determinar.
