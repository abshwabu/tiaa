"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  GripVertical,
  LogOut,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { Provider } from "@/lib/db/schema";
import type { AdminProviderSummary, AiProvider, AppSettingsData, SearchMode } from "@/lib/settings";

interface SettingsClientProps {
  adminEmail: string;
  initialSettings: AppSettingsData;
  initialProviders: AdminProviderSummary[];
}

interface ProviderMeta {
  label: string;
  modelPlaceholder: string;
  baseUrlPlaceholder: string;
  showModel: boolean;
  keyOptional?: boolean;
}

const PROVIDER_META: Record<Provider, ProviderMeta> = {
  anthropic: {
    label: "Anthropic (Claude)",
    modelPlaceholder: "e.g. claude-sonnet-4-20250514",
    baseUrlPlaceholder: "https://api.anthropic.com (optional)",
    showModel: true,
  },
  openai: {
    label: "OpenAI",
    modelPlaceholder: "e.g. gpt-4o-mini",
    baseUrlPlaceholder: "https://api.openai.com/v1 (optional)",
    showModel: true,
  },
  gemini: {
    label: "Google Gemini",
    modelPlaceholder: "e.g. gemini-2.5-flash",
    baseUrlPlaceholder: "https://generativelanguage.googleapis.com (optional)",
    showModel: true,
  },
  deepseek: {
    label: "DeepSeek",
    modelPlaceholder: "e.g. deepseek-chat",
    baseUrlPlaceholder: "https://api.deepseek.com/v1 (optional)",
    showModel: true,
  },
  search_tavily: {
    label: "Tavily Search",
    modelPlaceholder: "",
    baseUrlPlaceholder: "https://api.tavily.com (optional)",
    showModel: false,
  },
  search_brave: {
    label: "Brave Search",
    modelPlaceholder: "",
    baseUrlPlaceholder: "https://api.search.brave.com (optional)",
    showModel: false,
  },
  searxng: {
    label: "Self-hosted SearXNG",
    modelPlaceholder: "",
    baseUrlPlaceholder: "https://search.example.com (required)",
    showModel: false,
    keyOptional: true,
  },
};

const AI_PROVIDER_LIST: AiProvider[] = ["anthropic", "openai", "gemini", "deepseek"];
const SEARCH_PROVIDER_LIST: Provider[] = ["search_tavily", "search_brave", "searxng"];

interface ProviderFormState {
  apiKey: string;
  model: string;
  baseUrl: string;
  enabled: boolean;
  saving: boolean;
  testing: boolean;
  deleting: boolean;
  statusMessage: { type: "success" | "error"; text: string } | null;
}

function buildInitialForms(
  providers: AdminProviderSummary[],
  settings: AppSettingsData
): Record<Provider, ProviderFormState> {
  const map = {} as Record<Provider, ProviderFormState>;
  for (const p of providers) {
    map[p.provider] = {
      apiKey: "",
      model: p.model ?? settings.modelByProvider[p.provider] ?? "",
      baseUrl: p.baseUrl ?? "",
      enabled: p.enabled,
      saving: false,
      testing: false,
      deleting: false,
      statusMessage: null,
    };
  }
  return map;
}

