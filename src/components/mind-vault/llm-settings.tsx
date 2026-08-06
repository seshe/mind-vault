'use client'

import * as React from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  Check,
  Cpu,
  Globe,
  Loader2,
  Plug,
  Server,
  X,
} from 'lucide-react'
import { toast } from 'sonner'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@/components/ui/toggle-group'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

// ------------------------------------------------------------------
// Types mirror the backend public config (src/lib/llm/types.ts).
// ------------------------------------------------------------------
type ProviderName = 'zai' | 'openai'

interface PublicConfig {
  provider: ProviderName
  openaiBaseUrl: string
  openaiModel: string
  hasOpenaiApiKey: boolean
}

interface ConfigResponse {
  config: PublicConfig
  env: { hasZaiSdk: boolean; noteCount: number }
}

interface TestResult {
  provider: ProviderName
  ok: boolean
  detail: string
}

async function fetchConfig(): Promise<ConfigResponse> {
  const r = await fetch('/api/settings', { cache: 'no-store' })
  if (!r.ok) throw new Error('llm.loadError')
  return r.json()
}

async function saveConfig(patch: Partial<PublicConfig> & { openaiApiKey?: string }): Promise<PublicConfig> {
  const r = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!r.ok) {
    const d = await r.json().catch(() => ({}))
    throw new Error(d?.error || 'llm.saveError')
  }
  return (await r.json()).config
}

