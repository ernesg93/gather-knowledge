import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  FolderOpen,
  Layers,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  formatEndpointSpecLabel,
  getActiveLLMProfile,
  getEffectiveLLMProfiles,
  parseApiJson,
  slugifyText,
} from '../services/markdownUtils.ts';
import type {
  DomainCategory,
  LLMProfile,
  LLMProviderChoice,
  ModelEffortLevel,
  ModelEndpointSpec,
  ProviderStatusInfo,
  ProviderTestResult,
  SchemaConfig,
  WorkspaceRef,
} from '../types.ts';

interface SettingsViewProps {
  workspace: WorkspaceRef;
  schemaConfig: SchemaConfig;
  providerStatus: ProviderStatusInfo | null;
  isSavingSchema: boolean;
  onRequestSaveSchema: (nextSchema: SchemaConfig) => void;
  onSwitchWorkspaceDirectory: () => void;
}

const PROVIDER_OPTIONS: Array<{
  value: LLMProviderChoice;
  label: string;
  defaultModel: string;
  needsBaseUrl?: boolean;
}> = [
  { value: 'gemini', label: 'Google Gemini', defaultModel: 'gemini-4-hydrogen' },
  { value: 'openai', label: 'OpenAI', defaultModel: 'gpt-4o-mini' },
  { value: 'anthropic', label: 'Anthropic (Claude)', defaultModel: 'claude-sonnet-4-20250514' },
  {
    value: 'ollama',
    label: 'Local / Ollama',
    defaultModel: 'llama3.2',
    needsBaseUrl: true,
  },
  {
    value: 'openai_compatible',
    label: 'OpenAI-Compatible (LM Studio / vLLM)',
    defaultModel: 'llama3.2',
    needsBaseUrl: true,
  },
];

function getPresetModelsForProvider(provider: LLMProviderChoice): string[] {
  switch (provider) {
    case 'gemini':
      return ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
    case 'openai':
      return ['gpt-4o-mini', 'gpt-4o', 'o4-mini'];
    case 'anthropic':
      return ['claude-sonnet-4-20250514', 'claude-3-5-haiku-latest'];
    case 'ollama':
    case 'openai_compatible':
      return ['llama3.2', 'qwen2.5:14b', 'mistral', 'gemma3'];
  }
}

