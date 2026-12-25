'use client'

import * as React from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download, Loader2, Upload } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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
import { useI18n } from '@/lib/i18n'

// Export is a simple GET that triggers a download. Import reads a local file
// and POSTs it; we confirm before merging because import is additive (can't
// be undone) and could be large.

export function BackupMenu() {
  const qc = useQueryClient()
  const { t } = useI18n()
  const fileRef = React.useRef<HTMLInputElement>(null)
  const [confirmOpen, setConfirmOpen] = React.useState(false)
  const [pendingFile, setPendingFile] = React.useState<File | null>(null)

  function handleExport() {
    // This API response is a file download, not an internal page navigation.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = '/api/backup/export'
    toast.success(t('backup.exportStarted'), {
      description: t('backup.exportDesc'),
    })
  }

  function handlePickFile() {
    fileRef.current?.click()
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    if (!f) return
    setPendingFile(f)
    setConfirmOpen(true)
    // Reset so picking the same file again still fires onChange.
    e.target.value = ''
  }

  const importMut = useMutation({
    mutationFn: async (file: File) => {
      const text = await file.text()
      const json = JSON.parse(text) // throws on invalid JSON
      const res = await fetch('/api/backup/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(json),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        throw new Error(d?.error || 'backup.importError')
      }
      return (await res.json()) as {
        imported: number
        skipped: number
        duplicates: number
        wrongKey: number
      }
    },
    onSuccess: (data) => {
      const skipped = [
        data.duplicates && t('backup.duplicatesSuffix', { count: data.duplicates }),
        data.wrongKey && t('backup.wrongKeySuffix', { count: data.wrongKey }),
        data.skipped && t('backup.skippedSuffix', { count: data.skipped }),
      ]
        .filter(Boolean)
        .join('')
      const notify = data.wrongKey || data.skipped ? toast.warning : toast.success
      notify(t('backup.imported'), {
        description: t('backup.importedDesc', { imported: data.imported, skipped }),
      })
      qc.invalidateQueries({ queryKey: ['notes'] })
      qc.invalidateQueries({ queryKey: ['llm-config'] })
      qc.invalidateQueries({ queryKey: ['tags'] })
      qc.invalidateQueries({ queryKey: ['collections'] })
      setConfirmOpen(false)
      setPendingFile(null)
    },
    onError: (e: Error) => {
      toast.error(t('backup.importError'), { description: t(e.message) })
      setConfirmOpen(false)
      setPendingFile(null)
    },
  })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 px-2 text-[11px] text-muted-foreground"
            aria-label={t('backup.ariaLabel')}
          >
            <Download className="size-3" />
            <span className="hidden sm:inline">{t('backup.label')}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={handleExport}>
            <Download className="size-3.5" />
            {t('backup.export')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handlePickFile}>
            <Upload className="size-3.5" />
            {t('backup.import')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden
      />

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('backup.importTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('backup.importDesc', { filename: pendingFile?.name ?? '' })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('select.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={importMut.isPending}
              onClick={(e) => {
                e.preventDefault()
                if (pendingFile) importMut.mutate(pendingFile)
              }}
            >
              {importMut.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {t('backup.importBtn')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
