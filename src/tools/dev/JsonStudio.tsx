import { Braces, Check, Eraser, GitCompare, Regex, Wand2 } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { CopyButton, Empty, Section, Segmented } from '../../components/controls'
import { cx } from '../../lib/utils'

type Pane = 'format' | 'diff' | 'regex'

/* --------------------------------- diff --------------------------------- */

interface DiffLine {
  type: 'same' | 'add' | 'del'
  text: string
  lineNo: number
}

/** LCS-based line diff (Myers would be faster; inputs here are small). */
export function diffLines(a: string, b: string): DiffLine[] {
  const A = a.split('\n')
  const B = b.split('\n')
  const n = A.length
  const m = B.length
  const MAX = 1200
  if (n > MAX || m > MAX) {
    // fall back to a naive positional diff for huge inputs
    const out: DiffLine[] = []
    const len = Math.max(n, m)
    for (let i = 0; i < len; i++) {
      if (A[i] === B[i]) out.push({ type: 'same', text: A[i] ?? '', lineNo: i + 1 })
      else {
        if (A[i] != null) out.push({ type: 'del', text: A[i], lineNo: i + 1 })
        if (B[i] != null) out.push({ type: 'add', text: B[i], lineNo: i + 1 })
      }
    }
    return out
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const out: DiffLine[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      out.push({ type: 'same', text: A[i], lineNo: i + 1 })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: 'del', text: A[i], lineNo: i + 1 })
      i++
    } else {
      out.push({ type: 'add', text: B[j], lineNo: j + 1 })
      j++
    }
  }
  while (i < n) out.push({ type: 'del', text: A[i], lineNo: ++i })
  while (j < m) out.push({ type: 'add', text: B[j], lineNo: ++j })
  return out
}

/** Character-level diff used to highlight within a changed line pair. */
function diffChars(a: string, b: string): { left: Array<{ text: string; changed: boolean }>; right: Array<{ text: string; changed: boolean }> } {
  const n = a.length
  const m = b.length
  if (n * m > 40000) return { left: [{ text: a, changed: true }], right: [{ text: b, changed: true }] }
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const left: Array<{ text: string; changed: boolean }> = []
  const right: Array<{ text: string; changed: boolean }> = []
  let i = 0
  let j = 0
  const push = (arr: Array<{ text: string; changed: boolean }>, text: string, changed: boolean) => {
    const last = arr[arr.length - 1]
    if (last && last.changed === changed) last.text += text
    else arr.push({ text, changed })
  }
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push(left, a[i], false)
      push(right, b[j], false)
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push(left, a[i], true)
      i++
    } else {
      push(right, b[j], true)
      j++
    }
  }
  while (i < n) push(left, a[i++], true)
  while (j < m) push(right, b[j++], true)
  return { left, right }
}

/* -------------------------------- format -------------------------------- */

function formatJson(text: string, indent: number, sortKeys: boolean): { ok: true; value: string } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(text)
    const value = JSON.stringify(sortKeys ? sortDeep(parsed) : parsed, null, indent)
    return { ok: true, value }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep)
  if (v && typeof v === 'object') {
    return Object.keys(v as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, k) => {
        acc[k] = sortDeep((v as Record<string, unknown>)[k])
        return acc
      }, {})
  }
  return v
}

function minifyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text))
  } catch {
    return text
  }
}

/* --------------------------------- regex -------------------------------- */

interface RegexMatch {
  index: number
  value: string
  groups: Array<{ name?: string; value?: string }>
}

function runRegex(pattern: string, flags: string, text: string): { matches: RegexMatch[]; error?: string } {
  if (!pattern) return { matches: [] }
  let re: RegExp
  try {
    re = new RegExp(pattern, flags.includes('g') ? flags : flags + 'g')
  } catch (err) {
    return { matches: [], error: err instanceof Error ? err.message : String(err) }
  }
  const matches: RegexMatch[] = []
  let guard = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null && guard++ < 2000) {
    matches.push({
      index: m.index,
      value: m[0],
      groups: m.slice(1).map((g, i) => {
        const name = Object.entries(m!.groups ?? {}).find(([, v]) => v === g && g !== undefined)?.[0]
        void i
        return { name, value: g }
      }),
    })
    if (m[0] === '') re.lastIndex++
  }
  return { matches }
}

/* ------------------------------ component ------------------------------- */

const SAMPLE_JSON = `{
  "stargate": {
    "status": "operational",
    "dialed": 7,
    "addresses": ["P3X-888", "Abydos"],
    "crew": { "lead": "Carter", "engineer": "O'Neill" }
  }
}`

