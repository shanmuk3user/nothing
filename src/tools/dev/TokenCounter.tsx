import { Calculator, EyeOff, Scissors, ShieldCheck, Sparkles } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { CopyButton, Row, Section, Stat } from '../../components/controls'
import { formatNumber } from '../../lib/utils'

interface Model {
  id: string
  name: string
  vendor: 'OpenAI' | 'Anthropic' | 'Google'
  context: number
  /** avg chars per token, derived from the tokenizer family */
  charsPerToken: number
  inputPer1M: number
  outputPer1M: number
}

const MODELS: Model[] = [
  { id: 'gpt-4o', name: 'GPT-4o', vendor: 'OpenAI', context: 128_000, charsPerToken: 3.8, inputPer1M: 2.5, outputPer1M: 10 },
  { id: 'gpt-4o-mini', name: 'GPT-4o mini', vendor: 'OpenAI', context: 128_000, charsPerToken: 3.8, inputPer1M: 0.15, outputPer1M: 0.6 },
  { id: 'o3', name: 'o3', vendor: 'OpenAI', context: 200_000, charsPerToken: 3.8, inputPer1M: 2, outputPer1M: 8 },
  { id: 'claude-opus', name: 'Claude Opus', vendor: 'Anthropic', context: 200_000, charsPerToken: 3.6, inputPer1M: 15, outputPer1M: 75 },
  { id: 'claude-sonnet', name: 'Claude Sonnet', vendor: 'Anthropic', context: 200_000, charsPerToken: 3.6, inputPer1M: 3, outputPer1M: 15 },
  { id: 'claude-haiku', name: 'Claude Haiku', vendor: 'Anthropic', context: 200_000, charsPerToken: 3.6, inputPer1M: 0.8, outputPer1M: 4 },
  { id: 'gemini-pro', name: 'Gemini 2.5 Pro', vendor: 'Google', context: 1_048_576, charsPerToken: 4.0, inputPer1M: 1.25, outputPer1M: 10 },
  { id: 'gemini-flash', name: 'Gemini 2.5 Flash', vendor: 'Google', context: 1_048_576, charsPerToken: 4.0, inputPer1M: 0.3, outputPer1M: 2.5 },
  { id: 'llama-70b', name: 'Llama 3.3 70B', vendor: 'OpenAI', context: 128_000, charsPerToken: 3.9, inputPer1M: 0.6, outputPer1M: 0.9 },
]

/** Heuristic token estimators — good to within ~10% for English and code. */
function estimateTokens(text: string, charsPerToken: number): number {
  if (!text) return 0
  // word + punctuation heuristic blended with a chars/token heuristic
  const words = text.match(/\S+/g)?.length ?? 0
  const punct = (text.match(/[^\w\s]/g)?.length ?? 0) * 0.55
  const byWords = words * 1.32 + punct
  const byChars = text.length / charsPerToken
  // CJK / emoji are token-heavy
  const wide = (text.match(/[\u3000-\u9fff\uac00-\ud7af\u{1F300}-\u{1FAFF}]/gu)?.length ?? 0) * 1.6
  return Math.round(Math.max(byWords, byChars * 0.92) + wide)
}

