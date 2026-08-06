'use client'

import * as React from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Bot, ChevronDown, Loader2, Sparkles } from 'lucide-react'
import { motion } from 'framer-motion'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { NoteCard } from '@/components/mind-vault/note-card'
import { EmptyState } from '@/components/mind-vault/empty-state'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { ListItemNote } from '@/lib/types'
import type { SearchMode } from '@/components/mind-vault/search-bar'

export type SortKey = 'newest' | 'oldest' | 'type' | 'title'

interface NoteListProps {
  mode: SearchMode
  q: string
  type: string
  tag: string | null
  aiQuery: string
  collectionId?: string | null
  onOpen: (note: ListItemNote) => void
  onTagClick?: (tag: string) => void
  onEdit?: (note: ListItemNote) => void
  onDelete?: (note: ListItemNote) => void
  selectionMode?: boolean
  selectedIds?: Set<string>
  onToggleSelect?: (id: string) => void
  totalCount?: number
  sort?: SortKey
}

interface ListResponse {
  notes: ListItemNote[]
  total: number
  hasMore: boolean
}

interface SearchResponse {
  answer: string
  matches: { note: ListItemNote; reason: string }[]
}

function NoteSkeleton() {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <Skeleton className="h-5 w-16 rounded-full" />
        <Skeleton className="h-4 flex-1" />
        <Skeleton className="h-3 w-12" />
      </div>
      <Skeleton className="mt-3 h-3 w-3/4" />
      <Skeleton className="mt-1.5 h-3 w-1/2" />
      <div className="mt-3 flex gap-1">
        <Skeleton className="h-4 w-10 rounded-full" />
        <Skeleton className="h-4 w-12 rounded-full" />
      </div>
    </div>
  )
}

