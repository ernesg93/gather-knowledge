import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  createLLMProvider,
  executeWithProfileFailover,
  resolveActiveProfileFromInput,
  testEndpointConnection,
  type QADocumentInput,
} from './server/llmProvider.ts';
import { processYouTubeMetadata } from './server/youtubeMetadata.ts';
import type {
  AnalyzeRequest,
  LLMPreferences,
  LLMProfile,
  ModelEndpointSpec,
  RawSource,
  SchemaConfig,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveApiErrorStatus(message: string): number {
  const lower = message.toLowerCase();
  // Never emit 403/502/503/504 from Express API routes because the preview nginx proxy
  // sets `proxy_intercept_errors on` and replaces them with HTML (forbidden.html / warmup.html).
  if (lower.includes('tiempo de espera') || lower.includes('etimedout') || message.includes('Falta configurar')) {
    return 424;
  }
  if (
    message.includes('RESOURCE_EXHAUSTED') ||
    message.includes('503') ||
    message.includes('UNAVAILABLE') ||
    lower.includes('alta demanda')
  ) {
    return 429;
  }
  if (message.includes('NOT_FOUND')) return 404;
  if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) return 401;
  return 500;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';

  app.use(express.json({ limit: '25mb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'synapse-wiki' });
  });

  app.get('/api/provider-status', (_req, res) => {
    try {
      res.json(createLLMProvider().getStatus());
    } catch {
      res.json({
        provider: 'gemini',
        fastModel: 'gemini-4-hydrogen (Rápido)',
        deepModel: 'gemini-4-hydrogen (Pensamiento Profundo)',
        supportsNativeYouTube: true,
        supportsNativePdf: true,
        hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
        hasOpenAIKey: Boolean(process.env.OPENAI_API_KEY || process.env.LLM_API_KEY),
        hasAnthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
        defaultOllamaUrl: process.env.LLM_BASE_URL || 'http://localhost:11434/v1',
        defaultOllamaModel: process.env.LLM_MODEL || 'llama3.2',
      });
    }
  });

  app.post('/api/provider-test', async (req, res) => {
    try {
      const { endpoint } = req.body as { endpoint?: ModelEndpointSpec };
      if (!endpoint || !endpoint.provider) {
        res.status(400).json({ error: 'Especificación de endpoint inválida.' });
        return;
      }
      const result = await testEndpointConnection(endpoint);
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error probando el proveedor.';
      res.status(500).json({ ok: false, message });
    }
  });

  app.post('/api/youtube/metadata', async (req, res) => {
    try {
      const { url, mode } = req.body as {
        url?: unknown;
        mode?: unknown;
      };
      if (typeof url !== 'string' || !url.trim() || url.trim().length > 2048) {
        res.status(400).json({
          valid: false,
          error: 'Proporciona una URL de YouTube válida (máx. 2048 caracteres).',
        });
        return;
      }

      const safeMode =
        mode === 'video_only' || mode === 'playlist' || mode === 'auto' ? mode : 'auto';
      const result = await processYouTubeMetadata(url.trim(), safeMode);
      res.json(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Error procesando los metadatos del enlace de YouTube.';
      res.status(500).json({ valid: false, error: message });
    }
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const body = req.body as AnalyzeRequest;
      if (!body || !body.schemaConfig) {
        res.status(400).json({ error: 'Solicitud incompleta: falta schemaConfig.' });
        return;
      }
      if (body.inputType === 'url' && !body.url?.trim()) {
        res.status(400).json({ error: 'Debes proporcionar una URL válida.' });
        return;
      }
      if (body.inputType === 'file' && !body.file?.fileName) {
        res.status(400).json({ error: 'Debes adjuntar un archivo válido.' });
        return;
      }

      const profile = resolveActiveProfileFromInput({ schemaConfig: body.schemaConfig });
      const { data: result, failoverTrace } = await executeWithProfileFailover(
        profile,
        (provider) => provider.analyzeResource(body)
      );
      if (failoverTrace) {
        result.providerUsed = `${result.providerUsed} · ${failoverTrace}`;
      }
      res.json(result);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error analizando el recurso.';
      res.status(resolveApiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/seedbed/clusters', async (req, res) => {
    try {
      const { seedbedSources, schemaConfig } = req.body as {
        seedbedSources: RawSource[];
        schemaConfig: SchemaConfig;
      };
      if (!Array.isArray(seedbedSources) || !schemaConfig) {
        res.status(400).json({ error: 'Faltan datos del Semillero para detectar clústeres.' });
        return;
      }
      const profile = resolveActiveProfileFromInput({ schemaConfig });
      const { data: clusters } = await executeWithProfileFailover(profile, (provider) =>
        provider.detectSeedbedClusters(seedbedSources, schemaConfig)
      );
      res.json({ clusters });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error detectando clústeres.';
      res.status(resolveApiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/qa/ask', async (req, res) => {
    try {
      const { question, documents, language, activeProfile, llmPreferences } = req.body as {
        question: string;
        documents: QADocumentInput[];
        language?: 'es' | 'en';
        activeProfile?: LLMProfile;
        llmPreferences?: LLMPreferences;
      };
      if (!question?.trim()) {
        res.status(400).json({ error: 'Escribe una pregunta para consultar la Wiki.' });
        return;
      }
      const profile = resolveActiveProfileFromInput({
        profile: activeProfile,
        llmPreferences,
      });
      const { data: answer, failoverTrace } = await executeWithProfileFailover(
        profile,
        (provider) =>
          provider.answerWikiQuestion(
            question.trim(),
            Array.isArray(documents) ? documents : [],
            language === 'en' ? 'en' : 'es'
          )
      );
      if (failoverTrace) {
        answer.providerUsed = `${answer.providerUsed} · ${failoverTrace}`;
      }
      res.json(answer);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error procesando la consulta Q&A.';
      res.status(resolveApiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/wiki/merge', async (req, res) => {
    try {
      const body = req.body as import('./src/types.ts').WikiMergeRequest;
      if (!body || !body.targetTitle || !body.existingMarkdown || !body.schemaConfig) {
        res.status(400).json({
          error: 'Solicitud incompleta para fusión consciente de página Wiki.',
        });
        return;
      }
      const profile = resolveActiveProfileFromInput({ schemaConfig: body.schemaConfig });
      const { data: merged, failoverTrace } = await executeWithProfileFailover(
        profile,
        (provider) => provider.mergeWikiPage(body)
      );
      if (failoverTrace) {
        merged.providerUsed = `${merged.providerUsed} · ${failoverTrace}`;
      }
      res.json(merged);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error sintetizando la página Wiki.';
      res.status(resolveApiErrorStatus(message)).json({ error: message });
    }
  });

  app.post('/api/wiki/lint', async (req, res) => {
    try {
      const { pages, language, activeProfile, llmPreferences } = req.body as {
        pages?: import('./src/types.ts').SemanticLintPageInput[];
        language?: 'es' | 'en';
        activeProfile?: LLMProfile;
        llmPreferences?: LLMPreferences;
      };
      if (!Array.isArray(pages) || pages.length === 0) {
        res.status(400).json({ error: 'Selecciona al menos una página Wiki para auditar.' });
        return;
      }
      const profile = resolveActiveProfileFromInput({
        profile: activeProfile,
        llmPreferences,
      });
      const { data: audit, failoverTrace } = await executeWithProfileFailover(
        profile,
        (provider) => provider.auditWikiSemantics(pages, language === 'en' ? 'en' : 'es')
      );
      if (failoverTrace) {
        audit.providerUsed = `${audit.providerUsed} · ${failoverTrace}`;
      }
      res.json(audit);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error ejecutando la auditoría semántica.';
      res.status(resolveApiErrorStatus(message)).json({ error: message });
    }
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Ruta de API no encontrada.' });
  });

  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (req.path.startsWith('/api/')) {
        const message = err instanceof Error ? err.message : 'Error interno del servidor.';
        res.status(500).json({ error: message });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, host, () => {
    console.log(`Synapse Wiki server listening on http://${host.includes(':') ? `[${host}]` : host}:${port}`);
  });
}

startServer();