async function testConfig(body: Record<string, unknown>): Promise<TestResult> {
  const r = await fetch('/api/settings/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  // Always try to read the JSON body — the test route never returns a bare 500,
  // it returns { ok, detail } even on internal errors. Surface that detail so
  // the user sees WHY the connection failed (DNS, refused, timeout, HTTP error).
  let data: TestResult | null = null
  try {
    data = (await r.json()) as TestResult
  } catch {
    /* not JSON */
  }
  if (data && typeof data.ok === 'boolean') {
    return data
  }
  // Non-JSON or unexpected status — throw the httpError translation key
  // (with params encoded inline) so the caller can translate via t().
  throw new Error(`llm.httpError:${r.status}:${r.statusText}`)
}

// Known local runtimes — preset buttons that fill the URL/model fields.
// The localhost presets work for BOTH native installs AND Docker, because
// docker-compose.yml uses network_mode: host, so localhost inside the
// container == localhost on the host.
const PRESETS: Array<{
  id: string
  labelKey: string
  descKey: string
  baseUrl: string
  model: string
  needsNpu?: boolean
}> = [
  {
    id: 'fastflowlm',
    labelKey: 'llm.preset.ff',
    descKey: 'llm.preset.ffDesc',
    baseUrl: 'http://localhost:52625/v1',
    model: 'llama3.2:1b',
    needsNpu: true,
  },
  {
    id: 'ollama',
    labelKey: 'llm.preset.ollama',
    descKey: 'llm.preset.ollamaDesc',
    baseUrl: 'http://localhost:11434/v1',
    model: 'llama3.2:1b',
  },
  {
    id: 'lmstudio',
    labelKey: 'llm.preset.lmstudio',
    descKey: 'llm.preset.lmstudioDesc',
    baseUrl: 'http://localhost:1234/v1',
    model: 'local-model',
  },
]

interface LlmSettingsProps {
  open: boolean
  onOpenChange: (o: boolean) => void
}

export function LlmSettings({ open, onOpenChange }: LlmSettingsProps) {
  const qc = useQueryClient()
  const { t } = useI18n()
  const cfgQuery = useQuery({
    queryKey: ['llm-config'],
    queryFn: fetchConfig,
    enabled: open,
  })

  // Local form state (hydrated when config loads).
  const [provider, setProvider] = React.useState<ProviderName>('zai')
  const [baseUrl, setBaseUrl] = React.useState('')
  const [model, setModel] = React.useState('')
  const [apiKey, setApiKey] = React.useState('') // empty = "no change"
  const [clearKey, setClearKey] = React.useState(false) // explicit "delete saved key"

  const [testResult, setTestResult] = React.useState<TestResult | null>(null)

  const cfg = cfgQuery.data?.config
  React.useEffect(() => {
    if (cfg) {
      setProvider(cfg.provider)
      setBaseUrl(cfg.openaiBaseUrl)
      setModel(cfg.openaiModel)
      setApiKey('') // never echo the real key back
      setClearKey(false)
      setTestResult(null)
    }
  }, [cfg])

  // Resolve what to send for openaiApiKey:
  //   - clearKey=true        → "__clear"  (backend deletes the saved key)
  //   - apiKey non-empty     → the new key value
  //   - apiKey empty + !clear → "__keep"  (backend keeps the saved key)
  function resolveApiKeyPayload(): string {
    if (clearKey) return '__clear'
    return apiKey || '__keep'
  }

  const saveMut = useMutation({
    mutationFn: () =>
      saveConfig({
        provider,
        openaiBaseUrl: baseUrl,
        openaiModel: model,
        openaiApiKey: resolveApiKeyPayload(),
      }),
    onSuccess: (updated) => {
      toast.success(t('llm.saved'), {
        description: updated.provider === 'zai' ? t('llm.savedZai') : t('llm.savedLocal', { model: updated.openaiModel }),
      })
      qc.invalidateQueries({ queryKey: ['llm-config'] })
      onOpenChange(false)
    },
    onError: (e: Error) => toast.error(t('common.error'), { description: t(e.message) }),
  })

  const testMut = useMutation({
    mutationFn: () =>
      testConfig({
        provider,
        openaiBaseUrl: baseUrl,
        openaiModel: model,
        openaiApiKey: resolveApiKeyPayload(),
      }),
    onSuccess: (r) => {
      setTestResult(r)
      if (r.ok) toast.success(t('llm.testOk'), { description: r.detail })
      else toast.error(t('llm.testFail'), { description: r.detail })
    },
    onError: (e: Error) => {
      // The httpError key carries params encoded as `key:status:statusText`.
      // Decode it here where we have access to t().
      let detail = e.message
      if (detail.startsWith('llm.httpError:')) {
        const [, status, ...rest] = detail.split(':')
        detail = t('llm.httpError', { status, statusText: rest.join(':') })
      } else {
        detail = t(detail)
      }
      setTestResult({ provider, ok: false, detail })
      toast.error(t('llm.testError'), { description: detail })
    },
  })

  const dirty =
    !cfg ||
    cfg.provider !== provider ||
    cfg.openaiBaseUrl !== baseUrl ||
    cfg.openaiModel !== model ||
    apiKey.length > 0 ||
    clearKey

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cpu className="size-4" />
            {t('llm.title')}
          </DialogTitle>
          <DialogDescription>
            {t('llm.desc')}
          </DialogDescription>
        </DialogHeader>

        {cfgQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> {t('list.loading')}
          </div>
        ) : cfgQuery.isError ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-4 text-sm text-destructive">
            {t('llm.loadCurrentError')}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Provider toggle */}
            <div className="flex flex-col gap-2">
              <Label className="text-xs">{t('llm.provider')}</Label>
              <ToggleGroup
                type="single"
                value={provider}
                onValueChange={(v) => {
                  if (v === 'zai' || v === 'openai') setProvider(v)
                  else if (!v) setProvider(provider === 'zai' ? 'openai' : 'zai')
                }}
                className="grid grid-cols-2 gap-2 rounded-md border bg-muted/40 p-1"
              >
                <ToggleGroupItem
                  value="zai"
                  className="flex-col items-start gap-0.5 rounded-sm p-3 text-left data-[state=on]:bg-background data-[state=on]:shadow-sm"
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <Globe className="size-3.5" /> {t('llm.zai')}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{t('llm.zaiDesc')}</span>
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="openai"
                  className="flex-col items-start gap-0.5 rounded-sm p-3 text-left data-[state=on]:bg-background data-[state=on]:shadow-sm"
                >
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <Server className="size-3.5" /> {t('llm.local')}
                  </span>
                  <span className="text-[10px] text-muted-foreground">{t('llm.localDesc')}</span>
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            {provider === 'openai' && (
              <div className="space-y-3 rounded-md border bg-muted/20 p-3">
                {/* Presets */}
                <div className="flex flex-col gap-1.5">
                  <Label className="text-[11px] text-muted-foreground">{t('llm.presets')}</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESETS.map((p) => (
                      <Button
                        key={p.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1.5 px-2 text-[11px]"
                        onClick={() => {
                          setBaseUrl(p.baseUrl)
                          setModel(p.model)
                          setTestResult(null)
                        }}
                      >
                        {p.needsNpu ? <Cpu className="size-3" /> : <Server className="size-3" />}
                        {t(p.labelKey)}
                      </Button>
                    ))}
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {t('llm.presetNote')}
                  </p>
                </div>

                {/* Base URL */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="llm-url" className="text-xs">
                    {t('llm.baseUrl')}
                  </Label>
                  <Input
                    id="llm-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder={t('llm.baseUrlPlaceholder')}
                    className="font-mono text-xs"
                    spellCheck={false}
                    autoComplete="off"
                  />
                </div>

                {/* Model */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="llm-model" className="text-xs">
                    {t('llm.model')}
                  </Label>
                  <Input
                    id="llm-model"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    placeholder={t('llm.modelPlaceholder')}
                    className="font-mono text-xs"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    {t('llm.modelHint')}
                  </p>
                </div>

                {/* API key (optional) */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="llm-key" className="text-xs">
                    {t('llm.apiKey')}
                  </Label>
                  <Input
                    id="llm-key"
                    type="password"
                    value={apiKey}
                    onChange={(e) => {
                      setApiKey(e.target.value)
                      if (e.target.value) setClearKey(false) // typing disables "clear"
                    }}
                    disabled={clearKey}
                    placeholder={
                      clearKey
                        ? t('llm.apiKeyClearing')
                        : cfg?.hasOpenaiApiKey
                          ? t('llm.apiKeySaved')
                          : t('llm.apiKeyPlaceholder')
                    }
                    className="font-mono text-xs"
                    spellCheck={false}
                    autoComplete="off"
                  />
                  {cfg?.hasOpenaiApiKey && (
                    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={clearKey}
                        onChange={(e) => {
                          setClearKey(e.target.checked)
                          if (e.target.checked) setApiKey('')
                        }}
                        className="size-3"
                      />
                      {t('llm.clearKey')}
                    </label>
                  )}
                </div>

                {/* Test button + result */}
                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => testMut.mutate()}
                    disabled={testMut.isPending || !baseUrl}
                    className="w-fit gap-1.5"
                  >
                    {testMut.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Plug className="size-3.5" />
                    )}
                    {t('llm.test')}
                  </Button>
                  {testResult && (
                    <div
                      className={cn(
                        'flex items-start gap-1.5 rounded-md border px-2 py-1.5 text-[11px] leading-snug',
                        testResult.ok
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      )}
                    >
                      {testResult.ok ? <Check className="mt-0.5 size-3 shrink-0" /> : <X className="mt-0.5 size-3 shrink-0" />}
                      <span className="min-w-0 flex-1 break-words">
                        {testResult.detail}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {provider === 'zai' && (
              <div className="rounded-md border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs leading-relaxed text-emerald-700 dark:text-emerald-300">
                <p className="flex items-center gap-1.5 font-medium">
                  <Globe className="size-3.5" /> {t('llm.zaiInfo')}
                </p>
                <p className="mt-1 text-[11px] opacity-90">
                  {t('llm.zaiInfoDesc')}
                </p>
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                {t('select.cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => saveMut.mutate()}
                disabled={saveMut.isPending || !dirty}
                className="gap-1.5"
              >
                {saveMut.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Bot className="size-3.5" />
                )}
                {t('llm.save')}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
