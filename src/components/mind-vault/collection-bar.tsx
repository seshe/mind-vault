'use client'

import * as React from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderPlus, Loader2, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import type { Collection } from '@/lib/types'

interface CollectionBarProps {
  /** Active collection filter (null = "All notes"). */
  activeCollectionId: string | null
  onSelect: (id: string | null) => void
}

async function fetchCollections(): Promise<{ collections: Collection[] }> {
  const r = await fetch('/api/collections', { cache: 'no-store' })
  if (!r.ok) throw new Error('collection.fetchError')
  return r.json()
}

async function createCollection(name: string): Promise<Collection> {
  const r = await fetch('/api/collections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!r.ok) {
    const d = await r.json().catch(() => ({}))
    throw new Error(d?.error || 'collection.errorCreate')
  }
  return (await r.json()).collection
}

async function renameCollection(id: string, name: string): Promise<void> {
  const r = await fetch(`/api/collections/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  if (!r.ok) throw new Error('collection.error')
}

async function deleteCollection(id: string): Promise<void> {
  const r = await fetch(`/api/collections/${id}`, { method: 'DELETE' })
  if (!r.ok) throw new Error('collection.error')
}

export function CollectionBar({ activeCollectionId, onSelect }: CollectionBarProps) {
  const qc = useQueryClient()
  const { t } = useI18n()
  const colsQuery = useQuery({
    queryKey: ['collections'],
    queryFn: fetchCollections,
    staleTime: 15_000,
  })

  const [createOpen, setCreateOpen] = React.useState(false)
  const [newName, setNewName] = React.useState('')
  const [renameTarget, setRenameTarget] = React.useState<Collection | null>(null)
  const [renameValue, setRenameValue] = React.useState('')
  const [deleteTarget, setDeleteTarget] = React.useState<Collection | null>(null)

  const createMut = useMutation({
    mutationFn: () => createCollection(newName.trim()),
    onSuccess: (col) => {
      toast.success(t('collection.created'), { description: col.name })
      qc.invalidateQueries({ queryKey: ['collections'] })
      setCreateOpen(false)
      setNewName('')
      onSelect(col.id)
    },
    onError: (e: Error) => toast.error(t('common.error'), { description: t(e.message) }),
  })

  const renameMut = useMutation({
    mutationFn: () => renameCollection(renameTarget!.id, renameValue.trim()),
    onSuccess: () => {
      toast.success(t('collection.renamed'))
      qc.invalidateQueries({ queryKey: ['collections'] })
      setRenameTarget(null)
    },
    onError: (e: Error) => toast.error(t('common.error'), { description: t(e.message) }),
  })

  const deleteMut = useMutation({
    mutationFn: () => deleteCollection(deleteTarget!.id),
    onSuccess: () => {
      toast.success(t('collection.deleted'))
      qc.invalidateQueries({ queryKey: ['collections'] })
      if (activeCollectionId === deleteTarget!.id) onSelect(null)
      setDeleteTarget(null)
    },
    onError: (e: Error) => toast.error(t('common.error'), { description: t(e.message) }),
  })

  const collections = colsQuery.data?.collections ?? []

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
      {/* "All notes" tab */}
      <button
        type="button"
        onClick={() => onSelect(null)}
        className={cn(
          'shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors',
          activeCollectionId === null
            ? 'bg-primary text-primary-foreground'
            : 'bg-muted/60 text-muted-foreground hover:bg-muted'
        )}
      >
        {t('collection.all')}
      </button>

      {/* Collection tabs */}
      {collections.map((col) => (
        <div key={col.id} className="group relative shrink-0">
          <button
            type="button"
            onClick={() => onSelect(col.id)}
            className={cn(
              'flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-colors',
              activeCollectionId === col.id
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'bg-muted/60 text-muted-foreground hover:bg-muted'
            )}
          >
            {col.name}
            <span className="text-[10px] opacity-60 tabular-nums">{col.noteCount}</span>
          </button>

          {/* Per-collection menu (rename/delete) — visible on hover (desktop)
              or always (touch). The ⋮ sits at the tab's top-right corner. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-background text-muted-foreground opacity-0 shadow-sm ring-1 ring-border transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
                aria-label={t('collection.actions', { name: col.name })}
              >
                <MoreHorizontal className="size-2.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => { setRenameTarget(col); setRenameValue(col.name) }}>
                <Pencil className="size-3.5" />
                {t('collection.rename')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => setDeleteTarget(col)}
                className="text-rose-600 dark:text-rose-400"
              >
                <Trash2 className="size-3.5" />
                {t('collection.deleteCol')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ))}

      {/* Create button */}
      <button
        type="button"
        onClick={() => setCreateOpen(true)}
        className="shrink-0 rounded-full border border-dashed px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        title={t('collection.create')}
      >
        <FolderPlus className="size-3.5" />
      </button>

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('collection.createTitle')}</DialogTitle>
            <DialogDescription>
              {t('collection.createDesc')}
            </DialogDescription>
          </DialogHeader>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('collection.namePlaceholder')}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newName.trim()) createMut.mutate()
            }}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>{t('select.cancel')}</Button>
            <Button
              onClick={() => createMut.mutate()}
              disabled={createMut.isPending || !newName.trim()}
            >
              {createMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t('collection.createBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename dialog */}
      <Dialog open={!!renameTarget} onOpenChange={(o) => !o && setRenameTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t('collection.renameTitle')}</DialogTitle>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && renameValue.trim()) renameMut.mutate()
            }}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRenameTarget(null)}>{t('select.cancel')}</Button>
            <Button
              onClick={() => renameMut.mutate()}
              disabled={renameMut.isPending || !renameValue.trim()}
            >
              {renameMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t('collection.renameBtn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('collection.deleteTitle', { name: deleteTarget?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('collection.deleteDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('select.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); deleteMut.mutate() }}
              disabled={deleteMut.isPending}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {deleteMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t('delete.confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
