# Synapse Wiki

Sistema híbrido de gestión de conocimiento personal que combina **captura multimodal**, **taxonomía emergente**, una **Wiki estilo Karpathy almacenada en Google Drive** y un **puente a NotebookLM**.

## ¿Qué es?

Synapse Wiki te permite capturar cualquier tipo de fuente (notas, PDFs, videos de YouTube, enlaces), analizarla con IA y organizarla automáticamente en una wiki personal de Markdown living en tu propio Google Drive. Además, sincroniza los conceptos clave con NotebookLM y ofrece un consultor de preguntas y respuestas con citas sobre tu base de conocimiento.

## Funcionalidades principales

- **Captura multimodal (`CaptureWorkspace`)**: sube textos, documentos y URLs de YouTube. El servidor extrae metadatos de YouTube y normaliza las fuentes crudas (`RawSource`).
- **Análisis con IA**: cada fuente se procesa mediante un proveedor LLM configurable para generar resúmenes, entidades, decisiones de triage y borradores de actualización de la wiki (`WikiUpdateDraft`).
- **Seedbed / Taxonomía emergente (`SeedbedView`)**: agrupa fuentes sin clasificar en clústeres de dominio propuestos antes de fijar categorías, permitiendo que la taxonomía emerja de tus datos.
- **Wiki Explorer (`WikiExplorerView`)**: navega por las páginas de la wiki (`WikiPage`) almacenadas como archivos Markdown en carpetas de Google Drive (`WorkspaceRef`).
- **Grafo de conocimiento (`KnowledgeGraphView`)**: visualiza relaciones y cross-links entre páginas según la política configurada (`CrossLinkPolicy`).
- **Puente a NotebookLM (`NotebookBridgeView`)**: sincroniza fuentes seleccionadas con notebooks de NotebookLM con comportamiento configurable (`NotebookSyncBehavior`).
- **Consultor Q&A (`QAConsultantView`)**: responde preguntas sobre tu wiki usando búsqueda **BM25** local (tokenización bilingüe ES/EN con stopwords) como recuperación previa, y genera respuestas citadas (`QAResponse`, `QACitation`).
- **Paleta de comandos (`CommandPalette`)** y **selector de Vault (`VaultSwitcherModal`)** para cambiar entre múltiples cuentas/carpetas raíz de Drive.

## Stack técnico

| Capa        | Tecnología                                                        |
| ----------- | ----------------------------------------------------------------- |
| Frontend    | React 19, TypeScript, Vite 8, Tailwind CSS 4, Motion, lucide-react |
| Backend     | Express (servidor Node vía `tsx`), integrado con Vite SSR dev      |
| IA          | `@google/genai` (Gemini) + abstracción multi-proveedor             |
| Auth/Cloud  | Firebase (autenticación de Google), Google Drive API               |
| Búsqueda    | BM25 implementado en el cliente (`src/services/bm25.ts`)           |
| Parsing     | mammoth (lectura de .docx)                                         |

### Proveedores de LLM soportados

El servidor expone una capa de abstracción (`server/llmProvider.ts`) que soporta perfiles con failover entre:

- **Gemini** (por defecto, con soporte nativo de YouTube y PDF)
- **OpenAI**
- **Anthropic (Claude)**
- **Ollama / endpoints compatibles con OpenAI** (modelos locales)

Las claves API permanecen **solo del lado del servidor**; el frontend nunca las ve.

## Estructura del proyecto

```
├── server.ts                  # Servidor Express + Vite (punto de entrada)
├── server/
│   ├── llmProvider.ts         # Abstracción multi-proveedor LLM con failover
│   └── youtubeMetadata.ts     # Extracción de metadatos de YouTube/playlists
├── src/
│   ├── App.tsx                # Shell de la aplicación y enrutado de vistas
│   ├── types.ts               # Modelo de dominio compartido (WikiPage, RawSource, etc.)
│   ├── components/            # Vistas: Capture, Seedbed, Wiki, Graph, NotebookLM, Q&A…
│   └── services/              # googleDrive, firebaseAuth, bm25, markdownUtils…
├── firebase-applet-config.json
├── metadata.json
└── .env.example
```

## API del servidor

| Método | Ruta                       | Descripción                                        |
| ------ | -------------------------- | -------------------------------------------------- |
| GET    | `/api/health`              | Estado del servicio                                |
| GET    | `/api/provider-status`     | Proveedor LLM activo y capacidades                 |
| POST   | `/api/provider-test`       | Prueba de conectividad de un endpoint configurado  |
| POST   | `/api/youtube/metadata`    | Extrae metadatos de video/playlist de YouTube      |
| POST   | `/api/analyze`             | Analiza una fuente cruda y genera borrador wiki    |
| POST   | `/api/seedbed/clusters`    | Propone clústeres de dominio para el seedbed       |
| POST   | `/api/qa/ask`              | Pregunta al consultor Q&A con citas BM25 + LLM     |

## Configuración

1. Copia `.env.example` a `.env` y completa:

```bash
GEMINI_API_KEY="tu_clave"       # Requerida (o inyectada por AI Studio)
APP_URL="url_del_servicio"      # Para callbacks OAuth y enlaces propios

# Opcional — proveedores alternativos:
# LLM_PROVIDER="openai" | "anthropic" | "ollama" | "openai_compatible"
# OPENAI_API_KEY / ANTHROPIC_API_KEY / LLM_BASE_URL + LLM_MODEL
```

2. Configura las credenciales de Firebase/Google OAuth (ver `firebase-applet-config.json`) y autoriza el acceso a Google Drive desde la vista de configuración inicial (`DriveSetupView`).

## Desarrollo

```bash
npm install        # o: bun install
npm run dev        # Levanta Express + Vite (dev SSR) en el puerto 3000
npm run build      # Build de producción del cliente (Vite)
npm run lint       # Chequeo de tipos (tsc --noEmit)
```

## Licencia

Uso privado / por determinar.
