import type { ReactNode } from 'react'
import { useCallback, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyText, cx } from '../lib/utils'

export function Section({
  title,
  right,
  children,
  className,
  dense,
}: {
  title?: string
  right?: ReactNode
  children: ReactNode
  className?: string
  dense?: boolean
}) {
  return (
    <section className={cx('panel', className)}>
      {title && (
        <header className="panel-head">
          <span>{title}</span>
          {right}
        </header>
      )}
      <div className={dense ? '' : 'p-3'}>{children}</div>
    </section>
  )
}

export function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="flex items-center justify-between gap-3 py-1">
      <span className="shrink-0 text-[11px] text-[var(--muted)]" title={hint}>
        {label}
      </span>
      <span className="flex min-w-0 items-center gap-1.5">{children}</span>
    </label>
  )
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  format?: (v: number) => string
}) {
  return (
    <div className="flex flex-col gap-0.5 py-1">
      <div className="flex items-baseline justify-between text-[11px]">
        <span className="text-[var(--muted)]">{label}</span>
        <span className="tabular-nums text-[var(--accent)]">{format ? format(value) : value}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
}: {
  options: Array<{ value: T; label: string; color?: string }>
  value: T
  onChange: (v: T) => void
  size?: 'sm' | 'md'
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          className={cx(
            'flex items-center gap-1 rounded border transition-colors',
            size === 'sm' ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-1 text-[11px]',
            value === opt.value
              ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_14%,transparent)] text-[var(--accent)]'
              : 'border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]',
          )}
        >
          {opt.color && <span className="h-2 w-2 rounded-full" style={{ background: opt.color }} />}
          {opt.label}
        </button>
      ))}
    </div>
  )
}

export function CopyButton({ text, label = 'copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  const onClick = useCallback(async () => {
    const ok = await copyText(text)
    if (ok) {
      setDone(true)
      setTimeout(() => setDone(false), 1400)
    }
  }, [text])
  return (
    <button className="btn btn-xs" onClick={onClick} title="Copy to clipboard">
      {done ? <Check size={11} className="text-[var(--accent)]" /> : <Copy size={11} />}
      {done ? 'copied' : label}
    </button>
  )
}

export function Stat({ label, value, accent }: { label: string; value: ReactNode; accent?: boolean }) {
  return (
    <div className="rounded border px-2 py-1.5" style={{ borderColor: 'var(--border-soft)', background: 'var(--panel-2)' }}>
      <div className="text-[9.5px] uppercase tracking-wider text-[var(--dim)]">{label}</div>
      <div className={cx('truncate text-[13px] tabular-nums', accent ? 'text-[var(--accent)]' : 'text-[var(--fg-strong)]')}>{value}</div>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="grid h-full min-h-40 place-items-center rounded border border-dashed px-4 text-center text-[11.5px] text-[var(--dim)]" style={{ borderColor: 'var(--border)' }}>
      {children}
    </div>
  )
}

/** Shared fullscreen control for scrensaver-style tools. */
export function FullscreenButton({ onToggle, active }: { onToggle: () => void; active: boolean }) {
  return (
    <button className="btn btn-xs" onClick={onToggle}>
      {active ? '⛶ exit fullscreen' : '⛶ fullscreen'}
    </button>
  )
}
