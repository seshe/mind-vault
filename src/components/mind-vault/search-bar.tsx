'use client'

import * as React from 'react'
import { Bot, Filter, Search, Sparkles, X, ArrowRight } from 'lucide-react'
import { motion } from 'framer-motion'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import {
  PUBLIC_TYPE_OPTIONS,
  SENSITIVE_TYPE_OPTIONS,
} from '@/components/mind-vault/type-badge'
import { TagFilter } from '@/components/mind-vault/tag-filter'
import { useI18n } from '@/lib/i18n'
import type { SortKey } from '@/components/mind-vault/note-list'

export type SearchMode = 'ai' | 'manual'

interface SearchBarProps {
  mode: SearchMode
  setMode: (m: SearchMode) => void
  q: string
  setQ: (s: string) => void
  type: string
  setType: (s: string) => void
  tag: string | null
  setTag: (s: string | null) => void
  onSearchSubmit?: () => void
  sort: SortKey
  setSort: (s: SortKey) => void
  searchInputRef?: React.RefObject<HTMLInputElement | null>
}

export function SearchBar({
  mode,
  setMode,
  q,
  setQ,
  type,
  setType,
  tag,
  setTag,
  onSearchSubmit,
  sort,
  setSort,
  searchInputRef,
}: SearchBarProps) {
  const { t } = useI18n()
  const placeholder =
    mode === 'ai'
      ? t('search.placeholder.ai')
      : t('search.placeholder.manual')

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="rounded-xl border bg-card p-4 shadow-sm"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={placeholder}
              className="h-10 pl-9 pr-9"
              aria-label={t('search.ariaLabel')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onSearchSubmit?.()
                }
              }}
            />
            {q && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t('search.clear')}
                onClick={() => {
                  setQ('')
                }}
                className="absolute right-1 top-1/2 size-8 -translate-y-1/2 text-muted-foreground"
              >
                <X className="size-3.5" />
              </Button>
            )}
          </div>

          {/* AI submit button — only in AI mode. Fires the LLM search on click.
              Manual mode is instant (no button needed). */}
          {mode === 'ai' && (
            <Button
              type="button"
              onClick={() => onSearchSubmit?.()}
              disabled={!q.trim()}
              className="h-10 shrink-0 gap-1.5"
            >
              <ArrowRight className="size-4" />
              {t('search.submit')}
            </Button>
          )}

          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(v) => {
              if (v === 'ai' || v === 'manual') setMode(v)
              else if (!v) setMode(mode === 'ai' ? 'manual' : 'ai')
            }}
            className="h-10 rounded-md border bg-muted/40 p-1"
          >
            <ToggleGroupItem
              value="ai"
              aria-label={t('search.mode.ai')}
              className={cn(
                'h-8 shrink-0 flex-none gap-1.5 whitespace-nowrap rounded-sm px-2.5 text-xs font-medium data-[state=on]:bg-background data-[state=on]:shadow-sm',
                mode === 'ai' &&
                  'text-emerald-600 dark:text-emerald-400 data-[state=on]:bg-emerald-500/10'
              )}
            >
              <Bot className="size-3.5" />
              {t('search.mode.aiShort')}
            </ToggleGroupItem>
            <ToggleGroupItem
              value="manual"
              aria-label={t('search.mode.manual')}
              className={cn(
                'h-8 shrink-0 flex-none gap-1.5 whitespace-nowrap rounded-sm px-3 text-xs font-medium data-[state=on]:bg-background data-[state=on]:shadow-sm'
              )}
            >
              <Search className="size-3.5" />
              {t('search.mode.manualShort')}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Filter className="size-3.5 text-muted-foreground" />
            <Select
              value={type || '__all'}
              onValueChange={(v) => setType(v === '__all' ? '' : v)}
            >
              <SelectTrigger size="sm" className="h-8 w-[180px] text-xs">
                <SelectValue placeholder={t('search.filter')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">{t('search.filter')}</SelectItem>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel className="text-rose-600 dark:text-rose-400">
                    {t('type.sensitiveGroupShort')}
                  </SelectLabel>
                  {SENSITIVE_TYPE_OPTIONS.map(({ value, meta }) => (
                    <SelectItem key={value} value={value} className="text-xs">
                      {t(meta.labelKey)}
                    </SelectItem>
                  ))}
                </SelectGroup>
                <SelectSeparator />
                <SelectGroup>
                  <SelectLabel className="text-emerald-600 dark:text-emerald-400">
                    {t('type.publicGroup')}
                  </SelectLabel>
                  {PUBLIC_TYPE_OPTIONS.map(({ value, meta }) => (
                    <SelectItem key={value} value={value} className="text-xs">
                      {t(meta.labelKey)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>

            {/* Sort — only relevant in manual mode (AI results are ranked by relevance). */}
            {mode === 'manual' && (
              <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                <SelectTrigger size="sm" className="h-8 w-[140px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="newest" className="text-xs">{t('sort.newest')}</SelectItem>
                  <SelectItem value="oldest" className="text-xs">{t('sort.oldest')}</SelectItem>
                  <SelectItem value="type" className="text-xs">{t('sort.type')}</SelectItem>
                  <SelectItem value="title" className="text-xs">{t('sort.title')}</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Tag filter — popover with searchable list of all tags (with
              counts). Scales to hundreds of tags. Fetches via /api/tags. */}
          <div className="flex flex-1 items-center">
            <TagFilter value={tag} onChange={setTag} />
          </div>
        </div>

        {mode === 'ai' && (
          <div className="flex items-start gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-300">
            <Sparkles className="mt-0.5 size-3 shrink-0" />
            <span>
              {t('search.aiHint')}
            </span>
          </div>
        )}
      </div>
    </motion.div>
  )
}
