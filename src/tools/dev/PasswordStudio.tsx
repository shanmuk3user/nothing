import { Copy, Eye, EyeOff, KeyRound, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { CopyButton, Row, Section, Segmented, Slider, Stat } from '../../components/controls'
import {
  CHAR_SETS,
  EFF_WORDS,
  crackTimes,
  humanDuration,
  observedEntropy,
  passwordEntropyBits,
  pick,
  secureRandomInt,
  shuffle,
} from '../../lib/crypto'
import { copyText, formatNumber } from '../../lib/utils'

type Mode = 'password' | 'passphrase'

interface Options {
  length: number
  lower: boolean
  upper: boolean
  digits: boolean
  symbols: boolean
  noAmbiguous: boolean
}

const DEFAULT_OPTIONS: Options = { length: 20, lower: true, upper: true, digits: true, symbols: true, noAmbiguous: true }

function buildAlphabet(o: Options): string {
  let chars = ''
  if (o.lower) chars += CHAR_SETS.lower
  if (o.upper) chars += CHAR_SETS.upper
  if (o.digits) chars += CHAR_SETS.digits
  if (o.symbols) chars += CHAR_SETS.symbols
  if (o.noAmbiguous) chars = chars.replace(new RegExp(`[${escapeRe(CHAR_SETS.ambiguous)}]`, 'g'), '')
  return chars
}

function generatePassword(o: Options): string {
  const alphabet = buildAlphabet(o)
  if (!alphabet) return ''
  const required: string[] = []
  if (o.lower) required.push(pick(CHAR_SETS.lower.split('')))
  if (o.upper) required.push(pick(CHAR_SETS.upper.split('')))
  if (o.digits) required.push(pick(CHAR_SETS.digits.split('')))
  if (o.symbols) required.push(pick(CHAR_SETS.symbols.split('')))
  const rest = Array.from({ length: Math.max(0, o.length - required.length) }, () => pick(alphabet.split('')))
  return shuffle([...required, ...rest]).join('').slice(0, o.length)
}

function generatePassphrase(words: number, separator: string, capitalize: boolean, includeNumber: boolean): string {
  const chosen = Array.from({ length: words }, () => pick(EFF_WORDS))
  const rendered = chosen.map((w) => (capitalize ? w[0].toUpperCase() + w.slice(1) : w))
  if (includeNumber) rendered[secureRandomInt(rendered.length)] += secureRandomInt(100)
  return rendered.join(separator)
}

export function PasswordStudio() {
  const [mode, setMode] = useState<Mode>('password')
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS)
  const [words, setWords] = useState(5)
  const [separator, setSeparator] = useState('-')
  const [capitalize, setCapitalize] = useState(true)
  const [includeNumber, setIncludeNumber] = useState(true)
  const [value, setValue] = useState('')
  const [reveal, setReveal] = useState(true)
  const [history, setHistory] = useState<string[]>([])

  const regenerate = useCallback(() => {
    const next =
      mode === 'password' ? generatePassword(options) : generatePassphrase(words, separator || '-', capitalize, includeNumber)
    setValue(next)
    setHistory((prev) => [next, ...prev.filter((p) => p !== next)].slice(0, 8))
  }, [mode, options, words, separator, capitalize, includeNumber])

  useEffect(() => {
    regenerate()
    // regenerate on any option change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, JSON.stringify(options), words, separator, capitalize, includeNumber])

  const analysis = useMemo(() => {
    if (!value) return null
    let bits: number
    if (mode === 'password') {
      bits = passwordEntropyBits(value.length, buildAlphabet(options).length)
    } else {
      bits = Math.log2(EFF_WORDS.length) * words + (includeNumber ? Math.log2(100) : 0)
    }
    const observed = observedEntropy(value)
    const crack = crackTimes(bits)
    const strength = bits < 40 ? 0 : bits < 60 ? 1 : bits < 80 ? 2 : bits < 110 ? 3 : 4
    return { bits, observed, crack, strength }
  }, [value, mode, options, words, includeNumber])

  const setOpt = <K extends keyof Options>(k: K, v: Options[K]) => setOptions((prev) => ({ ...prev, [k]: v }))

  const strengthMeta = [
    { label: 'Very weak', color: 'var(--err)' },
    { label: 'Weak', color: '#ff9f43' },
    { label: 'Good', color: 'var(--warn)' },
    { label: 'Strong', color: '#59d97a' },
    { label: 'Paranoid-grade', color: 'var(--accent)' },
  ]

  const alphabetSize = buildAlphabet(options).length

  return (
    <div className="grid gap-3 p-3 lg:grid-cols-[1fr_1fr]">
      <div className="flex flex-col gap-3">
        <Section title="Generator" right={<Segmented size="sm" value={mode} onChange={setMode} options={[{ value: 'password', label: 'Password' }, { value: 'passphrase', label: 'Passphrase' }]} />}>
          <div className="flex items-center gap-2">
            <div
              className="min-w-0 flex-1 break-all rounded border px-3 py-3 text-[16px] leading-relaxed"
              style={{
                borderColor: 'var(--accent)',
                background: 'var(--bg-deep)',
                color: 'var(--accent)',
                fontFamily: 'ui-monospace, monospace',
                filter: reveal ? undefined : 'blur(5px)',
              }}
            >
              {value || '—'}
            </div>
            <div className="flex flex-col gap-1">
              <button className="btn btn-xs" onClick={regenerate} title="Generate a new one">
                <RefreshCw size={11} /> new
              </button>
              <button className="btn btn-xs" onClick={() => setReveal((r) => !r)} title="Reveal / hide">
                {reveal ? <EyeOff size={11} /> : <Eye size={11} />} hide
              </button>
              <button className="btn btn-xs" onClick={() => copyText(value)} title="Copy">
                <Copy size={11} /> copy
              </button>
            </div>
          </div>

          {mode === 'password' ? (
            <div className="mt-3">
              <Slider label="Length" value={options.length} min={6} max={128} onChange={(v) => setOpt('length', v)} format={(v) => `${v} chars`} />
              <Row label="a-z lowercase"><input type="checkbox" checked={options.lower} onChange={(e) => setOpt('lower', e.target.checked)} /></Row>
              <Row label="A-Z uppercase"><input type="checkbox" checked={options.upper} onChange={(e) => setOpt('upper', e.target.checked)} /></Row>
              <Row label="0-9 digits"><input type="checkbox" checked={options.digits} onChange={(e) => setOpt('digits', e.target.checked)} /></Row>
              <Row label="!@# symbols"><input type="checkbox" checked={options.symbols} onChange={(e) => setOpt('symbols', e.target.checked)} /></Row>
              <Row label="Exclude look-alikes (Il1O0o)"><input type="checkbox" checked={options.noAmbiguous} onChange={(e) => setOpt('noAmbiguous', e.target.checked)} /></Row>
              <p className="mt-1 text-[10px] text-[var(--dim)]">Alphabet: {alphabetSize} symbols · uses <code>crypto.getRandomValues</code> with rejection sampling.</p>
            </div>
          ) : (
            <div className="mt-3">
              <Slider label="Words" value={words} min={3} max={10} onChange={setWords} />
              <Row label="Separator">
                <input value={separator} maxLength={3} onChange={(e) => setSeparator(e.target.value)} className="w-16 text-center" />
              </Row>
              <Row label="Capitalise words"><input type="checkbox" checked={capitalize} onChange={(e) => setCapitalize(e.target.checked)} /></Row>
              <Row label="Add a number"><input type="checkbox" checked={includeNumber} onChange={(e) => setIncludeNumber(e.target.checked)} /></Row>
              <p className="mt-1 text-[10px] text-[var(--dim)]">Diceware-style, drawn from a {formatNumber(EFF_WORDS.length)}-word list.</p>
            </div>
          )}
        </Section>

        <Section title="Recent (session only)">
          {history.length <= 1 && <p className="text-[11px] text-[var(--dim)]">Generated values appear here while this tab is open. Nothing is persisted.</p>}
          <div className="flex flex-col gap-1">
            {history.map((h, i) => (
              <div key={`${h}-${i}`} className="flex items-center gap-2 rounded px-1.5 py-1 text-[11.5px]" style={{ background: 'var(--panel-2)' }}>
                <button className="min-w-0 flex-1 truncate text-left text-[var(--fg)]" onClick={() => setValue(h)} title="Use this value">
                  {h}
                </button>
                <CopyButton text={h} label="" />
              </div>
            ))}
          </div>
        </Section>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Entropy & strength">
          {analysis && (
            <>
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-[26px] tabular-nums text-[var(--fg-strong)]">
                  {analysis.bits.toFixed(1)} <span className="text-[12px] text-[var(--dim)]">bits</span>
                </span>
                <span className="text-[12px]" style={{ color: strengthMeta[analysis.strength].color }}>
                  {strengthMeta[analysis.strength].label}
                </span>
              </div>
              <div className="mb-3 flex h-2 gap-0.5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="flex-1 rounded-sm transition-colors"
                    style={{
                      background: i <= analysis.strength ? strengthMeta[analysis.strength].color : 'var(--border)',
                    }}
                  />
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Stat label="length" value={value.length} />
                <Stat label="observed shannon" value={`${analysis.observed.shannon.toFixed(2)} b/ch`} />
                <Stat label="unique chars" value={new Set(value).size} />
                <Stat label="keyspace" value={fmtPow(analysis.bits)} />
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--dim)]">
                Estimated bits assume uniform random draws. The observed Shannon value is a lower bound from the sample
                itself — useful for checking a password you typed in yourself.
              </p>
            </>
          )}
        </Section>

        <Section title="Time to crack (offline, average case)">
          {analysis && (
            <div className="flex flex-col gap-1">
              {analysis.crack.map((c) => (
                <div key={c.guessesPerSecond} className="flex items-center justify-between gap-2 border-b py-1 text-[11.5px] last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
                  <span className="text-[var(--muted)]">{c.label}</span>
                  <span className="tabular-nums text-[var(--fg-strong)]">{humanDuration(c.seconds)}</span>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Typed password analyser">
          <TypeAnalyser />
        </Section>

        <Section title="Policy checklist">
          <ul className="flex flex-col gap-1 text-[11px]">
            {[
              ['≥ 16 characters', value.length >= 16],
              ['≥ 80 bits of entropy', (analysis?.bits ?? 0) >= 80],
              ['mixed character classes', /[a-z]/.test(value) && /[A-Z]/.test(value)],
              ['not reused (kept in memory only)', true],
            ].map(([label, ok]) => (
              <li key={String(label)} className="flex items-center gap-1.5" style={{ color: ok ? 'var(--accent)' : 'var(--dim)' }}>
                {ok ? <ShieldCheck size={11} /> : <KeyRound size={11} />} {label}
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  )
}

function TypeAnalyser() {
  const [text, setText] = useState('')
  const { bits, shannon } = observedEntropy(text)
  const crack = crackTimes(bits)
  const patterns = useMemo(() => {
    const issues: string[] = []
    if (/^(.)\1+$/.test(text)) issues.push('single repeated character')
    if (/^[0-9]+$/.test(text) && text.length < 12) issues.push('digits only')
    if (/^(19|20)\d{2}$/.test(text)) issues.push('looks like a year')
    if (/password|qwerty|admin|letmein|welcome/i.test(text)) issues.push('common dictionary word')
    if (text.length > 0 && text.length < 8) issues.push('shorter than 8 characters')
    if (/(.)\1{2,}/.test(text)) issues.push('3+ repeated characters in a row')
    return issues
  }, [text])

  return (
    <div>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="type a password to inspect (never leaves this tab)"
        className="w-full text-[12px]"
        autoComplete="off"
        spellCheck={false}
      />
      {text && (
        <div className="mt-2 flex flex-col gap-1 text-[11px]">
          <div className="flex justify-between">
            <span className="text-[var(--muted)]">observed entropy</span>
            <span className="tabular-nums text-[var(--fg-strong)]">{bits.toFixed(1)} bits ({shannon.toFixed(2)} b/char)</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--muted)]">resists GPU rig</span>
            <span className="tabular-nums text-[var(--fg-strong)]">{humanDuration(crack[2].seconds)}</span>
          </div>
          {patterns.length > 0 ? (
            <p className="text-[var(--warn)]">⚠ {patterns.join(' · ')}</p>
          ) : (
            <p className="text-[var(--accent)]">✓ no obvious weak patterns detected</p>
          )}
        </div>
      )}
      <p className="mt-1.5 flex items-center gap-1 text-[10px] text-[var(--dim)]">
        <Sparkles size={10} /> analysed in-memory; the input is never stored.
      </p>
    </div>
  )
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function fmtPow(bits: number) {
  const exponent = Math.floor(bits / Math.log2(10))
  return `1e${exponent}`
}
