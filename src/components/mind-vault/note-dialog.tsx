'use client'

import * as React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format, type Locale } from 'date-fns'
import { useI18n, getDateLocale } from '@/lib/i18n'
import {
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  Loader2,
  Lock,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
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
import {
  getTypeMeta,
  TypeBadge,
  PUBLIC_TYPE_OPTIONS,
  SENSITIVE_TYPE_OPTIONS,
} from '@/components/mind-vault/type-badge'
import { copySecret, copyText } from '@/lib/clipboard'
import { detectSensitive } from '@/lib/classifier'
import type { Collection, FullNote, NoteType } from '@/lib/types'
import { cn } from '@/lib/utils'

interface NoteDialogProps {
  noteId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Open directly in the edit tab (used by the card's edit button). */
  initialTab?: 'view' | 'edit'
}

async function fetchNote(id: string): Promise<FullNote> {
  const res = await fetch(`/api/notes/${encodeURIComponent(id)}`)
  if (!res.ok) {
    // Throw the translation key; the caller translates via t().
    let msg = 'card.fetchError'
    try {
      const d = await res.json()
      msg = d?.error || d?.message || msg
    } catch {
      /* noop */
    }
    throw new Error(msg)
  }
  const data = await res.json()
  return data.note as FullNote
}

async function patchNote(
  id: string,
  patch: Partial<Pick<FullNote, 'title' | 'description' | 'type' | 'tags' | 'keywords' | 'content'>>
): Promise<FullNote> {
  const res = await fetch(`/api/notes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) {
    let msg = 'dialog.saveError'
    try {
      const d = await res.json()
      msg = d?.error || d?.message || msg
    } catch {
      /* noop */
    }
    throw new Error(msg)
  }
  const data = await res.json()
  return data.note as FullNote
}

async function deleteNote(id: string): Promise<void> {
  const res = await fetch(`/api/notes/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  if (!res.ok) {
    let msg = 'dialog.deleteError'
    try {
      const d = await res.json()
      msg = d?.error || d?.message || msg
    } catch {
      /* noop */
    }
    throw new Error(msg)
  }
}

export function NoteDialog({ noteId, open, onOpenChange, initialTab = 'view' }: NoteDialogProps) {
  const qc = useQueryClient()
  const { t, lang } = useI18n()
  const dateLocale: Locale = getDateLocale(lang)

  function fmt(iso: string) {
    try {
      return format(new Date(iso), 'dd.MM.yyyy HH:mm', { locale: dateLocale })
    } catch {
      return iso
    }
  }
  const [tab, setTab] = React.useState<'view' | 'edit'>(initialTab)
  const [revealed, setRevealed] = React.useState(false)

  // Edit-form state
  const [eTitle, setETitle] = React.useState('')
  const [eType, setEType] = React.useState<NoteType>('note')
  const [eDesc, setEDesc] = React.useState('')
  const [eTags, setETags] = React.useState('')
  const [eContent, setEContent] = React.useState('')

  const [deleteOpen, setDeleteOpen] = React.useState(false)

  const noteQuery = useQuery({
    queryKey: ['note', noteId],
    queryFn: () => fetchNote(noteId as string),
    enabled: !!noteId && open,
  })

  const note = noteQuery.data
  // A description that holds a secret value stays masked like the content.
  const maskDescription =
    !!note?.isSensitive &&
    !revealed &&
    !!note.description &&
    detectSensitive(note.description).hasSecretValue

  // Fill the edit form with the saved note when the dialog opens and when the
  // note loads or changes. `open` matters because the dialog stays mounted and
  // the cached note keeps its identity: without it, reopening the same note
  // would bring back unsaved text from the previous time.
  React.useEffect(() => {
    if (!open) {
      // Hide a revealed secret at once; the rest is reset on the next opening,
      // so that the content does not jump during the closing animation.
      setRevealed(false)
      return
    }
    if (note) {
      setETitle(note.title || '')
      setEType(note.type)
      setEDesc(note.description || '')
      setETags((note.tags ?? []).join(', '))
      setEContent(note.content || '')
    }
    // Always reset transient UI state when the note (or its absence) changes,
    // so opening note B right after note A never leaks A's revealed/edit state.
    setRevealed(false)
    setTab(initialTab)
    setDeleteOpen(false)
  }, [open, note, initialTab])

  // Auto-hide a revealed secret after 30 s. You reveal a password, get
  // distracted, walk away — without this it stays on screen indefinitely.
  // The countdown ticks every second so the user sees it coming.
  const AUTO_HIDE_SECONDS = 30
  const [autoHideIn, setAutoHideIn] = React.useState<number | null>(null)
  React.useEffect(() => {
    if (!revealed) {
      setAutoHideIn(null)
      return
    }
    setAutoHideIn(AUTO_HIDE_SECONDS)
    const id = window.setInterval(() => {
      setAutoHideIn((prev) => {
        if (prev === null) return null
        if (prev <= 1) {
          window.clearInterval(id)
          setRevealed(false)
          return null
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [revealed])

  const patchMut = useMutation({
    mutationFn: (patch: Parameters<typeof patchNote>[1]) =>
      patchNote(noteId as string, patch),
    onSuccess: (updated) => {
      toast.success(t('edit.savedToast'), {
        // Tell the user when saving turned a public note into a secret.
        description:
          updated.isSensitive && !note?.isSensitive
            ? t('capture.savedSensitive', { type: t(getTypeMeta(updated.type).labelKey) })
            : updated.title,
      })
      qc.invalidateQueries({ queryKey: ['note', noteId] })
      qc.invalidateQueries({ queryKey: ['notes'] })
      qc.invalidateQueries({ queryKey: ['notes-search'] })
      qc.invalidateQueries({ queryKey: ['tags'] })
      setTab('view')
    },
    onError: (e: Error) => {
      toast.error(t('capture.errorSave'), { description: t(e.message) })
    },
  })

  const delMut = useMutation({
    mutationFn: () => deleteNote(noteId as string),
    onSuccess: () => {
      toast.success(t('delete.deleted'), { description: t('delete.deletedDesc') })
      qc.invalidateQueries({ queryKey: ['notes'] })
      qc.invalidateQueries({ queryKey: ['notes-search'] })
      qc.invalidateQueries({ queryKey: ['tags'] })
      qc.invalidateQueries({ queryKey: ['collections'] })
      qc.removeQueries({ queryKey: ['note', noteId] })
      setDeleteOpen(false)
      onOpenChange(false)
    },
    onError: (e: Error) => {
      toast.error(t('delete.error'), { description: t(e.message) })
    },
  })

  function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault()
    if (!eContent.trim()) {
      toast.error(t('capture.emptyError'))
      return
    }
    const tags = eTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
    patchMut.mutate({
      title: eTitle.trim() || t('edit.untitled'),
      type: eType,
      description: eDesc.trim() || null,
      tags,
      content: eContent,
    })
  }

  function handleCopy() {
    if (!note) return
    const copying = note.isSensitive
      ? copySecret(note.content, () => toast.info(t('dialog.clipboardCleared')))
      : copyText(note.content)
    copying
      .then(() => {
        if (note.isSensitive) {
          toast.success(t('dialog.copied'), {
            description: `${t('dialog.copiedSecret')} ${t('dialog.copiedSecretReturn')}`,
          })
        } else {
          toast.success(t('dialog.copied'), { description: t('dialog.copiedDesc') })
        }
      })
      .catch(() => toast.error(t('dialog.clipboardError')))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2 pr-8">
            {note && <TypeBadge type={note.type} />}
            {note?.isSensitive && (
              <Badge
                variant="outline"
                className="border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
              >
                <Lock className="size-3" />
                {t('card.sensitive')}
              </Badge>
            )}
          </div>
          <DialogTitle className="text-base">
            {note?.title ?? (noteQuery.isLoading ? t('list.loading') : t('dialog.note'))}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t('dialog.viewDesc')}
          </DialogDescription>
        </DialogHeader>

        {noteQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t('dialog.loadingNote')}
          </div>
        ) : noteQuery.isError ? (
          <div className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-6 text-sm text-destructive">
            {t('dialog.notFound')}
          </div>
        ) : note ? (
          <Tabs value={tab} onValueChange={(v) => setTab(v as 'view' | 'edit')}>
            <TabsList className="w-full">
              <TabsTrigger value="view" className="flex-1">
                {t('dialog.view')}
              </TabsTrigger>
              <TabsTrigger value="edit" className="flex-1">
                {t('dialog.edit')}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="view" className="mt-3 space-y-3">
              {note.description && (
                <blockquote className="border-l-2 border-border pl-3 text-sm italic text-muted-foreground break-words">
                  {maskDescription ? '••••••••' : note.description}
                </blockquote>
              )}

              {note.summary && (
                <div className="flex items-start gap-2 rounded-md border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                  <Sparkles className="mt-0.5 size-3 shrink-0" />
                  <span className="min-w-0 flex-1 break-words leading-relaxed">{note.summary}</span>
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">
                    {t('dialog.content')}
                  </span>
                  <div className="flex items-center gap-1">
                    {note.isSensitive &&
                      (revealed ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7"
                            onClick={handleCopy}
                          >
                            <Copy className="size-3" />
                            {t('dialog.copy')}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7"
                            onClick={() => setRevealed(false)}
                          >
                            <EyeOff className="size-3" />
                            {t('dialog.hide')}
                            {autoHideIn !== null && (
                              <span className="ml-1 tabular-nums text-[10px] text-muted-foreground">
                                ({autoHideIn})
                              </span>
                            )}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7"
                          onClick={() => setRevealed(true)}
                        >
                          <Eye className="size-3" />
                          {t('dialog.show')}
                        </Button>
                      ))}
                    {!note.isSensitive && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7"
                        onClick={handleCopy}
                      >
                        <Copy className="size-3" />
                        {t('dialog.copy')}
                      </Button>
                    )}
                  </div>
                </div>

                {note.isSensitive && !revealed ? (
                  <div className="flex items-center gap-3 rounded-md border border-rose-500/30 bg-rose-500/5 px-3 py-4">
                    <Lock className="size-4 text-rose-500" />
                    <span className="font-mono text-sm tracking-widest text-rose-500">
                      ••••••••
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {t('dialog.masked')}
                    </span>
                  </div>
                ) : (
                  <pre className="max-h-[40vh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/50 p-3 font-mono text-xs leading-relaxed">
                    {note.content}
                  </pre>
                )}

                {note.isSensitive && note.reason && (
                  <div className="flex items-start gap-2 rounded-md border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
                    <ShieldAlert className="mt-0.5 size-3 shrink-0" />
                    <span className="min-w-0 flex-1 break-words">
                      <span className="font-medium">
                        {t('dialog.whySecret')}
                      </span>{' '}
                      {note.reason}
                    </span>
                  </div>
                )}
              </div>

              {(note.tags?.length > 0 || note.keywords?.length > 0) && (
                <div className="flex flex-col gap-2">
                  {note.tags?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="mr-1 text-[11px] text-muted-foreground">
                        {t('dialog.tags')}
                      </span>
                      {note.tags.map((t) => (
                        <Badge
                          key={t}
                          variant="outline"
                          title={`#${t}`}
                          className="max-w-[200px] truncate bg-muted/40 text-[10px] font-normal"
                        >
                          #{t}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {note.keywords?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="mr-1 text-[11px] text-muted-foreground">
                        {t('dialog.keywords')}
                      </span>
                      {note.keywords.map((k) => (
                        <Badge
                          key={k}
                          variant="outline"
                          title={k}
                          className="max-w-[240px] truncate border-amber-500/30 bg-amber-500/10 text-[10px] font-normal text-amber-700 dark:text-amber-300"
                        >
                          {k}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Collection assignment — checkboxes to add/remove from collections */}
              <CollectionAssignment noteId={note.id} currentCollectionIds={note.collectionIds} />

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-3 text-[11px] text-muted-foreground">
                <span>{t('dialog.created', { date: fmt(note.createdAt) })}</span>
                <span>{t('dialog.updated', { date: fmt(note.updatedAt) })}</span>
                <span className="font-mono text-[10px] opacity-60">
                  id: {note.id.slice(0, 8)}
                </span>
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setDeleteOpen(true)}
                  className="gap-1.5"
                >
                  <Trash2 className="size-3.5" />
                  {t('dialog.delete')}
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="edit" className="mt-3">
              <form onSubmit={handleSaveEdit} className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="e-title" className="text-xs">
                    {t('edit.title')}
                  </Label>
                  <Input
                    id="e-title"
                    value={eTitle}
                    onChange={(e) => setETitle(e.target.value)}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="e-type" className="text-xs">
                    {t('edit.type')}
                  </Label>
                  <Select
                    value={eType}
                    onValueChange={(v) => setEType(v as NoteType)}
                  >
                    <SelectTrigger id="e-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectLabel className="text-rose-600 dark:text-rose-400">
                          {t('type.sensitiveGroupShort')}
                        </SelectLabel>
                        {SENSITIVE_TYPE_OPTIONS.map(({ value, meta }) => (
                          <SelectItem key={value} value={value}>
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
                          <SelectItem key={value} value={value}>
                            {t(meta.labelKey)}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="e-desc" className="text-xs">
                    {t('edit.desc')}
                  </Label>
                  <Input
                    id="e-desc"
                    value={eDesc}
                    onChange={(e) => setEDesc(e.target.value)}
                    placeholder={t('edit.descPlaceholder')}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="e-tags" className="text-xs">
                    {t('edit.tags')}
                  </Label>
                  <Input
                    id="e-tags"
                    value={eTags}
                    onChange={(e) => setETags(e.target.value)}
                    placeholder={t('edit.tagsPlaceholder')}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="e-content" className="text-xs">
                    {t('edit.content')}
                  </Label>
                  <Textarea
                    id="e-content"
                    value={eContent}
                    onChange={(e) => setEContent(e.target.value)}
                    className="min-h-[160px] font-mono text-xs"
                    spellCheck={false}
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setTab('view')}
                  >
                    {t('edit.cancel')}
                  </Button>
                  <Button
                    type="submit"
                    disabled={patchMut.isPending}
                    size="sm"
                  >
                    {patchMut.isPending ? (
                      <>
                        <Loader2 className="size-3.5 animate-spin" />
                        {t('edit.saving')}
                      </>
                    ) : (
                      <>
                        <Save className="size-3.5" />
                        {t('edit.save')}
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </TabsContent>
          </Tabs>
        ) : null}
      </DialogContent>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('delete.desc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={delMut.isPending}>
              {t('delete.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                delMut.mutate()
              }}
              disabled={delMut.isPending}
              className="gap-1.5 bg-destructive text-white hover:bg-destructive/90"
            >
              {delMut.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Trash2 className="size-3.5" />
              )}
              {t('delete.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// CollectionAssignment — inline checkbox list shown in the note view tab.
// Lets the user add/remove the note to/from collections without leaving the
// dialog. Creates a new collection inline if needed.
// ---------------------------------------------------------------------------
function CollectionAssignment({
  noteId,
  currentCollectionIds,
}: {
  noteId: string
  currentCollectionIds: string[]
}) {
  const qc = useQueryClient()
  const { t } = useI18n()
  const [newName, setNewName] = React.useState('')
  const [showInput, setShowInput] = React.useState(false)

  const colsQuery = useQuery<{ collections: Collection[] }>({
    queryKey: ['collections'],
    queryFn: async () => {
      const r = await fetch('/api/collections', { cache: 'no-store' })
      if (!r.ok) throw new Error('failed')
      return r.json()
    },
  })
  const collections = colsQuery.data?.collections ?? []

  // Local copy of which collections this note belongs to — optimistic updates.
  const [checked, setChecked] = React.useState<Set<string>>(
    () => new Set(currentCollectionIds)
  )
  React.useEffect(() => {
    setChecked(new Set(currentCollectionIds))
  }, [currentCollectionIds])

  const toggleMut = useMutation({
    mutationFn: async ({ colId, add }: { colId: string; add: boolean }) => {
      if (add) {
        const r = await fetch(`/api/collections/${colId}/notes`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ noteId }),
        })
        if (!r.ok) throw new Error('add failed')
      } else {
        const r = await fetch(`/api/collections/${colId}/notes/${noteId}`, {
          method: 'DELETE',
        })
        if (!r.ok) throw new Error('remove failed')
      }
    },
    onSuccess: (_data, vars) => {
      setChecked((prev) => {
        const next = new Set(prev)
        if (vars.add) next.add(vars.colId)
        else next.delete(vars.colId)
        return next
      })
      qc.invalidateQueries({ queryKey: ['collections'] })
      qc.invalidateQueries({ queryKey: ['notes'] })
      qc.invalidateQueries({ queryKey: ['note', noteId] })
    },
    onError: () => toast.error(t('collection.error')),
  })

  const createMut = useMutation({
    mutationFn: async () => {
      const r = await fetch('/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() }),
      })
      if (!r.ok) throw new Error('create failed')
      return (await r.json()).collection as Collection
    },
    onSuccess: (col) => {
      // Auto-add this note to the new collection.
      toggleMut.mutate({ colId: col.id, add: true })
      setNewName('')
      setShowInput(false)
    },
    onError: () => toast.error(t('collection.errorCreate')),
  })

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] text-muted-foreground">{t('collection.section')}</span>
      {collections.length === 0 && !showInput ? (
        <button
          type="button"
          onClick={() => setShowInput(true)}
          className="flex items-center gap-1.5 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <FolderPlus className="size-3" />
          {t('collection.createFirst')}
        </button>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {collections.map((col) => {
            const inCol = checked.has(col.id)
            return (
              <button
                key={col.id}
                type="button"
                onClick={() => toggleMut.mutate({ colId: col.id, add: !inCol })}
                className={cn(
                  'rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                  inCol
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-muted/60 text-muted-foreground hover:bg-muted'
                )}
              >
                {col.name}
              </button>
            )
          })}

          {showInput ? (
            <div className="flex items-center gap-1">
              <Input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t('collection.nameLabel')}
                className="h-7 w-28 text-[11px]"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && newName.trim()) createMut.mutate()
                  if (e.key === 'Escape') { setShowInput(false); setNewName('') }
                }}
              />
              <Button
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={() => createMut.mutate()}
                disabled={createMut.isPending || !newName.trim()}
              >
                {createMut.isPending ? <Loader2 className="size-3 animate-spin" /> : t('common.ok')}
              </Button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowInput(true)}
              className="flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <FolderPlus className="size-3" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
