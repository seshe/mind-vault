'use client'

import * as React from 'react'
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { Globe, ListChecks, Lock, Server, ShieldCheck, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

import { ThemeToggle } from '@/components/mind-vault/theme-toggle'
import { LanguageSwitcher } from '@/components/mind-vault/language-switcher'
import { useI18n } from '@/lib/i18n'
import { QuickCapture } from '@/components/mind-vault/quick-capture'
import {
  SearchBar,
  type SearchMode,
} from '@/components/mind-vault/search-bar'
import { NoteList } from '@/components/mind-vault/note-list'
import { NoteDialog } from '@/components/mind-vault/note-dialog'
import { LlmSettings } from '@/components/mind-vault/llm-settings'
import { BackupMenu } from '@/components/mind-vault/backup-menu'
import { CollectionBar } from '@/components/mind-vault/collection-bar'

import type { SortKey } from '@/lib/note-query'
import type { ListItemNote } from '@/lib/types'

function PageInner() {
  const qc = useQueryClient()
  const { t } = useI18n()
  // ---- search state ----
  const [mode, setMode] = React.useState<SearchMode>('manual')
  const [q, setQ] = React.useState('')
  const [type, setType] = React.useState('')
  const [tag, setTag] = React.useState<string | null>(null)
  const [aiQuery, setAiQuery] = React.useState('')
  const [sort, setSort] = React.useState<SortKey>('newest')
  const [activeCollection, setActiveCollection] = React.useState<string | null>(null)

  // ---- dialog state ----
  const [openId, setOpenId] = React.useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = React.useState(false)
  const [dialogInitialTab, setDialogInitialTab] = React.useState<'view' | 'edit'>('view')
  const [llmOpen, setLlmOpen] = React.useState(false)

  // ---- selection / bulk-delete state ----
  const [selectionMode, setSelectionMode] = React.useState(false)
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set())
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false)
  const [bulkDeleting, setBulkDeleting] = React.useState(false)

  // Ref to the search input so the global `/` shortcut can focus it.
  const searchInputRef = React.useRef<HTMLInputElement | null>(null)

  // ---- LLM provider config (drives the header status button) ----
  const llmQuery = useQuery<{ config: { provider: 'zai' | 'openai'; openaiModel: string } }>({
    queryKey: ['llm-config'],
    queryFn: async () => {
      const res = await fetch('/api/settings', { cache: 'no-store' })
      if (!res.ok) throw new Error('failed')
      return res.json()
    },
    staleTime: 10_000,
  })
  const llmProvider = llmQuery.data?.config.provider ?? 'openai'
  const llmModel = llmQuery.data?.config.openaiModel ?? ''

  // ---- all-notes count: drives the footer note count + the "Вибрати"
  //      button's enabled state (disabled when total === 0). Uses a SEPARATE
  //      queryKey from NoteList's useInfiniteQuery to avoid cache-shape
  //      conflicts (infinite queries store {pages, pageParams}, not {notes}).
  const countQuery = useQuery<{ total: number }>({
    queryKey: ['notes', 'count'],
    queryFn: async () => {
      // Fetch just the first page — the API returns `total` (the real count
      // across all pages, not just this page's 20 items).
      const res = await fetch('/api/notes?limit=1', { cache: 'no-store' })
      if (!res.ok) throw new Error(t('list.fetchError'))
      const data = await res.json()
      return { total: data.total ?? 0 }
    },
  })

  const total = countQuery.data?.total ?? 0

  // AI search fires ONLY on explicit submit (Enter key or "Пошук" button) —
  // NOT on every keystroke. This avoids slow LLM calls during typing.
  // Manual search is instant (fires on every keystroke via useInfiniteQuery's
  // queryKey dependency on `q`).

  // Global keyboard shortcut: `/` focuses the search input (like GitHub/Slack).
  // Ignored when the user is already typing in an input/textarea, or when a
  // dialog is open (Radix Dialog traps focus already, but be defensive).
  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/') return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return
      e.preventDefault()
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function handleOpen(note: ListItemNote) {
    setOpenId(note.id)
    setDialogInitialTab('view')
    setDialogOpen(true)
  }

  function handleEdit(note: ListItemNote) {
    setOpenId(note.id)
    setDialogInitialTab('edit')
    setDialogOpen(true)
  }

  function handleSearchSubmit() {
    if (mode !== 'ai') return
    // Submitting the same query again repeats the search, e.g. after an error.
    if (q === aiQuery) qc.invalidateQueries({ queryKey: ['notes-search'] })
    else setAiQuery(q)
  }

  // ---- selection handlers ----
  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function exitSelectionMode() {
    setSelectionMode(false)
    setSelectedIds(new Set())
  }

  async function handleBulkDelete() {
    setBulkDeleting(true)
    const ids = Array.from(selectedIds)
    let ok = 0
    let fail = 0
    for (const id of ids) {
      try {
        const res = await fetch(`/api/notes/${encodeURIComponent(id)}`, { method: 'DELETE' })
        if (res.ok) ok++
        else fail++
      } catch {
        fail++
      }
    }
    setBulkDeleting(false)
    setBulkDeleteOpen(false)
    qc.invalidateQueries({ queryKey: ['notes'] })
    qc.invalidateQueries({ queryKey: ['notes-search'] })
    qc.invalidateQueries({ queryKey: ['tags'] })
    qc.invalidateQueries({ queryKey: ['collections'] })
    exitSelectionMode()
    if (fail === 0) {
      toast.success(t('delete.deletedCount', { count: ok }))
    } else {
      toast.error(t('delete.partialCount', { ok, fail }))
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex w-full max-w-[1600px] items-center gap-3 px-4 py-3 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="text-2xl leading-none"
              role="img"
              aria-label={t('app.logoAria')}
            >
              🧠
            </span>
            <div className="leading-tight">
              <h1 className="truncate text-sm font-semibold sm:text-base">
                {t('app.title')}
              </h1>
              <p className="hidden text-[10px] text-muted-foreground sm:block">
                {t('app.subtitle')}
              </p>
            </div>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge
                  variant="outline"
                  tabIndex={0}
                  className="cursor-help gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                >
                  <Lock className="size-3" />
                  <span className="hidden sm:inline">{t('app.secretsBadge.full')}</span>
                  <span className="sm:hidden">{t('app.secretsBadge.short')}</span>
                </Badge>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                {t('app.secretsTooltip')}
              </TooltipContent>
            </Tooltip>

            {/* LLM provider indicator — click to open settings */}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setLlmOpen(true)}
                  aria-label={t('app.llmSettings')}
                  className={cn(
                    'h-8 gap-1.5 px-2 text-[11px] font-medium',
                    llmProvider === 'zai'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                  )}
                >
                  {llmProvider === 'zai' ? (
                    <Globe className="size-3" />
                  ) : (
                    <Server className="size-3" />
                  )}
                  <span className="hidden sm:inline">
                    {llmProvider === 'zai' ? t('app.providerLabel.zai') : llmModel || t('app.providerLabel.local')}
                  </span>
                  <span className="sm:hidden">
                    {llmProvider === 'zai' ? t('app.providerLabel.zaiShort') : t('app.providerLabel.localShort')}
                  </span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                {llmProvider === 'zai'
                  ? t('app.providerTooltip.zai')
                  : t('app.providerTooltip.local', { model: llmModel })}
              </TooltipContent>
            </Tooltip>

            <ThemeToggle />
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      {/* Main */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 lg:px-8">
        <div className="grid gap-6 lg:grid-cols-[minmax(340px,400px)_1fr] xl:gap-8">
          {/* Left column: capture */}
          <section aria-label={t('section.captureAria')} className="min-w-0 space-y-4">
            <QuickCapture />
          </section>

          {/* Right column: search + list */}
          <section aria-label={t('section.notesAria')} className="min-w-0 space-y-4">
            {/* Collection tabs — horizontal scrollable row of folders */}
            <CollectionBar
              activeCollectionId={activeCollection}
              onSelect={setActiveCollection}
            />

            <SearchBar
              mode={mode}
              setMode={setMode}
              q={q}
              setQ={setQ}
              type={type}
              setType={setType}
              tag={tag}
              setTag={setTag}
              onSearchSubmit={handleSearchSubmit}
              sort={sort}
              setSort={setSort}
              searchInputRef={searchInputRef}
            />

            {/* Selection-mode toggle + bulk action bar */}
            {!selectionMode ? (
              <div className="flex items-center justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectionMode(true)}
                  disabled={total === 0}
                  className="h-7 gap-1.5 px-2 text-[11px] text-muted-foreground"
                >
                  <ListChecks className="size-3.5" />
                  {t('select.select')}
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2">
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {t('select.selected', { count: selectedIds.size })}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={selectedIds.size === 0}
                    onClick={() => setBulkDeleteOpen(true)}
                    className="h-7 gap-1.5 text-[11px]"
                  >
                    <Trash2 className="size-3.5" />
                    {t('select.deleteCount', { count: selectedIds.size })}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={exitSelectionMode}
                    className="h-7 gap-1.5 text-[11px]"
                  >
                    <X className="size-3.5" />
                    {t('select.cancel')}
                  </Button>
                </div>
              </div>
            )}

            <NoteList
              mode={mode}
              q={q}
              type={type}
              tag={tag}
              aiQuery={aiQuery}
              collectionId={activeCollection}
              onOpen={handleOpen}
              onTagClick={(t) => setTag(t)}
              onEdit={handleEdit}
              onDelete={(note) => {
                setSelectedIds(new Set([note.id]))
                setBulkDeleteOpen(true)
                // Use single-delete path: exit selection mode after.
                setSelectionMode(false)
              }}
              selectionMode={selectionMode}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelect}
              totalCount={total}
              sort={sort}
            />
          </section>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t bg-background">
        <div className="mx-auto flex w-full max-w-[1600px] flex-col items-start gap-1 px-4 py-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between lg:px-8">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-3.5 shrink-0 text-emerald-500" />
            <span>
              {t('footer.security')}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span>
              {t('footer.total')}{' '}
              <strong className="text-foreground">
                {countQuery.isLoading ? '…' : total}
              </strong>
            </span>
            <BackupMenu />
          </div>
        </div>
      </footer>

      {/* Detail / edit dialog */}
      <NoteDialog
        noteId={openId}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialTab={dialogInitialTab}
      />

      {/* Bulk-delete confirmation (also used for single card delete) */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selectedIds.size > 1
                ? t('delete.titlePlural', { count: selectedIds.size })
                : t('delete.title')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selectedIds.size > 1
                ? t('delete.descPlural')
                : t('delete.desc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleting}>{t('delete.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleBulkDelete()
              }}
              disabled={bulkDeleting}
              className="gap-1.5 bg-destructive text-white hover:bg-destructive/90"
            >
              {bulkDeleting ? (
                <>
                  <span className="size-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  {t('delete.deleting')}
                </>
              ) : (
                <>
                  <Trash2 className="size-3.5" />
                  {t('delete.confirm')}
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* LLM provider settings */}
      <LlmSettings open={llmOpen} onOpenChange={setLlmOpen} />
    </div>
  )
}

export default function Home() {
  const [qc] = React.useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      })
  )

  return (
    <QueryClientProvider client={qc}>
      <PageInner />
    </QueryClientProvider>
  )
}
