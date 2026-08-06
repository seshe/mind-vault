'use client'

import { Inbox, SearchX } from 'lucide-react'
import { motion } from 'framer-motion'

import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'

interface EmptyStateProps {
  variant?: 'no-notes' | 'no-results' | 'ai-empty'
  className?: string
}

export function EmptyState({
  variant = 'no-notes',
  className,
}: EmptyStateProps) {
  const { t } = useI18n()
  const Icon = variant === 'no-results' ? SearchX : Inbox

  const copy = {
    'no-notes': {
      title: t('empty.noNotes.title'),
      subtitle: t('empty.noNotes.desc'),
    },
    'no-results': {
      title: t('empty.noResults.title'),
      subtitle: t('empty.noResults.desc'),
    },
    'ai-empty': {
      title: t('empty.aiEmpty.title'),
      subtitle: t('empty.aiEmpty.desc'),
    },
  }[variant]

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-card/40 px-6 py-14 text-center',
        className
      )}
    >
      <div className="flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-7" aria-hidden />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{copy.title}</p>
        <p className="mx-auto max-w-sm text-xs text-muted-foreground">
          {copy.subtitle}
        </p>
      </div>
    </motion.div>
  )
}
