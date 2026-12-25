'use client'

import * as React from 'react'
import { useMutation } from '@tanstack/react-query'
import { formatDistanceToNow, format, type Locale } from 'date-fns'
import { useI18n, getDateLocale } from '@/lib/i18n'
import {
  Check,
  CheckSquare,
  Copy,
  Eye,
  Loader2,
  Lock,
  Pencil,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react'
import { motion } from 'framer-motion'
import { toast } from 'sonner'

import {
  Card,
  CardContent,
  CardHeader,
} from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { TypeBadge } from '@/components/mind-vault/type-badge'
import { copySecret, copyText } from '@/lib/clipboard'
import { cn } from '@/lib/utils'
import type { FullNote, ListItemNote } from '@/lib/types'

interface NoteCardProps {
  note: ListItemNote
  index?: number
  reason?: string
  onOpen: (note: ListItemNote) => void
  onTagClick?: (tag: string) => void
  onEdit?: (note: ListItemNote) => void
  onDelete?: (note: ListItemNote) => void
  selectionMode?: boolean
  selected?: boolean
  onToggleSelect?: (id: string) => void
}

function relTime(iso: string, locale: Locale) {
  try {
    return formatDistanceToNow(new Date(iso), { addSuffix: true, locale })
  } catch {
    return ''
  }
}

function fullTime(iso: string, locale: Locale) {
  try {
    return format(new Date(iso), 'dd.MM.yyyy HH:mm', { locale })
  } catch {
    return iso
  }
}

async function fetchFullNote(id: string): Promise<FullNote> {
  const res = await fetch(`/api/notes/${encodeURIComponent(id)}`, { cache: 'no-store' })
  if (!res.ok) throw new Error('card.fetchError')
  return (await res.json()).note as FullNote
}

export function NoteCard({
  note,
  index = 0,
  reason,
  onOpen,
  onTagClick,
  onEdit,
  onDelete,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: NoteCardProps) {
  const { t, lang } = useI18n()
  const dateLocale = getDateLocale(lang)
  const updatedAt = relTime(note.updatedAt, dateLocale)
  const preview =
    note.summary ||
    note.description ||
    (note.isSensitive ? '••••••••' : note.contentPreview) ||
    ''

  const tags = note.tags ?? []
  const visibleTags = tags.slice(0, 3)
  const moreCount = tags.length - visibleTags.length

  // 1-click copy: fetches the full (decrypted) note server-side and copies the
  // content straight to the clipboard. The plaintext NEVER enters the DOM.
  const [copied, setCopied] = React.useState(false)
  const copyMut = useMutation({
    mutationFn: async () => {
      const full = await fetchFullNote(note.id)
      if (full.isSensitive) {
        await copySecret(full.content, () => toast.info(t('dialog.clipboardCleared')))
      } else {
        await copyText(full.content)
      }
    },
    onSuccess: () => {
      setCopied(true)
      toast.success(t('dialog.copied'), {
        description: note.isSensitive
          ? `${t('dialog.copiedSecret')} ${t('dialog.copiedSecretReturn')}`
          : t('dialog.copiedDesc'),
      })
      window.setTimeout(() => setCopied(false), 1500)
    },
    onError: () => toast.error(t('dialog.clipboardError')),
  })

  function stopThen<T extends React.MouseEvent | React.KeyboardEvent>(fn: () => void) {
    return (e: T) => {
      e.stopPropagation()
      e.preventDefault()
      fn()
    }
  }

  function handleTagClick(e: React.MouseEvent, tag: string) {
    if (!onTagClick) return
    e.stopPropagation()
    onTagClick(tag)
  }
  function handleTagKey(e: React.KeyboardEvent, tag: string) {
    if (!onTagClick) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      onTagClick(tag)
    }
  }

  // In selection mode, clicking the card toggles selection (not open).
  function handleCardClick() {
    if (selectionMode) {
      onToggleSelect?.(note.id)
    } else {
      onOpen(note)
    }
  }
  function handleCardKey(e: React.KeyboardEvent) {
    if (selectionMode) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onToggleSelect?.(note.id)
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen(note)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: Math.min(index * 0.03, 0.2) }}
    >
      <Card
        role="button"
        tabIndex={0}
        onClick={handleCardClick}
        onKeyDown={handleCardKey}
        aria-label={
          selectionMode
            ? t('card.select', { action: selected ? t('card.selectOff') : t('card.selectOn'), title: note.title })
            : t('card.open', { title: note.title })
        }
        className={cn(
          'group cursor-pointer gap-3 py-4 transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
          selectionMode && selected && 'border-emerald-500/50 ring-1 ring-emerald-500/30'
        )}
      >
        <CardHeader className="gap-2 px-4">
          {reason && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-2 py-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
              <Sparkles className="mt-0.5 size-3 shrink-0" />
              <span className="min-w-0 flex-1 break-words leading-snug">
                <span className="font-medium">{t('card.aiReason')}</span>{' '}
                {reason}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2">
            {/* Selection checkbox (only in selection mode) */}
            {selectionMode && (
              <button
                type="button"
                tabIndex={-1}
                onClick={stopThen(() => onToggleSelect?.(note.id))}
                aria-label={selected ? t('card.selectOff') : t('card.selectOn')}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400"
              >
                {selected ? (
                  <CheckSquare className="size-4 text-emerald-500" />
                ) : (
                  <Square className="size-4" />
                )}
              </button>
            )}

            <TypeBadge type={note.type} size="sm" />
            <h3 className="min-w-0 flex-1 truncate text-sm font-medium">
              {note.title}
            </h3>
            {note.isSensitive && (
              <Lock
                className="size-3.5 shrink-0 text-rose-500"
                aria-label={t('card.sensitive')}
              />
            )}

            {/* Action buttons — hidden in selection mode.
                On desktop: visible on hover. On touch: always visible (via
                opacity-100 sm:opacity-0 sm:group-hover:opacity-100). */}
            {!selectionMode && (
              <div className="flex shrink-0 items-center gap-0.5 opacity-100 transition-opacity sm:opacity-60 sm:group-hover:opacity-100">
                {/* Copy */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={note.isSensitive ? t('card.copySecret') : t('card.copyContent')}
                      onClick={stopThen(() => copyMut.mutate())}
                      onKeyDown={stopThen(() => copyMut.mutate())}
                      disabled={copyMut.isPending}
                      className="size-7"
                    >
                      {copyMut.isPending ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : copied ? (
                        <Check className="size-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="size-3.5" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    {note.isSensitive ? t('card.copySecretTooltip') : t('card.copyContentTooltip')}
                  </TooltipContent>
                </Tooltip>

                {/* Edit */}
                {onEdit && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('card.edit')}
                        onClick={stopThen(() => onEdit(note))}
                        className="size-7"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">{t('card.editTooltip')}</TooltipContent>
                  </Tooltip>
                )}

                {/* Delete */}
                {onDelete && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={t('card.delete')}
                        onClick={stopThen(() => onDelete(note))}
                        className="size-7 text-muted-foreground hover:text-rose-500"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="top">{t('card.deleteTooltip')}</TooltipContent>
                  </Tooltip>
                )}
              </div>
            )}

            {updatedAt && !selectionMode && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {updatedAt}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">
                  {fullTime(note.updatedAt, dateLocale)}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </CardHeader>
        <CardContent className="px-4">
          {note.isSensitive ? (
            <div className="flex items-center gap-2 rounded-md border border-rose-500/20 bg-rose-500/5 px-2 py-1.5 text-xs text-rose-600 dark:text-rose-400">
              <Lock className="size-3" />
              <span className="font-mono">••••••••</span>
              {!selectionMode && (
                <span className="ml-auto flex items-center gap-1 text-[10px] opacity-80">
                  <Eye className="size-2.5" />
                  {t('card.revealHint')}
                </span>
              )}
            </div>
          ) : (
            <p
              className={cn(
                'text-xs leading-relaxed text-muted-foreground',
                !note.summary && 'font-mono'
              )}
            >
              <span className="line-clamp-2">{preview}</span>
            </p>
          )}

          {tags.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1">
              {visibleTags.map((tag) => (
                <Badge
                  key={tag}
                  variant="outline"
                  role={onTagClick && !selectionMode ? 'button' : undefined}
                  tabIndex={onTagClick && !selectionMode ? 0 : undefined}
                  onClick={(e) => !selectionMode && handleTagClick(e, tag)}
                  onKeyDown={(e) => !selectionMode && handleTagKey(e, tag)}
                  aria-label={onTagClick && !selectionMode ? t('card.tagFilterAria', { tag }) : undefined}
                  className={cn(
                    'max-w-[200px] truncate bg-muted/40 text-[10px] font-normal text-muted-foreground',
                    onTagClick && !selectionMode &&
                      'cursor-pointer transition-colors hover:bg-emerald-500/15 hover:text-emerald-700 dark:hover:text-emerald-300'
                  )}
                  title={`#${tag}`}
                >
                  #{tag}
                </Badge>
              ))}
              {moreCount > 0 && (
                <Badge
                  variant="outline"
                  className="bg-muted/40 text-[10px] font-normal text-muted-foreground"
                >
                  +{moreCount}
                </Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </motion.div>
  )
}
