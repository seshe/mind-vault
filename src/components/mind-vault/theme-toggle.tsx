'use client'

import * as React from 'react'
import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'

import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useI18n } from '@/lib/i18n'

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const { t } = useI18n()
  const [mounted, setMounted] = React.useState(false)
  React.useEffect(() => setMounted(true), [])

  // Before mount, `resolvedTheme` is undefined on the server and during the
  // first client render. Deriving `isDark` from it directly would produce a
  // different `aria-label`/tooltip on the server vs. the hydrated client
  // (hydration mismatch). Guard every theme-dependent value behind `mounted`
  // so the SSR markup and the first client render are identical.
  const isDark = mounted && resolvedTheme === 'dark'

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          aria-label={mounted ? (isDark ? t('theme.toggleLight') : t('theme.toggleDark')) : t('theme.change')}
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
          className="h-9 w-9"
        >
          {mounted ? (
            isDark ? (
              <Sun className="size-4" />
            ) : (
              <Moon className="size-4" />
            )
          ) : (
            <div className="size-4" />
          )}
          <span className="sr-only">{t('theme.change')}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {mounted ? (isDark ? t('theme.light') : t('theme.dark')) : t('theme.tooltipFallback')}
      </TooltipContent>
    </Tooltip>
  )
}
