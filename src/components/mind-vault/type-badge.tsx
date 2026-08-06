'use client'

import * as React from 'react'
import {
  Code2,
  Contact,
  EyeOff,
  FileKey,
  FileText,
  Key,
  KeyRound,
  Link2,
  ListChecks,
  Lock,
  Settings2,
  StickyNote,
  Terminal,
  UserCog,
  type LucideIcon,
} from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { useI18n } from '@/lib/i18n'
import type { NoteType, SensitiveType, PublicType } from '@/lib/types'

interface TypeMeta {
  labelKey: string
  icon: LucideIcon
  className: string
  sensitive?: boolean
}

const SENSITIVE: Record<SensitiveType, TypeMeta> = {
  password: {
    labelKey: 'type.password',
    icon: Lock,
    className:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    sensitive: true,
  },
  api_key: {
    labelKey: 'type.api_key',
    icon: KeyRound,
    className:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    sensitive: true,
  },
  token: {
    labelKey: 'type.token',
    icon: Key,
    className:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    sensitive: true,
  },
  private_key: {
    labelKey: 'type.private_key',
    icon: FileKey,
    className:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    sensitive: true,
  },
  credential: {
    labelKey: 'type.credential',
    icon: UserCog,
    className:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    sensitive: true,
  },
  secret: {
    labelKey: 'type.secret',
    icon: EyeOff,
    className:
      'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
    sensitive: true,
  },
}

const PUBLIC: Record<PublicType, TypeMeta> = {
  instruction: {
    labelKey: 'type.instruction',
    icon: ListChecks,
    className:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  },
  command: {
    labelKey: 'type.command',
    icon: Terminal,
    className:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  },
  code: {
    labelKey: 'type.code',
    icon: Code2,
    className:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  },
  link: {
    labelKey: 'type.link',
    icon: Link2,
    className:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  },
  config: {
    labelKey: 'type.config',
    icon: Settings2,
    className:
      'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  },
  note: {
    labelKey: 'type.note',
    icon: StickyNote,
    className:
      'bg-neutral-500/15 text-neutral-600 dark:text-neutral-300 border-neutral-500/30',
  },
  contact: {
    labelKey: 'type.contact',
    icon: Contact,
    className:
      'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  },
  snippet: {
    labelKey: 'type.snippet',
    icon: FileText,
    className:
      'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  },
}

const ALL: Record<NoteType, TypeMeta> = { ...SENSITIVE, ...PUBLIC }

export function getTypeMeta(type: NoteType): TypeMeta {
  return ALL[type] ?? PUBLIC.note
}

export function isSensitiveNoteType(type: NoteType): boolean {
  return !!ALL[type]?.sensitive
}

export const SENSITIVE_TYPE_OPTIONS: { value: SensitiveType; meta: TypeMeta }[] =
  (Object.keys(SENSITIVE) as SensitiveType[]).map((value) => ({
    value,
    meta: SENSITIVE[value],
  }))

export const PUBLIC_TYPE_OPTIONS: { value: PublicType; meta: TypeMeta }[] = (
  Object.keys(PUBLIC) as PublicType[]
).map((value) => ({ value, meta: PUBLIC[value] }))

interface TypeBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  type: NoteType
  size?: 'sm' | 'md'
  withIcon?: boolean
}

export function TypeBadge({
  type,
  size = 'md',
  withIcon = true,
  className,
  ...props
}: TypeBadgeProps) {
  const { t } = useI18n()
  const meta = getTypeMeta(type)
  const Icon = meta.icon
  return (
    <Badge
      variant="outline"
      className={cn(
        'shrink-0 gap-1 font-medium',
        size === 'sm' && 'px-1.5 py-0 text-[10px]',
        meta.className,
        className
      )}
      {...props}
    >
      {withIcon && <Icon className={size === 'sm' ? 'size-2.5' : 'size-3'} />}
      {t(meta.labelKey)}
    </Badge>
  )
}