const SAMPLE_B = `{
  "stargate": {
    "status": "offline",
    "dialed": 8,
    "addresses": ["P3X-888", "Abydos", "Atlantis"],
    "crew": { "lead": "Carter" }
  }
}`

export function JsonStudio() {
  const [pane, setPane] = useState<Pane>('format')

  return (
    <div className="flex h-full flex-col p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Segmented
          value={pane}
          onChange={setPane}
          options={[
            { value: 'format', label: 'Format & validate' },
            { value: 'diff', label: 'Diff' },
            { value: 'regex', label: 'RegEx tester' },
          ]}
        />
        <span className="ml-auto text-[10px] text-[var(--dim)]">everything runs locally — JSON never leaves the tab</span>
      </div>

      {pane === 'format' && <Formatter />}
      {pane === 'diff' && <Differ />}
      {pane === 'regex' && <RegexLab />}
    </div>
  )
}

function Formatter() {
  const [input, setInput] = useState(SAMPLE_JSON)
  const [indent, setIndent] = useState(2)
  const [sortKeys, setSortKeys] = useState(false)
  const deferred = useDeferredValue(input)
  const result = useMemo(() => formatJson(deferred, indent, sortKeys), [deferred, indent, sortKeys])

  const insertSample = () => {
    setInput(SAMPLE_JSON)
  }

  const stats = useMemo(() => {
    if (!result.ok) return null
    return { lines: result.value.split('\n').length, chars: result.value.length }
  }, [result])

  return (
    <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-2">
      <Section title="Input" right={<span className="text-[10px] text-[var(--dim)]">{input.length} chars</span>}>
        <textarea value={input} onChange={(e) => setInput(e.target.value)} className="code-surface h-[380px] rounded p-2" spellCheck={false} placeholder="{ paste JSON or any text }" />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button className="btn btn-xs" onClick={insertSample}>
            <Braces size={10} /> sample
          </button>
          <button className="btn btn-xs" onClick={() => setInput(minifyJson(input))}>
            <Wand2 size={10} /> minify
          </button>
          <button className="btn btn-xs" onClick={() => setInput('')}>
            <Eraser size={10} /> clear
          </button>
          <CopyButton text={result.ok ? result.value : ''} label="copy formatted" />
        </div>
      </Section>

      <Section
        title="Output"
        right={
          result.ok ? (
            <span className="flex items-center gap-1 text-[10px] text-[var(--accent)]">
              <Check size={10} /> valid JSON
            </span>
          ) : (
            <span className="text-[10px] text-[var(--err)]">invalid</span>
          )
        }
      >
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] text-[var(--muted)]">indent</span>
            <input type="range" min={0} max={8} value={indent} onChange={(e) => setIndent(Number(e.target.value))} className="w-24" />
            <span className="text-[10.5px] tabular-nums text-[var(--accent)]">{indent}</span>
          </div>
          <label className="flex items-center gap-1 text-[10.5px] text-[var(--muted)]">
            <input type="checkbox" checked={sortKeys} onChange={(e) => setSortKeys(e.target.checked)} /> sort keys
          </label>
          {stats && <span className="text-[10px] text-[var(--dim)]">{stats.lines} lines · {stats.chars} chars</span>}
        </div>
        {result.ok ? (
          <pre className="m-0 h-[352px] overflow-auto rounded p-2 text-[12px] leading-relaxed" style={{ background: 'var(--bg-deep)', border: '1px solid var(--border-soft)' }}>
            <SyntaxHighlighted json={result.value} />
          </pre>
        ) : (
          <div className="h-[352px] overflow-auto rounded border p-2 text-[11.5px] leading-relaxed" style={{ borderColor: 'color-mix(in srgb, var(--err) 45%, var(--border))', background: 'color-mix(in srgb, var(--err) 7%, transparent)', color: 'var(--err)' }}>
            <p className="mb-1 font-semibold">Parse error</p>
            <p className="break-words">{result.error}</p>
            <p className="mt-2 text-[10.5px] text-[var(--muted)]">Common culprits: trailing commas, single quotes, unquoted keys, or a truncated payload.</p>
          </div>
        )}
      </Section>
    </div>
  )
}