export function SettingsClient({
  adminEmail,
  initialSettings,
  initialProviders,
}: SettingsClientProps) {
  const router = useRouter();
  const [settings, setSettings] = useState<AppSettingsData>(initialSettings);
  const [providers, setProviders] = useState<AdminProviderSummary[]>(initialProviders);
  const [forms, setForms] = useState<Record<Provider, ProviderFormState>>(() =>
    buildInitialForms(initialProviders, initialSettings)
  );
  const [draggedProvider, setDraggedProvider] = useState<AiProvider | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  function updateForm(provider: Provider, patch: Partial<ProviderFormState>) {
    setForms((prev) => ({
      ...prev,
      [provider]: { ...prev[provider], ...patch },
    }));
  }

  async function handleSaveProvider(provider: Provider) {
    const form = forms[provider];
    updateForm(provider, { saving: true, statusMessage: null });

    try {
      const res = await fetch("/api/admin/providers", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          apiKey: form.apiKey.trim() || undefined,
          model: form.model.trim() || null,
          baseUrl: form.baseUrl.trim() || null,
          enabled: form.enabled,
        }),
      });

      const data = (await res.json()) as {
        error?: string;
        providers?: AdminProviderSummary[];
      };

      if (!res.ok) {
        updateForm(provider, {
          statusMessage: { type: "error", text: data.error || "Failed to save." },
        });
        return;
      }

      if (data.providers) {
        setProviders(data.providers);
      }

      // Sync free-text model into modelByProvider
      if (PROVIDER_META[provider].showModel) {
        const nextModels = { ...settings.modelByProvider, [provider]: form.model.trim() };
        setSettings((prev) => ({ ...prev, modelByProvider: nextModels }));
        await fetch("/api/admin/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ modelByProvider: nextModels }),
        });
      }

      updateForm(provider, {
        apiKey: "",
        statusMessage: { type: "success", text: "Saved." },
      });
    } catch {
      updateForm(provider, {
        statusMessage: { type: "error", text: "Network error saving credential." },
      });
    } finally {
      updateForm(provider, { saving: false });
    }
  }

  async function handleTestProvider(provider: Provider) {
    const form = forms[provider];
    updateForm(provider, { testing: true, statusMessage: null });

    try {
      const res = await fetch("/api/admin/providers/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          apiKey: form.apiKey.trim() || undefined,
          baseUrl: form.baseUrl.trim() || undefined,
        }),
      });

      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (data.ok) {
        updateForm(provider, {
          statusMessage: { type: "success", text: data.message || "Connection successful." },
        });
      } else {
        updateForm(provider, {
          statusMessage: { type: "error", text: data.error || "Connection test failed." },
        });
      }
    } catch {
      updateForm(provider, {
        statusMessage: { type: "error", text: "Network error testing connection." },
      });
    } finally {
      updateForm(provider, { testing: false });
    }
  }

  async function handleDeleteProvider(provider: Provider) {
    updateForm(provider, { deleting: true, statusMessage: null });

    try {
      const res = await fetch("/api/admin/providers", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      });

      const data = (await res.json()) as {
        error?: string;
        providers?: AdminProviderSummary[];
      };

      if (!res.ok) {
        updateForm(provider, {
          statusMessage: { type: "error", text: data.error || "Failed to remove key." },
        });
        return;
      }

      if (data.providers) {
        setProviders(data.providers);
      }

      updateForm(provider, {
        apiKey: "",
        enabled: false,
        statusMessage: { type: "success", text: "Key removed from database." },
      });
    } catch {
      updateForm(provider, {
        statusMessage: { type: "error", text: "Network error removing key." },
      });
    } finally {
      updateForm(provider, { deleting: false });
    }
  }

  function reorderFallback(fromIndex: number, toIndex: number) {
    if (toIndex < 0 || toIndex >= settings.fallbackOrder.length || fromIndex === toIndex) return;
    const next = [...settings.fallbackOrder];
    const [moved] = next.splice(fromIndex, 1);
    if (!moved) return;
    next.splice(toIndex, 0, moved);
    setSettings((prev) => ({ ...prev, fallbackOrder: next }));
  }

  async function handleSaveSettings() {
    setSavingSettings(true);
    setSettingsNotice(null);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeProvider: settings.activeProvider,
          fallbackOrder: settings.fallbackOrder,
          searchMode: settings.searchMode,
          cacheTtlDays: settings.cacheTtlDays,
          dailyAiCallCap: settings.dailyAiCallCap,
          defaultIncludeWebApps: settings.defaultIncludeWebApps,
        }),
      });

      const data = (await res.json()) as { error?: string; settings?: AppSettingsData };
      if (!res.ok) {
        setSettingsNotice({ type: "error", text: data.error || "Failed to save settings." });
        return;
      }
      if (data.settings) {
        setSettings(data.settings);
      }
      setSettingsNotice({ type: "success", text: "Settings saved." });
    } catch {
      setSettingsNotice({ type: "error", text: "Network error saving settings." });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSignOut() {
    await fetch("/api/admin/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  }

  function renderProviderCard(provider: Provider) {
    const meta = PROVIDER_META[provider];
    const summary = providers.find((p) => p.provider === provider);
    const form = forms[provider];

    return (
      <Card key={provider}>
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <CardTitle className="text-base">{meta.label}</CardTitle>
              {summary?.hasKey && summary.keyHint && (
                <Badge variant="secondary">
                  Saved ({summary.source}): {summary.keyHint}
                </Badge>
              )}
              {!summary?.hasKey && <Badge variant="outline">Not configured</Badge>}
            </div>

            <div className="flex items-center gap-2">
              <Label htmlFor={`enabled-${provider}`} className="text-xs text-muted-foreground">
                Enabled
              </Label>
              <Switch
                id={`enabled-${provider}`}
                checked={form.enabled}
                onCheckedChange={(checked) => updateForm(provider, { enabled: checked })}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`key-${provider}`}>
                API Key {meta.keyOptional ? "(optional)" : ""}
              </Label>
              <Input
                id={`key-${provider}`}
                type="password"
                autoComplete="new-password"
                value={form.apiKey}
                onChange={(e) => updateForm(provider, { apiKey: e.target.value })}
                placeholder={
                  summary?.hasKey && summary.keyHint
                    ? `Leave blank to keep ${summary.keyHint}`
                    : "Enter API key"
                }
              />
            </div>

            {meta.showModel ? (
              <div className="space-y-1.5">
                <Label htmlFor={`model-${provider}`}>Model</Label>
                <Input
                  id={`model-${provider}`}
                  type="text"
                  value={form.model}
                  onChange={(e) => updateForm(provider, { model: e.target.value })}
                  placeholder={meta.modelPlaceholder}
                />
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor={`baseurl-${provider}`}>Base URL</Label>
                <Input
                  id={`baseurl-${provider}`}
                  type="url"
                  value={form.baseUrl}
                  onChange={(e) => updateForm(provider, { baseUrl: e.target.value })}
                  placeholder={meta.baseUrlPlaceholder}
                />
              </div>
            )}
          </div>

          {meta.showModel && (
            <div className="space-y-1.5">
              <Label htmlFor={`baseurl-${provider}`}>Base URL (optional)</Label>
              <Input
                id={`baseurl-${provider}`}
                type="url"
                value={form.baseUrl}
                onChange={(e) => updateForm(provider, { baseUrl: e.target.value })}
                placeholder={meta.baseUrlPlaceholder}
              />
            </div>
          )}

          {form.statusMessage && (
            <div
              className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
                form.statusMessage.type === "success"
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              }`}
            >
              {form.statusMessage.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{form.statusMessage.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => handleSaveProvider(provider)}
              disabled={form.saving || form.testing || form.deleting}
            >
              {form.saving ? "Saving..." : "Save"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleTestProvider(provider)}
              disabled={form.saving || form.testing || form.deleting}
            >
              {form.testing ? "Testing..." : "Test connection"}
            </Button>
            {summary?.source === "db" && (
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto text-destructive hover:text-destructive"
                onClick={() => handleDeleteProvider(provider)}
                disabled={form.saving || form.testing || form.deleting}
              >
                <Trash2 className="h-4 w-4" />
                Remove key
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="min-h-screen bg-muted/20">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
          <div>
            <h1 className="text-lg font-semibold">Admin Settings</h1>
            <p className="text-xs text-muted-foreground">Signed in as {adminEmail}</p>
          </div>
          <Button variant="outline" size="sm" onClick={handleSignOut}>
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-10 px-4 py-8">
        {/* Section 1: AI Providers */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">AI Providers</h2>
            <p className="text-sm text-muted-foreground">
              Configure encrypted API keys, models, active provider, and fallback order.
            </p>
          </div>

          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
            DeepSeek has no built-in web search; choose Tavily, Brave or SearXNG as the search
            source when using it.
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Routing &amp; Fallback Order</CardTitle>
              <CardDescription>
                Select the primary AI provider and drag to reorder fallback priority.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-1.5">
                <Label htmlFor="active-provider">Active Provider</Label>
                <select
                  id="active-provider"
                  value={settings.activeProvider}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      activeProvider: e.target.value as AiProvider,
                    }))
                  }
                  className="flex h-9 w-full max-w-xs rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {AI_PROVIDER_LIST.map((p) => (
                    <option key={p} value={p}>
                      {PROVIDER_META[p].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2">
                <Label>Fallback Order (drag to reorder)</Label>
                <ul className="space-y-2">
                  {settings.fallbackOrder.map((provider, idx) => (
                    <li
                      key={provider}
                      draggable
                      onDragStart={() => setDraggedProvider(provider)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (!draggedProvider) return;
                        const from = settings.fallbackOrder.indexOf(draggedProvider);
                        reorderFallback(from, idx);
                        setDraggedProvider(null);
                      }}
                      className="flex items-center justify-between rounded-md border bg-background px-3 py-2 text-sm shadow-sm"
                    >
                      <div className="flex items-center gap-2.5">
                        <GripVertical className="h-4 w-4 cursor-grab text-muted-foreground" />
                        <span className="font-mono text-xs text-muted-foreground">{idx + 1}.</span>
                        <span className="font-medium">{PROVIDER_META[provider].label}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={`Move ${provider} up`}
                          disabled={idx === 0}
                          onClick={() => reorderFallback(idx, idx - 1)}
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={`Move ${provider} down`}
                          disabled={idx === settings.fallbackOrder.length - 1}
                          onClick={() => reorderFallback(idx, idx + 1)}
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">{AI_PROVIDER_LIST.map(renderProviderCard)}</div>
        </section>

        {/* Section 2: Search */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Search</h2>
            <p className="text-sm text-muted-foreground">
              Choose how web search is performed when discovering apps.
            </p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Search Source</CardTitle>
              <CardDescription>
                Use the AI provider&apos;s native search or a dedicated search backend.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-1.5">
                <Label htmlFor="search-mode">Search Mode</Label>
                <select
                  id="search-mode"
                  value={settings.searchMode}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      searchMode: e.target.value as SearchMode,
                    }))
                  }
                  className="flex h-9 w-full max-w-xs rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="native">Native (AI provider&apos;s built-in search)</option>
                  <option value="tavily">Tavily</option>
                  <option value="brave">Brave Search</option>
                  <option value="searxng">Self-hosted SearXNG</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">{SEARCH_PROVIDER_LIST.map(renderProviderCard)}</div>
        </section>

        {/* Section 3: Limits */}
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold tracking-tight">Limits</h2>
            <p className="text-sm text-muted-foreground">
              Control caching, daily usage caps, and default search behavior.
            </p>
          </div>

          <Card>
            <CardContent className="space-y-5 pt-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cache-ttl">Cache TTL (days)</Label>
                  <Input
                    id="cache-ttl"
                    type="number"
                    min={0}
                    max={365}
                    value={settings.cacheTtlDays}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        cacheTtlDays: Number.parseInt(e.target.value || "0", 10) || 0,
                      }))
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="daily-cap">Daily AI Call Cap</Label>
                  <Input
                    id="daily-cap"
                    type="number"
                    min={0}
                    value={settings.dailyAiCallCap}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        dailyAiCallCap: Number.parseInt(e.target.value || "0", 10) || 0,
                      }))
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-md border px-4 py-3">
                <div>
                  <Label htmlFor="default-web-apps" className="text-sm font-medium">
                    Include Web Apps by default
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Sets the initial state of the web-app toggle on the search page.
                  </p>
                </div>
                <Switch
                  id="default-web-apps"
                  checked={settings.defaultIncludeWebApps}
                  onCheckedChange={(checked) =>
                    setSettings((prev) => ({ ...prev, defaultIncludeWebApps: checked }))
                  }
                />
              </div>

              {settingsNotice && (
                <div
                  className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
                    settingsNotice.type === "success"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : "border-destructive/30 bg-destructive/10 text-destructive"
                  }`}
                >
                  {settingsNotice.type === "success" ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="h-4 w-4 shrink-0" />
                  )}
                  <span>{settingsNotice.text}</span>
                </div>
              )}

              <Button onClick={handleSaveSettings} disabled={savingSettings}>
                {savingSettings ? "Saving settings..." : "Save settings"}
              </Button>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