const PII_PATTERNS: Array<{ id: string; label: string; re: RegExp; mask: string }> = [
  { id: 'email', label: 'Email addresses', re: /[\w.+-]+@[\w-]+\.[\w.-]+/g, mask: '[EMAIL]' },
  { id: 'ipv4', label: 'IPv4 addresses', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/g, mask: '[IP]' },
  { id: 'ipv6', label: 'IPv6 addresses', re: /\b(?:[a-f0-9]{1,4}:){2,7}[a-f0-9]{1,4}\b/gi, mask: '[IP]' },
  { id: 'phone', label: 'Phone numbers', re: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3}[\s.-]?\d{3,4}[\s.-]?\d{2,4}/g, mask: '[PHONE]' },
  { id: 'card', label: 'Credit card numbers', re: /\b(?:\d[ -]?){13,19}\b/g, mask: '[CARD]' },
  { id: 'ssn', label: 'US SSN', re: /\b\d{3}-\d{2}-\d{4}\b/g, mask: '[SSN]' },
  { id: 'iban', label: 'IBAN', re: /\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, mask: '[IBAN]' },
  { id: 'jwt', label: 'JWT tokens', re: /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, mask: '[JWT]' },
  { id: 'apikey', label: 'API keys (sk-…, ghp_…)', re: /\b(?:sk|pk|ghp|gho|xox[baprs])[-_][A-Za-z0-9_-]{16,}\b/g, mask: '[API_KEY]' },
  { id: 'uuid', label: 'UUIDs', re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, mask: '[UUID]' },
]