function SyntaxHighlighted({ json }: { json: string }) {
  const tokens = useMemo(() => {
    const out: Array<{ text: string; color: string }> = []
    const re = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(true|false|null)|([{}[\],:])|(\s+)/g
    let last = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(json))) {
      if (m.index > last) out.push({ text: json.slice(last, m.index), color: 'var(--fg)' })
      if (m[1]) out.push({ text: m[1], color: m[2] ? 'var(--accent-2)' : 'var(--accent-3)' })
      if (m[2]) out.push({ text: m[2], color: 'var(--muted)' })
      if (m[3]) out.push({ text: m[3], color: 'var(--warn)' })
      if (m[4]) out.push({ text: m[4], color: 'var(--err)' })
      if (m[5]) out.push({ text: m[5], color: 'var(--muted)' })
      if (m[6]) out.push({ text: m[6], color: 'var(--fg)' })
      last = m.index + m[0].length
    }
    if (last < json.length) out.push({ text: json.slice(last), color: 'var(--fg)' })
    return out
  }, [json])

  return (
    <code style={{ fontFamily: 'inherit' }}>
      {tokens.map((t, i) => (
        <span key={i} style={{ color: t.color }}>
          {t.text}
        </span>
      ))}
    </code>
  )
}

function Differ() {
  const [left, setLeft] = useState(SAMPLE_JSON)
  const [right, setRight] = useState(SAMPLE_B)
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(false)
  const [pretty, setPretty] = useState(true)

  const prepared = useMemo(() => {
    const prep = (text: string) => {
      let t = text
      if (pretty) {
        try {
          t = JSON.stringify(JSON.parse(text), null, 2)
        } catch {
          /* not JSON → diff as text */
        }
      }
      if (ignoreWhitespace) t = t.split('\n').map((l) => l.trim()).filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n')
      return t
    }
    return { a: prep(left), b: prep(right) }
  }, [left, right, ignoreWhitespace, pretty])

  const diff = useMemo(() => diffLines(prepared.a, prepared.b), [prepared])
  const stats = useMemo(() => ({
    added: diff.filter((d) => d.type === 'add').length,
    removed: diff.filter((d) => d.type === 'del').length,
    same: diff.filter((d) => d.type === 'same').length,
  }), [diff])

  // pair up del/add blocks for inline char highlighting
  const rendered = useMemo(() => {
    const rows: Array<
      | { kind: 'line'; type: DiffLine['type']; text: string; lineNo: number; inline?: Array<{ text: string; changed: boolean }> }
      | { kind: 'pair'; left: string; right: string; leftInline: Array<{ text: string; changed: boolean }>; rightInline: Array<{ text: string; changed: boolean }>; leftNo: number; rightNo: number }
    > = []
    let i = 0
    while (i < diff.length) {
      const cur = diff[i]
      if (cur.type === 'same') {
        rows.push({ kind: 'line', type: 'same', text: cur.text, lineNo: cur.lineNo })
        i++
        continue
      }
      // gather a block of dels followed by adds
      const dels: DiffLine[] = []
      const adds: DiffLine[] = []
      while (i < diff.length && diff[i].type === 'del') dels.push(diff[i++])
      while (i < diff.length && diff[i].type === 'add') adds.push(diff[i++])
      const paired = Math.min(dels.length, adds.length)
      for (let k = 0; k < paired; k++) {
        const { left: li, right: ri } = diffChars(dels[k].text, adds[k].text)
        rows.push({ kind: 'pair', left: dels[k].text, right: adds[k].text, leftInline: li, rightInline: ri, leftNo: dels[k].lineNo, rightNo: adds[k].lineNo })
      }
      for (let k = paired; k < dels.length; k++) rows.push({ kind: 'line', type: 'del', text: dels[k].text, lineNo: dels[k].lineNo })
      for (let k = paired; k < adds.length; k++) rows.push({ kind: 'line', type: 'add', text: adds[k].text, lineNo: adds[k].lineNo })
      if (dels.length === 0 && adds.length === 0) i++
    }
    return rows
  }, [diff])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="grid gap-2 md:grid-cols-2">
        <div className="field">
          <label>Original (left)</label>
          <textarea value={left} onChange={(e) => setLeft(e.target.value)} className="code-surface h-28 rounded p-2" spellCheck={false} />
        </div>
        <div className="field">
          <label>Changed (right)</label>
          <textarea value={right} onChange={(e) => setRight(e.target.value)} className="code-surface h-28 rounded p-2" spellCheck={false} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="chip chip-accent">+{stats.added}</span>
        <span className="chip chip-err">−{stats.removed}</span>
        <span className="chip">{stats.same} unchanged</span>
        <label className="ml-2 flex items-center gap-1 text-[10.5px] text-[var(--muted)]">
          <input type="checkbox" checked={pretty} onChange={(e) => setPretty(e.target.checked)} /> pretty-print JSON first
        </label>
        <label className="flex items-center gap-1 text-[10.5px] text-[var(--muted)]">
          <input type="checkbox" checked={ignoreWhitespace} onChange={(e) => setIgnoreWhitespace(e.target.checked)} /> ignore whitespace
        </label>
        <button className="btn btn-xs ml-auto" onClick={() => { setLeft(right); setRight(left) }} title="Swap sides">
          <GitCompare size={10} /> swap
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded border" style={{ borderColor: 'var(--border)', background: 'var(--bg-deep)' }}>
        {rendered.length === 0 ? (
          <Empty>Both sides are empty.</Empty>
        ) : (
          <table className="w-full border-collapse text-[12px]" style={{ fontFamily: 'inherit' }}>
            <tbody>
              {rendered.map((row, idx) =>
                row.kind === 'line' ? (
                  <tr key={idx} style={{ background: row.type === 'add' ? 'color-mix(in srgb, var(--ok) 12%, transparent)' : row.type === 'del' ? 'color-mix(in srgb, var(--err) 12%, transparent)' : undefined }}>
                    <td className="w-10 select-none border-r px-1 text-right align-top text-[10px] text-[var(--dim)]" style={{ borderColor: 'var(--border-soft)' }}>
                      {row.lineNo}
                    </td>
                    <td className="w-4 select-none px-1 align-top" style={{ color: row.type === 'add' ? 'var(--ok)' : row.type === 'del' ? 'var(--err)' : 'var(--dim)' }}>
                      {row.type === 'add' ? '+' : row.type === 'del' ? '−' : ' '}
                    </td>
                    <td className="whitespace-pre-wrap break-all px-1">
                      {row.text || ' '}
                    </td>
                  </tr>
                ) : (
                  <tr key={idx}>
                    <td colSpan={3} className="p-0">
                      <div className="grid grid-cols-2">
                        <div className="flex border-r" style={{ background: 'color-mix(in srgb, var(--err) 11%, transparent)', borderColor: 'var(--border-soft)' }}>
                          <span className="w-10 shrink-0 select-none px-1 text-right text-[10px] text-[var(--dim)]">{row.leftNo}</span>
                          <span className="w-4 shrink-0 text-center" style={{ color: 'var(--err)' }}>−</span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-all px-1">
                            {row.leftInline.map((p, k) => (
                              <span key={k} className={p.changed ? 'hl hl-del' : undefined}>{p.text}</span>
                            ))}
                          </span>
                        </div>
                        <div className="flex" style={{ background: 'color-mix(in srgb, var(--ok) 11%, transparent)' }}>
                          <span className="w-10 shrink-0 select-none px-1 text-right text-[10px] text-[var(--dim)]">{row.rightNo}</span>
                          <span className="w-4 shrink-0 text-center" style={{ color: 'var(--ok)' }}>+</span>
                          <span className="min-w-0 flex-1 whitespace-pre-wrap break-all px-1">
                            {row.rightInline.map((p, k) => (
                              <span key={k} className={p.changed ? 'hl hl-add' : undefined}>{p.text}</span>
                            ))}
                          </span>
                        </div>
                      </div>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

const FLAG_LIST = ['g', 'i', 'm', 's', 'u', 'y'] as const

function RegexLab() {
  const [pattern, setPattern] = useState('(\\w+)@(\\w+\\.\\w+)')
  const [flags, setFlags] = useState('gi')
  const [text, setText] = useState('ping ops@nullbox.dev and hello@example.com — escalate to oncall@stargate.mil if needed.')
  const deferred = useDeferredValue(pattern)
  const result = useMemo(() => runRegex(deferred, flags, text), [deferred, flags, text])

  const toggleFlag = (f: string) => {
    setFlags((prev) => (prev.includes(f) ? prev.replace(f, '') : prev + f))
  }

  const highlighted = useMemo(() => {
    if (!result.matches.length) return [{ text, hit: false }]
    const parts: Array<{ text: string; hit: boolean }> = []
    let cursor = 0
    for (const m of result.matches) {
      if (m.index > cursor) parts.push({ text: text.slice(cursor, m.index), hit: false })
      parts.push({ text: m.value || '␣', hit: true })
      cursor = m.index + m.value.length
      if (m.value === '') cursor++
    }
    if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false })
    return parts
  }, [result.matches, text])

  const cheatSheet = [
    ['\\d \\w \\s', 'digit, word char, whitespace'],
    ['[a-z] [^x]', 'char class, negated class'],
    ['+ * ? {n,m}', 'quantifiers'],
    ['^ $ \\b', 'anchors & word boundary'],
    ['( ) (?<name>…)', 'capture & named group'],
    ['(?=…) (?!…)', 'lookahead'],
    ['/giu', 'flags: global, insensitive, unicode'],
  ]

  return (
    <div className="grid min-h-0 flex-1 gap-3 xl:grid-cols-[1.2fr_1fr]">
      <div className="flex flex-col gap-2">
        <Section title="Pattern">
          <div className="flex items-center gap-1 rounded border px-2 py-1" style={{ borderColor: pattern && result.error ? 'var(--err)' : 'var(--border)', background: 'var(--bg-deep)' }}>
            <span className="text-[14px] text-[var(--dim)]">/</span>
            <input
              value={pattern}
              onChange={(e) => setPattern(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[13px] focus:shadow-none"
              spellCheck={false}
              placeholder="(\w+)@(\w+\.\w+)"
            />
            <span className="text-[14px] text-[var(--dim)]">/</span>
            <span className="text-[12px] text-[var(--accent)]">{flags}</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {FLAG_LIST.map((f) => (
              <button
                key={f}
                onClick={() => toggleFlag(f)}
                className={cx('h-6 w-6 rounded border text-[11px] transition-colors', flags.includes(f) ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border)] text-[var(--dim)]')}
                title={`flag ${f}`}
              >
                {f}
              </button>
            ))}
            <span className="ml-2 text-[10px] text-[var(--dim)]">
              {result.error ? <span className="text-[var(--err)]">{result.error}</span> : `${result.matches.length} match${result.matches.length === 1 ? '' : 'es'}`}
            </span>
          </div>
        </Section>

        <Section title="Test string">
          <textarea value={text} onChange={(e) => setText(e.target.value)} className="code-surface h-32 rounded p-2" spellCheck={false} />
          <div className="mt-2 rounded border p-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words" style={{ borderColor: 'var(--border-soft)', background: 'var(--bg-deep)' }}>
            {highlighted.map((p, i) =>
              p.hit ? (
                <mark key={i} style={{ background: 'color-mix(in srgb, var(--accent) 35%, transparent)', color: 'var(--fg-strong)', borderRadius: 2 }}>
                  {p.text}
                </mark>
              ) : (
                <span key={i}>{p.text}</span>
              ),
            )}
          </div>
        </Section>

        <Section title="Matches & groups">
          {result.matches.length === 0 ? (
            <Empty>{result.error ? 'Fix the pattern to see matches.' : 'No matches yet.'}</Empty>
          ) : (
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
              {result.matches.map((m, i) => (
                <div key={i} className="rounded border px-2 py-1 text-[11px]" style={{ borderColor: 'var(--border-soft)', background: 'var(--panel-2)' }}>
                  <div className="flex items-center gap-2">
                    <span className="chip chip-accent">#{i + 1}</span>
                    <span className="text-[var(--dim)]">@{m.index}</span>
                    <code className="min-w-0 flex-1 truncate text-[var(--accent)]">{m.value || '(empty)'}</code>
                  </div>
                  {m.groups.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {m.groups.map((g, k) => (
                        <span key={k} className="chip">
                          {g.name ? g.name : `$${k + 1}`}: <span className="text-[var(--fg)]">{g.value ?? '∅'}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Section>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Cheat sheet">
          <div className="flex flex-col gap-1">
            {cheatSheet.map(([code, desc]) => (
              <div key={code} className="flex items-baseline gap-2 text-[11px]">
                <code className="shrink-0 text-[var(--accent-2)]">{code}</code>
                <span className="text-[var(--dim)]">{desc}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Quick patterns">
          <div className="flex flex-col gap-1">
            {[
              { label: 'Email', pattern: '[\\w.+-]+@[\\w-]+\\.[\\w.]+', flags: 'gi' },
              { label: 'IPv4', pattern: '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b', flags: 'g' },
              { label: 'URL', pattern: 'https?://[^\\s"\'<>]+', flags: 'gi' },
              { label: 'UUID v4', pattern: '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', flags: 'gi' },
              { label: 'Hex colour', pattern: '#(?:[0-9a-f]{3}){1,2}\\b', flags: 'gi' },
              { label: 'Semver', pattern: '\\bv?\\d+\\.\\d+\\.\\d+(?:-[0-9a-z.-]+)?\\b', flags: 'gi' },
            ].map((p) => (
              <button
                key={p.label}
                onClick={() => {
                  setPattern(p.pattern)
                  setFlags(p.flags)
                }}
                className="flex items-center justify-between rounded border px-2 py-1 text-[11px] transition-colors hover:border-[var(--accent)]"
                style={{ borderColor: 'var(--border)' }}
              >
                <span className="text-[var(--fg)]">{p.label}</span>
                <Regex size={10} className="text-[var(--dim)]" />
              </button>
            ))}
          </div>
        </Section>
      </div>
    </div>
  )
}
