import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { useLocalStorage } from './lib/hooks'

export type ThemeName = 'dark' | 'matrix' | 'amber'
export type IdleMinutes = 0 | 1 | 5 | 15

export interface Settings {
  theme: ThemeName
  defaultScreensaver: string
  idleMinutes: IdleMinutes
  showClockInScreensaver: boolean
  scanlines: boolean
}

const DEFAULTS: Settings = {
  theme: 'dark',
  defaultScreensaver: 'matrix',
  idleMinutes: 0,
  showClockInScreensaver: true,
  scanlines: true,
}

interface SettingsCtx {
  settings: Settings
  update: <K extends keyof Settings>(key: K, value: Settings[K]) => void
  reset: () => void
}

const Ctx = createContext<SettingsCtx | null>(null)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useLocalStorage<Settings>('settings', DEFAULTS)

  const update = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) => {
      setSettings((prev) => ({ ...prev, [key]: value }))
    },
    [setSettings],
  )

  const reset = useCallback(() => setSettings(DEFAULTS), [setSettings])

  const merged = useMemo(() => ({ ...DEFAULTS, ...settings }), [settings])

  const value = useMemo(() => ({ settings: merged, update, reset }), [merged, update, reset])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSettings(): SettingsCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useSettings must be used inside <SettingsProvider>')
  return ctx
}

export const THEMES: Array<{ id: ThemeName; label: string; swatch: string }> = [
  { id: 'dark', label: 'GitHub Dark', swatch: '#39d353' },
  { id: 'matrix', label: 'Matrix', swatch: '#35ff82' },
  { id: 'amber', label: 'Amber CRT', swatch: '#ffb62e' },
]