export function SettingsView({
  workspace,
  schemaConfig,
  providerStatus,
  isSavingSchema,
  onRequestSaveSchema,
  onSwitchWorkspaceDirectory,
}: SettingsViewProps) {
  const [draft, setDraft] = useState<SchemaConfig>(() => {
    const { activeLlmProfileId, llmProfiles } = getEffectiveLLMProfiles(schemaConfig);
    return { ...schemaConfig, activeLlmProfileId, llmProfiles };
  });
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newKeywords, setNewKeywords] = useState('');

  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<ProviderTestResult | null>(null);

  useEffect(() => {
    const { activeLlmProfileId, llmProfiles } = getEffectiveLLMProfiles(schemaConfig);
    setDraft({ ...schemaConfig, activeLlmProfileId, llmProfiles });
  }, [schemaConfig]);

  const { activeLlmProfileId, llmProfiles } = getEffectiveLLMProfiles(draft);
  const activeProfile = getActiveLLMProfile(draft);
  const baseNormalized = React.useMemo(() => {
    const { activeLlmProfileId: id, llmProfiles: profiles } = getEffectiveLLMProfiles(schemaConfig);
    return { ...schemaConfig, activeLlmProfileId: id, llmProfiles: profiles };
  }, [schemaConfig]);
  const hasUnsavedChanges = JSON.stringify(draft) !== JSON.stringify(baseNormalized);

  const updateProfileById = (profileId: string, updater: (p: LLMProfile) => LLMProfile) => {
    setDraft((prev) => {
      const state = getEffectiveLLMProfiles(prev);
      return {
        ...prev,
        activeLlmProfileId: state.activeLlmProfileId,
        llmProfiles: state.llmProfiles.map((p) => (p.id === profileId ? updater(p) : p)),
      };
    });
  };

  const handleSelectProfile = (profileId: string) => {
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      activeLlmProfileId: profileId,
    }));
  };

  const handleAddProfile = () => {
    const newId = `prof_${Date.now().toString().slice(-5)}`;
    const created: LLMProfile = {
      id: newId,
      name: `Perfil ${llmProfiles.length + 1}`,
      description: 'Perfil personalizado de conexión y respaldo.',
      primary: {
        provider: 'gemini',
        model: 'gemini-4-hydrogen',
        effort: 'balanced',
      },
      fallbacks: [
        {
          provider: 'gemini',
          model: 'gemini-3.1-flash-lite',
          effort: 'low',
        },
      ],
    };
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      activeLlmProfileId: newId,
      llmProfiles: [...getEffectiveLLMProfiles(prev).llmProfiles, created],
    }));
  };

  const handleDeleteProfile = (profileId: string) => {
    if (llmProfiles.length <= 1) return;
    const remaining = llmProfiles.filter((p) => p.id !== profileId);
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      activeLlmProfileId:
        activeLlmProfileId === profileId ? remaining[0].id : activeLlmProfileId,
      llmProfiles: remaining,
    }));
  };

  const handleAddFallback = () => {
    const defaultFallback: ModelEndpointSpec =
      activeProfile.primary.provider === 'gemini' &&
      activeProfile.primary.model === 'gemini-4-hydrogen'
        ? { provider: 'gemini', model: 'gemini-3.1-flash-lite', effort: 'low' }
        : { provider: 'gemini', model: 'gemini-4-hydrogen', effort: 'balanced' };

    updateProfileById(activeProfile.id, (p) => ({
      ...p,
      fallbacks: [...p.fallbacks, defaultFallback],
    }));
  };

  const handleMoveFallback = (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= activeProfile.fallbacks.length) return;
    updateProfileById(activeProfile.id, (p) => {
      const next = [...p.fallbacks];
      const temp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = temp;
      return { ...p, fallbacks: next };
    });
  };

  const handleTestEndpoint = async (endpoint: ModelEndpointSpec) => {
    setIsTestingConnection(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/provider-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      });
      const data = await parseApiJson<ProviderTestResult & { error?: string }>(
        res,
        'Error probando el proveedor.'
      );
      if (!res.ok && data.ok === undefined) {
        setTestResult({
          ok: false,
          provider: endpoint.provider,
          model: endpoint.model,
          latencyMs: 0,
          message: data.error || 'Error probando el proveedor.',
        });
        return;
      }
      setTestResult(data);
    } catch (err) {
      setTestResult({
        ok: false,
        provider: endpoint.provider,
        model: endpoint.model,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'No se pudo contactar al servidor.',
      });
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleAddDomain = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const name = newName.trim();
    const id = `dom_${slugifyText(name)}_${Date.now().toString().slice(-4)}`;
    const newDomain: DomainCategory = {
      id,
      name,
      slug: slugifyText(name),
      description: newDesc.trim() || `Fuentes y conceptos sobre ${name}.`,
      keywords: newKeywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      notebookName: `NotebookLM — ${name}`,
      createdAt: new Date().toISOString(),
    };
    setDraft((prev) => ({ ...prev, domains: [...prev.domains, newDomain] }));
    setNewName('');
    setNewDesc('');
    setNewKeywords('');
  };

  const renderEndpointEditor = (
    spec: ModelEndpointSpec,
    onChange: (next: ModelEndpointSpec) => void,
    idPrefix: string
  ) => {
    const providerMeta = PROVIDER_OPTIONS.find((o) => o.value === spec.provider);
    const presets = getPresetModelsForProvider(spec.provider);

    return (
      <div className="grid gap-3 sm:grid-cols-12">
        <div className="min-w-0 sm:col-span-4">
          <label
            htmlFor={`${idPrefix}-provider`}
            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
          >
            Proveedor
          </label>
          <select
            id={`${idPrefix}-provider`}
            value={spec.provider}
            onChange={(e) => {
              const nextProv = e.target.value as LLMProviderChoice;
              const opt = PROVIDER_OPTIONS.find((o) => o.value === nextProv);
              onChange({
                provider: nextProv,
                model: opt?.defaultModel || 'gemini-4-hydrogen',
                baseUrl: opt?.needsBaseUrl ? spec.baseUrl || 'http://localhost:11434/v1' : undefined,
                effort: spec.effort ?? 'balanced',
              });
            }}
            className="mt-1 h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            {PROVIDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className={`min-w-0 ${providerMeta?.needsBaseUrl ? 'sm:col-span-3' : 'sm:col-span-5'}`}>
          <label
            htmlFor={`${idPrefix}-model`}
            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
          >
            Modelo
          </label>
          <input
            id={`${idPrefix}-model`}
            list={`${idPrefix}-model-presets`}
            type="text"
            value={spec.model}
            onChange={(e) => onChange({ ...spec, model: e.target.value })}
            placeholder={providerMeta?.defaultModel}
            className="mt-1 h-9 w-full border border-slate-200 bg-white px-2.5 font-mono-tabular text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <datalist id={`${idPrefix}-model-presets`}>
            {presets.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>

        {providerMeta?.needsBaseUrl && (
          <div className="min-w-0 sm:col-span-3">
            <label
              htmlFor={`${idPrefix}-baseurl`}
              className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
            >
              Endpoint URL
            </label>
            <input
              id={`${idPrefix}-baseurl`}
              type="url"
              value={spec.baseUrl || 'http://localhost:11434/v1'}
              onChange={(e) => onChange({ ...spec, baseUrl: e.target.value })}
              placeholder="http://localhost:11434/v1"
              className="mt-1 h-9 w-full border border-slate-200 bg-white px-2.5 font-mono-tabular text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
        )}

        <div className={`min-w-0 ${providerMeta?.needsBaseUrl ? 'sm:col-span-2' : 'sm:col-span-3'}`}>
          <label
            htmlFor={`${idPrefix}-effort`}
            className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
          >
            Esfuerzo
          </label>
          <select
            id={`${idPrefix}-effort`}
            value={spec.effort ?? 'balanced'}
            onChange={(e) =>
              onChange({ ...spec, effort: e.target.value as ModelEffortLevel })
            }
            className="mt-1 h-9 w-full border border-slate-200 bg-white px-2.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="low">Bajo (Rápido)</option>
            <option value="balanced">Equilibrado</option>
            <option value="high">Alto (Profundo)</option>
          </select>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Workspace & Active Profile Summary */}
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Espacio en Google Drive y Conexión Activa
            </h2>
            <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-400">
              Carpeta activa:{' '}
              <span className="break-all font-mono-tabular font-medium">
                {workspace.parentFolderName}/{workspace.name}
              </span>
              {workspace.hydratedFromExisting ? ' · Hidratado desde bóveda existente' : ''}
            </p>
            <p className="mt-1 break-words font-mono-tabular text-xs text-slate-500 dark:text-slate-400">
              Perfil activo: {activeProfile.name} · Principal:{' '}
              {formatEndpointSpecLabel(activeProfile.primary)} · Respaldos:{' '}
              {activeProfile.fallbacks.length}
            </p>
          </div>
          <button
            type="button"
            onClick={onSwitchWorkspaceDirectory}
            className="inline-flex h-10 w-full items-center justify-center gap-2 border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 sm:w-auto sm:shrink-0 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            <FolderOpen className="h-4 w-4 shrink-0" />
            Cambiar / abrir otra carpeta
          </button>
        </div>
      </section>

      {/* Gentle-Shell Style Profiles & Ordered Failover Section */}
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-950 dark:text-white">
              <Layers className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
              <span>Perfiles de Conexión LLM y Cadena de Respaldo</span>
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Inspirado en <span className="font-mono-tabular">/gentle:profiles</span>: define perfiles nombrados con modelo principal, nivel de esfuerzo y una lista ordenada de respaldo automático ante errores <span className="font-mono-tabular">503</span> o límites de cuota.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
            {hasUnsavedChanges && (
              <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                Cambios pendientes
              </span>
            )}
            <button
              type="button"
              disabled={isSavingSchema}
              onClick={() => onRequestSaveSchema(draft)}
              className="inline-flex h-10 w-full items-center justify-center gap-2 bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 sm:w-auto sm:shrink-0"
            >
              <Save className="h-4 w-4 shrink-0" />
              {isSavingSchema ? 'Guardando...' : 'Guardar configuración en Drive'}
            </button>
          </div>
        </div>

        {/* Server-side credential readiness bar (no API key inputs in UI) */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
          <span className="font-semibold text-slate-800 dark:text-slate-200">
            Credenciales en servidor (Settings &gt; Secrets):
          </span>
          <span className="font-mono-tabular">
            GEMINI_API_KEY: {providerStatus?.hasGeminiKey ? 'Configurada' : 'Pendiente'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            OPENAI_API_KEY: {providerStatus?.hasOpenAIKey ? 'Configurada' : 'Pendiente'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-tabular">
            ANTHROPIC_API_KEY: {providerStatus?.hasAnthropicKey ? 'Configurada' : 'Pendiente'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Local/Ollama: sin clave</span>
        </div>

        {/* Saved Profiles Row */}
        <div className="mt-5 grid gap-4 lg:grid-cols-12">
          <div className="min-w-0 space-y-2 lg:col-span-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Perfiles guardados ({llmProfiles.length})
              </p>
              <button
                type="button"
                onClick={handleAddProfile}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Nuevo perfil
              </button>
            </div>

            <div className="space-y-2">
              {llmProfiles.map((prof) => {
                const isSelected = prof.id === activeProfile.id;
                return (
                  <div
                    key={prof.id}
                    className={`border p-3 transition-colors ${
                      isSelected
                        ? 'border-blue-700 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/20'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectProfile(prof.id)}
                      className="w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-950 dark:text-white">
                          {prof.name}
                        </span>
                        {isSelected && (
                          <span className="font-mono-tabular text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                            Activo
                          </span>
                        )}
                      </div>
                      <p className="mt-1 break-words font-mono-tabular text-[11px] text-slate-600 dark:text-slate-400">
                        {formatEndpointSpecLabel(prof.primary)}
                      </p>
                      <p className="mt-0.5 break-words text-[11px] text-slate-500 dark:text-slate-400">
                        {prof.fallbacks.length > 0
                          ? `Respaldos (${prof.fallbacks.length}): ${prof.fallbacks
                              .map((f) => `${f.provider}/${f.model}`)
                              .join(' → ')}`
                          : 'Sin cadena de respaldo'}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Profile Editor */}
          <div className="min-w-0 space-y-4 border border-slate-200 bg-slate-50/60 p-4 lg:col-span-8 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
              <div className="min-w-0 flex-1">
                <label
                  htmlFor="active-profile-name"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400"
                >
                  Nombre del perfil activo
                </label>
                <input
                  id="active-profile-name"
                  type="text"
                  value={activeProfile.name}
                  onChange={(e) =>
                    updateProfileById(activeProfile.id, (p) => ({
                      ...p,
                      name: e.target.value,
                    }))
                  }
                  className="mt-1 h-9 w-full max-w-md border border-slate-200 bg-white px-2.5 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isTestingConnection}
                  onClick={() => void handleTestEndpoint(activeProfile.primary)}
                  className="inline-flex h-9 items-center gap-1.5 border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Activity className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  {isTestingConnection ? 'Probando...' : 'Probar conexión'}
                </button>
                {llmProfiles.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleDeleteProfile(activeProfile.id)}
                    className="inline-flex h-9 items-center gap-1 border border-slate-200 bg-white px-2.5 text-xs text-red-700 hover:bg-red-50 dark:border-slate-700 dark:bg-slate-900 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Eliminar
                  </button>
                )}
              </div>
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                1. Endpoint principal
              </p>
              {renderEndpointEditor(
                activeProfile.primary,
                (nextPrimary) =>
                  updateProfileById(activeProfile.id, (p) => ({
                    ...p,
                    primary: nextPrimary,
                  })),
                `primary-${activeProfile.id}`
              )}
            </div>

            {testResult && (
              <div
                className={`border px-3.5 py-2.5 text-xs ${
                  testResult.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300'
                }`}
              >
                <p className="font-medium">
                  {testResult.message} ({testResult.latencyMs} ms)
                </p>
                {testResult.discoveredModels && testResult.discoveredModels.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px]">Modelos detectados (clic para usar):</span>
                    {testResult.discoveredModels.slice(0, 8).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          updateProfileById(activeProfile.id, (p) => ({
                            ...p,
                            primary: { ...p.primary, model: m },
                          }))
                        }
                        className="border border-current/30 bg-white/70 px-2 py-0.5 font-mono-tabular text-[11px] hover:bg-white dark:bg-slate-900"
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Ordered Fallback Chain */}
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    2. Cadena de respaldo automático (Failover en orden)
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Si el endpoint principal falla por saturación (503), cuota (429) o caída de red, se probarán estos modelos en orden.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddFallback}
                  className="inline-flex h-8 items-center gap-1 border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Plus className="h-3 w-3" />
                  Añadir respaldo
                </button>
              </div>

              {activeProfile.fallbacks.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                  Sin respaldos configurados para este perfil.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {activeProfile.fallbacks.map((fb, idx) => (
                    <div
                      key={idx}
                      className="border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <span className="font-mono-tabular text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                          Respaldo #{idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveFallback(idx, -1)}
                            aria-label="Subir prioridad"
                            className="flex h-9 w-9 items-center justify-center border border-slate-200 text-slate-500 hover:text-slate-900 disabled:opacity-30 dark:border-slate-700 dark:hover:text-white"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeProfile.fallbacks.length - 1}
                            onClick={() => handleMoveFallback(idx, 1)}
                            aria-label="Bajar prioridad"
                            className="flex h-9 w-9 items-center justify-center border border-slate-200 text-slate-500 hover:text-slate-900 disabled:opacity-30 dark:border-slate-700 dark:hover:text-white"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateProfileById(activeProfile.id, (p) => ({
                                ...p,
                                fallbacks: p.fallbacks.filter((_, i) => i !== idx),
                              }))
                            }
                            aria-label="Quitar respaldo"
                            className="flex h-9 w-9 items-center justify-center border border-slate-200 text-red-600 hover:bg-red-50 hover:text-red-800 dark:border-slate-700 dark:text-red-400 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      {renderEndpointEditor(
                        fb,
                        (nextFb) =>
                          updateProfileById(activeProfile.id, (p) => ({
                            ...p,
                            fallbacks: p.fallbacks.map((item, i) => (i === idx ? nextFb : item)),
                          })),
                        `fb-${activeProfile.id}-${idx}`
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Schema & Taxonomy Configuration */}
      <section className="border border-slate-200 bg-white p-4 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Configuración de Taxonomía, Rigor y Esquema (SCHEMA.md)
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
              Cada ajuste controla cómo la IA evalúa, clasifica y redacta tus archivos en Google Drive.
            </p>
          </div>
          <button
            type="button"
            disabled={isSavingSchema}
            onClick={() => onRequestSaveSchema(draft)}
            className="inline-flex h-10 w-full items-center justify-center gap-2 bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 sm:w-auto sm:shrink-0"
          >
            <Save className="h-4 w-4 shrink-0" />
            {isSavingSchema ? 'Guardando...' : 'Guardar configuración en Drive'}
          </button>
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* Rigor */}
          <div className="min-w-0 border border-slate-200 p-4 dark:border-slate-800">
            <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
              1. Rigor de clasificación y umbral del Semillero
            </label>
            <select
              value={draft.strictness}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  strictness: e.target.value as SchemaConfig['strictness'],
                }))
              }
              className="mt-2 h-10 w-full border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="conservative">Conservador (asignar ≥82 · nuevo si &lt;35)</option>
              <option value="balanced">Equilibrado (asignar ≥72 · nuevo si &lt;42)</option>
              <option value="proactive">Proactivo (asignar ≥60 · nuevo si &lt;50)</option>
            </select>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Implicación: el modo Conservador mantiene los cuadernos de NotebookLM muy puros enviando casos dudosos al Semillero; Proactivo asigna o crea categorías nuevas con menos fricción.
            </p>
          </div>

          {/* Cross-link policy */}
          <div className="min-w-0 border border-slate-200 p-4 dark:border-slate-800">
            <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Política de enlaces Wiki transversales
            </label>
            <select
              value={draft.crossLinkPolicy}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  crossLinkPolicy: e.target.value as SchemaConfig['crossLinkPolicy'],
                }))
              }
              className="mt-2 h-10 w-full border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="broad_discovery">Descubrimiento amplio de puentes entre disciplinas</option>
              <option value="consolidated_only">Solo enlazar conceptos ya consolidados</option>
            </select>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Implicación: define si el compilador busca conexiones conceptuales nuevas entre temas dispares o prioriza mantener un catálogo compacto.
            </p>
          </div>

          {/* AI profile */}
          <div className="min-w-0 border border-slate-200 p-4 dark:border-slate-800">
            <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
              3. Perfil de análisis por defecto
            </label>
            <select
              value={draft.analysisProfile}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  analysisProfile: e.target.value as SchemaConfig['analysisProfile'],
                }))
              }
              className="mt-2 h-10 w-full border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="fast">Rápido (menor latencia y consumo de cuota)</option>
              <option value="deep">Profundo (razonamiento extendido en fuentes densas)</option>
            </select>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Implicación: puedes alternarlo en cada captura; el perfil Profundo dedica más razonamiento para videos largos o PDFs técnicos complejos.
            </p>
          </div>

          {/* Writing & Obsidian format */}
          <div className="min-w-0 border border-slate-200 p-4 dark:border-slate-800">
            <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
              4. Estilo de síntesis y compatibilidad Obsidian
            </label>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={draft.summaryGranularity}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    summaryGranularity: e.target.value as SchemaConfig['summaryGranularity'],
                  }))
                }
                className="h-10 border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="detailed">Detallado (citas/secciones)</option>
                <option value="executive">Ejecutivo breve</option>
              </select>
              <select
                value={draft.outputLanguage}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    outputLanguage: e.target.value as 'es' | 'en',
                  }))
                }
                className="h-10 border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="es">Idioma: Español</option>
                <option value="en">Language: English</option>
              </select>
            </div>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={draft.includeObsidianFrontmatter}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, includeObsidianFrontmatter: e.target.checked }))
                }
                className="h-4 w-4 accent-blue-700"
              />
              Incluir frontmatter YAML estándar para Obsidian en archivos .md
            </label>
          </div>
        </div>

        {/* Global Exclusions */}
        <div className="mt-6 border border-slate-200 p-4 dark:border-slate-800">
          <label className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
            5. Exclusiones globales (regla fija en SCHEMA.md)
          </label>
          <input
            type="text"
            value={draft.globalExclusions}
            onChange={(e) => setDraft((p) => ({ ...p, globalExclusions: e.target.value }))}
            placeholder="Ej.: Evitar patrocinios, autopromoción, introducciones genéricas y noticias sin base técnica"
            className="mt-2 h-10 w-full border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            Implicación: se aplica automáticamente en todas tus capturas futuras sin tener que repetirlo manualmente.
          </p>
        </div>

        {/* Domains CRUD */}
        <div className="mt-6 border-t border-slate-200 pt-6 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            6. Ámbitos activos y cuadernos NotebookLM ({draft.domains.length})
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Implicación: puedes empezar con cero ámbitos (arranque en frío) o predefinir tus áreas principales para mejorar la precisión desde el inicio.
          </p>

          {draft.domains.length > 0 && (
            <div className="mt-4 divide-y divide-slate-200 border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {draft.domains.map((dom) => (
                <div
                  key={dom.id}
                  className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {dom.name}{' '}
                      <span className="font-normal text-xs text-slate-500">
                        · {dom.notebookName}
                      </span>
                    </p>
                    <p className="mt-0.5 break-words text-xs text-slate-600 dark:text-slate-400">
                      {dom.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((p) => ({
                        ...p,
                        domains: p.domains.filter((d) => d.id !== dom.id),
                      }))
                    }
                    className="inline-flex h-9 self-start shrink-0 items-center gap-1 border border-slate-200 px-2.5 text-xs text-red-700 hover:bg-red-50 sm:self-auto dark:border-slate-700 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Quitar
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddDomain} className="mt-4 grid gap-3 sm:grid-cols-12">
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre del ámbito (ej. Agentes IA)"
              className="h-10 min-w-0 w-full border border-slate-200 bg-white px-3 text-sm sm:col-span-3 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Descripción breve de qué incluye..."
              className="h-10 min-w-0 w-full border border-slate-200 bg-white px-3 text-sm sm:col-span-5 dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              value={newKeywords}
              onChange={(e) => setNewKeywords(e.target.value)}
              placeholder="Palabras clave (coma)"
              className="h-10 min-w-0 w-full border border-slate-200 bg-white px-3 text-sm sm:col-span-2 dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="submit"
              disabled={!newName.trim()}
              className="inline-flex h-10 min-w-0 w-full items-center justify-center gap-1.5 bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 sm:col-span-2 dark:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              Añadir ámbito
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
