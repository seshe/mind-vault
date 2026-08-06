'use client'

import * as React from 'react'
import { Loader2, Save, ShieldCheck, Sparkles } from 'lucide-react'
import { motion } from 'framer-motion'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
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
import { Badge } from '@/components/ui/badge'
import {
  PUBLIC_TYPE_OPTIONS,
  SENSITIVE_TYPE_OPTIONS,
  getTypeMeta,
} from '@/components/mind-vault/type-badge'
import { useI18n } from '@/lib/i18n'
import type { Language } from '@/lib/i18n/types'
import type { FullNote, NoteType } from '@/lib/types'

interface CreateResponse {
  note: FullNote
}

async function createNote(payload: {
  raw: string
  note?: string | null
  forceType?: string | null
  lang?: Language
}): Promise<CreateResponse> {
  const res = await fetch('/api/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    // Throw the translation key; the caller translates via t().
    let msg = 'capture.fetchError'
    try {
      const data = await res.json()
      msg = data?.error || data?.message || msg
    } catch {
      /* noop */
    }
    throw new Error(msg)
  }
  return res.json()
}

export function QuickCapture() {
  const qc = useQueryClient()
  const { t, lang } = useI18n()
  const [raw, setRaw] = React.useState('')
  const [note, setNote] = React.useState('')
  const [forceType, setForceType] = React.useState<string>('')

  const mutation = useMutation({
    mutationFn: createNote,
    onMutate: () => {},
    onSuccess: (data) => {
      const meta = getTypeMeta(data.note.type as NoteType)
      toast.success(t('capture.saved'), {
        description: data.note.isSensitive
          ? t('capture.savedSensitive', { type: t(meta.labelKey) })
          : t('capture.savedNormal', { type: t(meta.labelKey), title: data.note.title }),
      })
      setRaw('')
      setNote('')
      setForceType('')
      qc.invalidateQueries({ queryKey: ['notes'] })
      qc.invalidateQueries({ queryKey: ['tags'] })
    },
    onError: (err: Error) => {
      toast.error(t('capture.errorSave'), { description: t(err.message) })
    },
  })

  const pending = mutation.isPending

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = raw.trim()
    if (!trimmed) {
      toast.error(t('capture.emptyError'), {
        description: t('capture.emptyErrorDesc'),
      })
      return
    }
    mutation.mutate({
      raw: trimmed,
      note: note.trim() ? note.trim() : null,
      forceType: forceType || null,
      lang,
    })
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
    >
      <Card className="gap-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4 text-emerald-500" />
            {t('capture.title')}
          </CardTitle>
          <CardDescription className="text-xs leading-relaxed">
            {t('capture.desc')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mv-raw" className="sr-only">
                {t('capture.content')}
              </Label>
              <Textarea
                id="mv-raw"
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                placeholder={t('capture.contentPlaceholder')}
                className="min-h-[120px] resize-y font-mono text-sm leading-relaxed"
                spellCheck={false}
                autoComplete="off"
                onKeyDown={(e) => {
                  // Ctrl/Cmd+Enter submits from anywhere in the form — the
                  // fastest way to save a note without reaching for the mouse.
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault()
                    onSubmit(e as unknown as React.FormEvent)
                  }
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="mv-note" className="sr-only">
                {t('capture.description')}
              </Label>
              <Input
                id="mv-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t('capture.descriptionPlaceholder')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    onSubmit(e)
                  }
                }}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label
                  htmlFor="mv-type"
                  className="text-xs text-muted-foreground"
                >
                  {t('capture.type')}
                </Label>
                <Select
                  value={forceType || undefined}
                  onValueChange={(v) => setForceType(v === '__auto' ? '' : v)}
                >
                  <SelectTrigger id="mv-type" className="w-full">
                    <SelectValue placeholder={t('capture.typeAuto')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__auto">
                      {t('capture.typeAuto')}
                    </SelectItem>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel className="text-rose-600 dark:text-rose-400">
                        {t('type.sensitiveGroup')}
                      </SelectLabel>
                      {SENSITIVE_TYPE_OPTIONS.map(({ value, meta }) => {
                        const Icon = meta.icon
                        return (
                          <SelectItem key={value} value={value}>
                            <span className="flex items-center gap-2">
                              <Icon className="size-3.5 text-rose-500" />
                              {t(meta.labelKey)}
                            </span>
                          </SelectItem>
                        )
                      })}
                    </SelectGroup>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel className="text-emerald-600 dark:text-emerald-400">
                        {t('type.publicGroup')}
                      </SelectLabel>
                      {PUBLIC_TYPE_OPTIONS.map(({ value, meta }) => {
                        const Icon = meta.icon
                        return (
                          <SelectItem key={value} value={value}>
                            <span className="flex items-center gap-2">
                              <Icon className="size-3.5 text-emerald-500" />
                              {t(meta.labelKey)}
                            </span>
                          </SelectItem>
                        )
                      })}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              <Button
                type="submit"
                disabled={pending}
                className="h-9 w-full sm:w-auto"
              >
                {pending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    {t('capture.saving')}
                  </>
                ) : (
                  <>
                    <Save className="size-4" />
                    {t('capture.save')}
                  </>
                )}
              </Button>
            </div>

            <div className="flex items-start gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {t('capture.helper')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
              <span>{t('capture.hint')}</span>
              <Badge
                variant="outline"
                className="border-rose-500/30 bg-rose-500/10 text-[10px] text-rose-600 dark:text-rose-400"
              >
                pwd: hunter2
              </Badge>
              <Badge
                variant="outline"
                className="border-emerald-500/30 bg-emerald-500/10 text-[10px] text-emerald-600 dark:text-emerald-400"
              >
                npm run deploy
              </Badge>
              <Badge
                variant="outline"
                className="border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-400"
              >
                https://…
              </Badge>
            </div>
          </form>
        </CardContent>
      </Card>
    </motion.div>
  )
}
