'use client'

import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronsUpDown, Hash, Search, Tag as TagIcon, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

interface TagCount {
  tag: string
  count: number
}

interface TagFilterProps {
  /** Active selected tag (null = no filter). */
  value: string | null
  onChange: (tag: string | null) => void
}

async function fetchTags(): Promise<TagCount[]> {
  const r = await fetch('/api/tags', { cache: 'no-store' })
  if (!r.ok) throw new Error('tagFilter.fetchError')
  return (await r.json()).tags as TagCount[]
}

export function TagFilter({ value, onChange }: TagFilterProps) {
  const { t } = useI18n()
  const [open, setOpen] = React.useState(false)
  const [search, setSearch] = React.useState('')

  const tagsQuery = useQuery({
    queryKey: ['tags'],
    queryFn: fetchTags,
    staleTime: 30_000,
  })

  const allTags = tagsQuery.data ?? []

  // Filter by search (case-insensitive, substring).
  const filtered = React.useMemo(() => {
    if (!search.trim()) return allTags
    const q = search.toLowerCase()
    return allTags.filter((t) => t.tag.toLowerCase().includes(q))
  }, [allTags, search])

  function selectTag(tag: string) {
    // Single-select: clicking the active tag deselects it.
    onChange(value === tag ? null : tag)
    setOpen(false)
  }

  return (
    <div className="flex items-center gap-1.5">
      {/* Active filter chip (removable) */}
      {value && (
        <Badge
          variant="outline"
          role="button"
          tabIndex={0}
          onClick={() => onChange(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onChange(null)
            }
          }}
          className="shrink-0 cursor-pointer gap-1 border-emerald-500/40 bg-emerald-500/15 text-[11px] text-emerald-700 dark:text-emerald-300"
          title={t('tagFilter.resetFilter')}
        >
          <X className="size-2.5" />
          #{value}
        </Badge>
      )}

      {/* Popover trigger */}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="h-7 gap-1.5 px-2 text-[11px] text-muted-foreground"
          >
            <TagIcon className="size-3.5" />
            <span className="hidden sm:inline">{t('search.tags')}</span>
            <ChevronsUpDown className="size-3 opacity-60" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start">
          {/* Search input */}
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('search.tagSearch')}
              className="h-7 border-0 px-0 text-xs shadow-none focus-visible:ring-0"
              autoFocus
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="shrink-0 text-muted-foreground hover:text-foreground"
                aria-label={t('search.tagClear')}
              >
                <X className="size-3" />
              </button>
            )}
          </div>

          {/* Tag list */}
          <div className="mv-scroll max-h-[280px] overflow-y-auto p-1">
            {tagsQuery.isLoading ? (
              <div className="px-3 py-6 text-center text-[11px] text-muted-foreground">
                {t('list.loading')}
              </div>
            ) : tagsQuery.isError ? (
              <div className="px-3 py-6 text-center text-[11px] text-destructive">
                {t('tagFilter.loadError')}
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-3 py-6 text-center text-[11px] text-muted-foreground">
                {allTags.length === 0
                  ? t('search.tagEmpty')
                  : t('search.tagNoMatch')}
              </div>
            ) : (
              filtered.map(({ tag, count }) => {
                const active = value === tag
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => selectTag(tag)}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent',
                      active && 'bg-emerald-500/10'
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-4 shrink-0 items-center justify-center rounded-sm border',
                        active
                          ? 'border-emerald-500 bg-emerald-500 text-white'
                          : 'border-muted-foreground/30'
                      )}
                    >
                      {active && <Check className="size-3" />}
                    </span>
                    <Hash className="size-3 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{tag}</span>
                    <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                      {count}
                    </span>
                  </button>
                )
              })
            )}
          </div>

          {/* Footer */}
          {allTags.length > 0 && (
            <div className="border-t px-3 py-1.5 text-[10px] text-muted-foreground">
              {t('search.tagCount', { count: allTags.length })}
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