function luhnValid(digits: string): boolean {
  const nums = digits.replace(/\D/g, '')
  if (nums.length < 13) return false
  let sum = 0
  let alt = false
  for (let i = nums.length - 1; i >= 0; i--) {
    let n = Number(nums[i])
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

const SAMPLE = `Hi team, quick snippet from the incident.

Customer: Alice Zhang <alice.zhang@acme-corp.com>
Callback: +1 (415) 555-0132
Card on file: 4242 4242 4242 4242
Internal host: 10.24.8.51 and 2001:0db8:85a3:0000:0000:8a2e:0370:7334
SSN reference: 078-05-1120
Temp key: sk-proj-9fJ2kLm4OpQr7sTuVwXyZ123456

Repro steps:
1. POST /v1/charge with the payload below
2. Watch the retry loop spin for ~4 minutes
3. Roll back with kubectl rollout undo deploy/payments`

export function TokenCounter() {
  const [text, setText] = useState(SAMPLE)
  const [modelId, setModelId] = useState('gpt-4o')
  const [outputRatio, setOutputRatio] = useState(0.5)
  const [scrubbed, setScrubbed] = useState<string | null>(null)
  const [enabled, setEnabled] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(PII_PATTERNS.map((p) => [p.id, true])),
  )
  const deferred = useDeferredValue(text)

  const model = MODELS.find((m) => m.id === modelId) ?? MODELS[0]

  const counts = useMemo(() => {
    const chars = deferred.length
    const words = deferred.trim() ? deferred.trim().split(/\s+/).length : 0
    const lines = deferred ? deferred.split('\n').length : 0
    const sentences = deferred.match(/[^.!?]+[.!?]+/g)?.length ?? 0
    const tokens = estimateTokens(deferred, model.charsPerToken)
    return { chars, words, lines, sentences, tokens }
  }, [deferred, model.charsPerToken])

  const perModel = useMemo(
    () =>
      MODELS.map((m) => {
        const tokens = estimateTokens(deferred, m.charsPerToken)
        return {
          model: m,
          tokens,
          usage: tokens / m.context,
          inputCost: (tokens / 1_000_000) * m.inputPer1M,
          outputTokens: Math.round(tokens * outputRatio),
          outputCost: ((tokens * outputRatio) / 1_000_000) * m.outputPer1M,
        }
      }),
    [deferred, outputRatio],
  )

  const findings = useMemo(() => {
    const results: Array<{ id: string; label: string; mask: string; hits: string[] }> = []
    for (const p of PII_PATTERNS) {
      const found = Array.from(deferred.matchAll(p.re)).map((m) => m[0])
      const filtered = p.id === 'card' ? found.filter((f) => luhnValid(f)) : found
      if (filtered.length) results.push({ id: p.id, label: p.label, mask: p.mask, hits: filtered })
    }
    return results
  }, [deferred])

  const doScrub = () => {
    let out = deferred
    for (const p of PII_PATTERNS) {
      if (!enabled[p.id]) continue
      out = out.replace(p.re, (match) => {
        if (p.id === 'card' && !luhnValid(match)) return match
        return p.mask
      })
    }
    setScrubbed(out)
  }

  const activeCost = perModel.find((p) => p.model.id === model.id)

  return (
    <div className="grid gap-3 p-3 xl:grid-cols-[1.15fr_1fr]">
      <div className="flex flex-col gap-3">
        <Section
          title="Prompt / text"
          right={
            <span className="text-[10px] text-[var(--dim)]">
              {formatNumber(counts.tokens)} tokens · {formatNumber(counts.chars)} chars
            </span>
          }
        >
          <textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setScrubbed(null)
            }}
            className="code-surface h-[300px] rounded p-2"
            placeholder="Paste a prompt, document or chat log…"
            spellCheck={false}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button className="btn btn-xs" onClick={() => setText(SAMPLE)}>
              load sample
            </button>
            <button className="btn btn-xs" onClick={() => { setText(''); setScrubbed(null) }}>
              clear
            </button>
            <CopyButton text={text} label="copy input" />
          </div>
        </Section>

        <Section title="PII scrubber" right={<span className="chip chip-accent">local only</span>}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            {PII_PATTERNS.map((p) => {
              const hitCount = findings.find((f) => f.id === p.id)?.hits.length ?? 0
              return (
                <label key={p.id} className="flex cursor-pointer items-center gap-1.5 text-[11px]" style={{ color: hitCount ? 'var(--fg)' : 'var(--dim)' }}>
                  <input type="checkbox" checked={enabled[p.id] ?? true} onChange={(e) => setEnabled((prev) => ({ ...prev, [p.id]: e.target.checked }))} />
                  <span className="min-w-0 flex-1 truncate">{p.label}</span>
                  {hitCount > 0 && <span className="chip chip-warn">{hitCount}</span>}
                </label>
              )
            })}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <button className="btn btn-xs btn-primary" onClick={doScrub} disabled={findings.length === 0}>
              <Scissors size={10} /> redact {findings.reduce((a, f) => a + f.hits.length, 0)} item(s)
            </button>
            {scrubbed && <CopyButton text={scrubbed} label="copy scrubbed" />}
            <span className="ml-auto flex items-center gap-1 text-[10px] text-[var(--dim)]">
              <ShieldCheck size={10} /> card numbers are Luhn-verified
            </span>
          </div>

          {findings.length > 0 && (
            <div className="mt-2 flex max-h-28 flex-col gap-1 overflow-y-auto">
              {findings.map((f) => (
                <div key={f.id} className="flex items-center gap-1.5 text-[10.5px]">
                  <span className="chip chip-err shrink-0">{f.mask}</span>
                  <span className="truncate text-[var(--dim)]">{f.hits.slice(0, 3).join(', ')}{f.hits.length > 3 ? ` +${f.hits.length - 3}` : ''}</span>
                </div>
              ))}
            </div>
          )}

          {scrubbed && (
            <div className="mt-2">
              <p className="mb-1 flex items-center gap-1 text-[10px] text-[var(--accent)]">
                <EyeOff size={10} /> redacted output
              </p>
              <textarea readOnly value={scrubbed} className="code-surface h-28 rounded p-2" />
            </div>
          )}

          {findings.length === 0 && <p className="mt-2 flex items-center gap-1 text-[10.5px] text-[var(--accent)]"><Sparkles size={10} /> no PII patterns detected in this text</p>}
        </Section>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Counts">
          <div className="grid grid-cols-2 gap-1.5">
            <Stat label="tokens (est.)" value={formatNumber(counts.tokens)} accent />
            <Stat label="words" value={formatNumber(counts.words)} />
            <Stat label="characters" value={formatNumber(counts.chars)} />
            <Stat label="lines" value={formatNumber(counts.lines)} />
            <Stat label="sentences" value={formatNumber(counts.sentences)} />
            <Stat label="context used" value={`${((activeCost?.usage ?? 0) * 100).toFixed(2)}%`} />
          </div>
          <div className="mt-2">
            <div className="h-2 w-full overflow-hidden rounded-sm" style={{ background: 'var(--border)' }}>
              <div
                className="h-full transition-[width]"
                style={{
                  width: `${Math.min(100, (activeCost?.usage ?? 0) * 100)}%`,
                  background: (activeCost?.usage ?? 0) > 0.9 ? 'var(--err)' : (activeCost?.usage ?? 0) > 0.6 ? 'var(--warn)' : 'var(--accent)',
                }}
              />
            </div>
            <p className="mt-1 text-[10px] text-[var(--dim)]">
              {formatNumber(counts.tokens)} / {formatNumber(model.context)} tokens of {model.name}’s window
            </p>
          </div>
        </Section>

        <Section title="Model & cost">
          <div className="field mb-2">
            <label>Model</label>
            <select value={modelId} onChange={(e) => setModelId(e.target.value)} className="w-full text-[12px]">
              {['OpenAI', 'Anthropic', 'Google'].map((vendor) => (
                <optgroup key={vendor} label={vendor}>
                  {MODELS.filter((m) => m.vendor === vendor).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {formatNumber(m.context)} ctx
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <Row label={`Output ratio · ${(outputRatio * 100).toFixed(0)}%`}>
            <input type="range" min={0.05} max={3} step={0.05} value={outputRatio} onChange={(e) => setOutputRatio(Number(e.target.value))} className="w-24" />
          </Row>
          {activeCost && (
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <Stat label="input cost" value={`$${activeCost.inputCost.toFixed(4)}`} />
              <Stat label="output cost" value={`$${activeCost.outputCost.toFixed(4)}`} />
              <Stat label="total / call" value={`$${(activeCost.inputCost + activeCost.outputCost).toFixed(4)}`} accent />
              <Stat label="×1,000 calls" value={`$${((activeCost.inputCost + activeCost.outputCost) * 1000).toFixed(2)}`} />
            </div>
          )}
          <p className="mt-1.5 text-[10px] leading-relaxed text-[var(--dim)]">
            Pricing reflects public list rates at time of writing (USD per 1M tokens). Token counts are heuristic —
            always confirm with the provider&apos;s tokenizer for billing-critical work.
          </p>
        </Section>

        <Section title="Cross-model comparison">
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-[var(--dim)]">
                  <th className="py-1">model</th>
                  <th className="py-1 text-right">tokens</th>
                  <th className="py-1 text-right">ctx</th>
                  <th className="py-1 text-right">cost</th>
                </tr>
              </thead>
              <tbody>
                {perModel.map((row) => (
                  <tr
                    key={row.model.id}
                    onClick={() => setModelId(row.model.id)}
                    className="cursor-pointer border-t transition-colors hover:bg-[var(--panel-2)]"
                    style={{ borderColor: 'var(--border-soft)', background: row.model.id === modelId ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : undefined }}
                  >
                    <td className="py-1 pr-1">
                      <span className="block truncate text-[var(--fg)]">{row.model.name}</span>
                      <span className="text-[9.5px] text-[var(--dim)]">{row.model.vendor}</span>
                    </td>
                    <td className="py-1 text-right tabular-nums text-[var(--fg)]">{formatNumber(row.tokens)}</td>
                    <td className="py-1 text-right tabular-nums" style={{ color: row.usage > 0.9 ? 'var(--err)' : row.usage > 0.6 ? 'var(--warn)' : 'var(--dim)' }}>
                      {(row.usage * 100).toFixed(1)}%
                    </td>
                    <td className="py-1 text-right tabular-nums text-[var(--accent)]">${(row.inputCost + row.outputCost).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <p className="flex items-center gap-1 px-1 text-[10px] text-[var(--dim)]">
          <Calculator size={10} /> Nothing is sent anywhere. Character counts happen in-memory.
        </p>
      </div>
    </div>
  )
}