export function NoteList({
  mode,
  q,
  type,
  tag,
  aiQuery,
  collectionId,
  onOpen,
  onTagClick,
  onEdit,
  onDelete,
  selectionMode = false,
  selectedIds,
  onToggleSelect,
  totalCount,
  sort = 'newest',
}: NoteListProps) {
  const { t, lang } = useI18n()
  // ---- Manual list query (paginated via infinite scroll) ----
  const PAGE_SIZE = 20
  const listQuery = useInfiniteQuery<ListResponse>({
    queryKey: ['notes', { q, type, tag, collection: collectionId }],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams()
      if (q) params.set('q', q)
      if (type) params.set('type', type)
      if (tag) params.set('tag', tag)
      if (collectionId) params.set('collection', collectionId)
      params.set('limit', String(PAGE_SIZE))
      params.set('offset', String(pageParam))
      const res = await fetch(`/api/notes?${params.toString()}`, {
        cache: 'no-store',
      })
      if (!res.ok) {
        let msg = 'list.fetchError'
        try {
          const d = await res.json()
          msg = d?.error || d?.message || msg
        } catch {
          /* noop */
        }
        throw new Error(msg)
      }
      return res.json()
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + p.notes.length, 0)
      return lastPage.hasMore ? loaded : undefined
    },
    enabled: mode === 'manual',
  })

  // Auto-load next page when the sentinel enters the viewport.
  const sentinelRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    if (mode !== 'manual') return
    const el = sentinelRef.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && listQuery.hasNextPage && !listQuery.isFetchingNextPage) {
          listQuery.fetchNextPage()
        }
      },
      { rootMargin: '200px' }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [mode, listQuery.hasNextPage, listQuery.isFetchingNextPage, listQuery.fetchNextPage])

  // ---- AI search query ----
  const aiSearchQuery = useQuery<SearchResponse>({
    queryKey: ['notes-search', aiQuery],
    queryFn: async () => {
      const res = await fetch('/api/notes/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: aiQuery, lang }),
        cache: 'no-store',
      })
      if (!res.ok) {
        let msg = 'list.aiFetchError'
        try {
          const d = await res.json()
          msg = d?.error || d?.message || msg
        } catch {
          /* noop */
        }
        throw new Error(msg)
      }
      return res.json()
    },
    enabled: mode === 'ai' && aiQuery.trim().length > 0,
  })

  const listRef = React.useRef<HTMLDivElement>(null)

  // ---- Render: AI mode ----
  if (mode === 'ai') {
    if (!aiQuery.trim()) {
      return (
        <EmptyState variant="ai-empty" />
      )
    }

    if (aiSearchQuery.isPending) {
      return (
        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
            <Bot className="mt-0.5 size-4 shrink-0 animate-pulse text-emerald-500" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-5/6" />
            </div>
          </div>
          <NoteSkeleton />
          <NoteSkeleton />
        </div>
      )
    }

    if (aiSearchQuery.isError) {
      return (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-6 text-sm text-destructive">
          {t('list.aiError', { error: aiSearchQuery.error?.message ?? '' })}
        </div>
      )
    }

    const data = aiSearchQuery.data
    if (!data) return null

    return (
      <div className="space-y-3">
        {data.answer && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4"
          >
            <Sparkles className="mt-0.5 size-4 shrink-0 text-emerald-500" />
            <div className="min-w-0 flex-1">
              <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                {t('list.aiAnswer')}
              </p>
              <p className="text-sm leading-relaxed text-foreground">
                {data.answer}
              </p>
            </div>
          </motion.div>
        )}

        {data.matches.length === 0 ? (
          <EmptyState variant="no-results" />
        ) : (
          <div className="space-y-3">
            {data.matches.map((m, i) => (
              <NoteCard
                key={m.note.id}
                note={m.note}
                index={i}
                reason={m.reason}
                onOpen={onOpen}
                onTagClick={onTagClick}
                onEdit={onEdit}
                onDelete={onDelete}
                selectionMode={selectionMode}
                selected={selectedIds?.has(m.note.id) ?? false}
                onToggleSelect={onToggleSelect}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  // ---- Render: Manual mode ----
  if (listQuery.isPending) {
    return (
      <div className="space-y-3">
        <NoteSkeleton />
        <NoteSkeleton />
        <NoteSkeleton />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-6 text-sm text-destructive">
        {t('list.error', { error: listQuery.error?.message ?? '' })}
      </div>
    )
  }

  // Accumulate all loaded pages.
  const rawNotes = (listQuery.data?.pages ?? []).flatMap((p) => p.notes)
  const total = listQuery.data?.pages?.[0]?.total ?? 0
  const hasMore = listQuery.hasNextPage

  // Client-side sort on the loaded subset. For 'newest' (default) the API
  // already returns newest-first per page, so no re-sort needed.
  const notes = (() => {
    switch (sort) {
      case 'oldest':
        return [...rawNotes].sort(
          (a, b) =>
            new Date(a.createdAt).getTime() -
            new Date(b.createdAt).getTime()
        )
      case 'type':
        return [...rawNotes].sort(
          (a, b) => a.type.localeCompare(b.type) || a.title.localeCompare(b.title)
        )
      case 'title':
        return [...rawNotes].sort((a, b) => a.title.localeCompare(b.title, 'uk'))
      case 'newest':
      default:
        return rawNotes
    }
  })()

  if (notes.length === 0) {
    const variant =
      totalCount && totalCount > 0 ? 'no-results' : 'no-notes'
    return <EmptyState variant={variant} />
  }

  return (
    <div
      ref={listRef}
      className={cn(
        'mv-scroll max-h-[calc(100vh-260px)] space-y-3 overflow-y-auto pr-1'
      )}
    >
      {notes.map((n, i) => (
        <NoteCard
          key={n.id}
          note={n}
          index={i}
          onOpen={onOpen}
          onTagClick={onTagClick}
          onEdit={onEdit}
          onDelete={onDelete}
          selectionMode={selectionMode}
          selected={selectedIds?.has(n.id) ?? false}
          onToggleSelect={onToggleSelect}
        />
      ))}

      {/* Sentinel for IntersectionObserver auto-load + manual "load more" button */}
      <div ref={sentinelRef} className="pt-2" />
      {hasMore && (
        <div className="flex justify-center py-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => listQuery.fetchNextPage()}
            disabled={listQuery.isFetchingNextPage}
            className="gap-1.5 text-xs text-muted-foreground"
          >
            {listQuery.isFetchingNextPage ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                {t('list.loading')}
              </>
            ) : (
              <>
                <ChevronDown className="size-3.5" />
                {t('list.loadMore', { loaded: rawNotes.length, total })}
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  )
}
