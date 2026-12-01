import { AlertTriangle, ArrowDown, CheckCircle2, Clock, Mail, ShieldAlert, XCircle } from 'lucide-react'
import { useMemo, useState } from 'react'
import { CopyButton, Empty, Section, Stat } from '../../components/controls'
import { cx } from '../../lib/utils'

interface Hop {
  index: number
  from: string
  by: string
  via?: string
  with?: string
  date?: string
  dateMs?: number
  delayMs?: number
  raw: string
}

interface AuthDetail {
  key: string
  value: string
}

interface SenderBlock {
  name: string
  value: string
  suspicious?: boolean
  note?: string
}

interface Report {
  hops: Hop[]
  auth: Record<string, AuthDetail[]>
  authRaw: string[]
  spf: 'pass' | 'fail' | 'softfail' | 'neutral' | 'none' | 'unknown'
  dkim: 'pass' | 'fail' | 'none' | 'unknown'
  dmarc: 'pass' | 'fail' | 'none' | 'unknown'
  from?: string
  replyTo?: string
  returnPath?: string
  subject?: string
  messageId?: string
  date?: string
  anomalies: Array<{ level: 'warn' | 'error' | 'info'; text: string }>
  totalDelayMs: number
  avgDelayMs: number
  fromDomain?: string
  returnDomain?: string
  senderBlocks: SenderBlock[]
  receivedCount: number
}

export function parseHeaders(raw: string): Report {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  // unfold continuation lines
  const unfolded: string[] = []
  for (const line of lines) {
    if (/^[ \t]/.test(line) && unfolded.length) unfolded[unfolded.length - 1] += ' ' + line.trim()
    else if (line.trim()) unfolded.push(line.trim())
  }

  const received: Array<{ raw: string; dateMs?: number; from: string; by: string; via?: string; with?: string; date?: string }> = []
  const authRaw: string[] = []
  const headers = new Map<string, string[]>()

  for (const line of unfolded) {
    const idx = line.indexOf(':')
    if (idx === -1) continue
    const key = line.slice(0, idx).trim().toLowerCase()
    const value = line.slice(idx + 1).trim()
    if (!headers.has(key)) headers.set(key, [])
    headers.get(key)!.push(value)

    if (key === 'received') {
      const fromMatch = value.match(/from\s+([^\s;()]+)/i)
      const byMatch = value.match(/by\s+([^\s;()]+)/i)
      const viaMatch = value.match(/via\s+(\S+)/i)
      const withMatch = value.match(/with\s+(\S+)/i)
      const datePart = value.split(';').slice(1).join(';').trim()
      const dateMs = datePart ? Date.parse(datePart) : NaN
      received.push({
        raw: value,
        dateMs: Number.isNaN(dateMs) ? undefined : dateMs,
        date: datePart,
        from: fromMatch?.[1] ?? '—',
        by: byMatch?.[1] ?? '—',
        via: viaMatch?.[1],
        with: withMatch?.[1],
      })
    }
    if (key === 'authentication-results' || key === 'arc-authentication-results' || key === 'received-spf') authRaw.push(value)
  }

  const hops: Hop[] = received.map((r, i) => ({ index: i + 1, ...r }))
  // Received headers are newest-first: hop i was delivered after hop i+1
  for (let i = 0; i < hops.length - 1; i++) {
    const newer = hops[i]
    const older = hops[i + 1]
    if (newer.dateMs && older.dateMs) newer.delayMs = Math.max(0, newer.dateMs - older.dateMs)
  }

  const finalDate = hops[0]?.dateMs
  const initialDate = hops[hops.length - 1]?.dateMs
  const totalDelayMs = finalDate && initialDate ? Math.max(0, finalDate - initialDate) : 0

  const authBlob = authRaw.join(' \n ').toLowerCase()
  const pickVerdict = (re: RegExp): 'pass' | 'fail' | 'softfail' | 'neutral' | 'none' | 'unknown' => {
    const m = authBlob.match(re)
    if (!m) return 'none'
    const v = m[1]
    if (v === 'pass') return 'pass'
    if (v === 'fail') return 'fail'
    if (v === 'softfail') return 'softfail'
    if (v === 'neutral') return 'neutral'
    return 'unknown'
  }

  const spf = pickVerdict(/spf=(\w+)/)
  const dkim = pickVerdict(/dkim=(\w+)/) === 'pass' ? 'pass' : authBlob.includes('dkim=pass') ? 'pass' : authBlob.includes('dkim=fail') ? 'fail' : 'none'
  const dmarcFromResults = pickVerdict(/dmarc=(\w+)/)
  const dmarc = dmarcFromResults !== 'none' ? (dmarcFromResults as Report['dmarc']) : 'none'

  const auth: Record<string, AuthDetail[]> = {}
  for (const value of authRaw) {
    const key = value.split(/\s+/)[0] ?? 'auth'
    auth[key] = value
      .split(';')
      .slice(1)
      .map((p) => {
        const [k, ...rest] = p.trim().split('=')
        return { key: k.trim(), value: rest.join('=').trim() }
      })
  }

  const first = (k: string) => headers.get(k)?.[0]
  const from = first('from')
  const replyTo = first('reply-to')
  const returnPath = first('return-path')
  const subject = first('subject')
  const messageId = first('message-id')
  const date = first('date')

  const extractAddr = (value?: string) => value?.match(/<([^>]+)>/)?.[1] ?? value?.match(/[\w.+-]+@[\w.-]+\.\w+/)?.[0]
  const domainOf = (addr?: string) => addr?.split('@')[1]?.toLowerCase()

  const fromAddr = extractAddr(from)
  const returnAddr = extractAddr(returnPath)
  const fromDomain = domainOf(fromAddr)
  const returnDomain = domainOf(returnAddr)

  const anomalies: Report['anomalies'] = []
  if (fromDomain && returnDomain && fromDomain !== returnDomain)
    anomalies.push({
      level: 'warn',
      text: `From domain (${fromDomain}) does not match Return-Path domain (${returnDomain}) — common in bulk senders, but a red flag when unexpected.`,
    })
  if (replyTo && from && extractAddr(replyTo) !== fromAddr)
    anomalies.push({ level: 'warn', text: `Reply-To (${extractAddr(replyTo)}) differs from From (${fromAddr ?? 'unknown'}).` })
  if (spf === 'fail') anomalies.push({ level: 'error', text: 'SPF failed — the sending IP is not authorised for that domain.' })
  if (spf === 'softfail') anomalies.push({ level: 'warn', text: 'SPF softfailed — the sender is probably not authorised.' })
  if (dkim === 'fail') anomalies.push({ level: 'error', text: 'DKIM signature failed — the message may have been altered in transit.' })
  if (dmarc === 'fail') anomalies.push({ level: 'error', text: 'DMARC failed — the message does not align with the domain’s policy.' })
  if (spf === 'none' && dkim === 'none' && dmarc === 'none')
    anomalies.push({ level: 'warn', text: 'No authentication results found — the message may be unsigned or headers were stripped.' })
  if (!returnPath) anomalies.push({ level: 'info', text: 'No Return-Path header — unusual for mail delivered by a real MTA.' })

  const bigDelay = hops.find((h) => (h.delayMs ?? 0) > 5 * 60_000)
  if (bigDelay) anomalies.push({ level: 'warn', text: `Hop #${bigDelay.index} took ${Math.round((bigDelay.delayMs ?? 0) / 60000)} minutes — possible greylisting or queue backlog.` })

  const badClock = hops.find((h) => (h.delayMs ?? 0) < 0)
  if (badClock) anomalies.push({ level: 'error', text: `Hop #${badClock.index} appears to have travelled back in time — the clocks on the relays disagree (possible spoofing).` })

  if (/x-php-originating-script|php\/|smtp\.mail\.\w+local/i.test(raw))
    anomalies.push({ level: 'info', text: 'Headers hint at PHP mail() — a common sign of a compromised shared host or spam script.' })

  const fromAuthDomain = authBlob.match(/smtp\.mailfrom=([^\s;]+)/)?.[1]
  if (fromAuthDomain && returnDomain && !fromAuthDomain.includes(returnDomain))
    anomalies.push({ level: 'warn', text: `SMTP.MAILFROM (${fromAuthDomain}) disagrees with Return-Path domain (${returnDomain}).` })

  return {
    hops,
    auth,
    authRaw,
    spf,
    dkim,
    dmarc,
    from,
    replyTo,
    returnPath,
    subject,
    messageId,
    date,
    anomalies,
    totalDelayMs,
    avgDelayMs: hops.length > 1 ? totalDelayMs / Math.max(1, hops.length - 1) : 0,
    fromDomain,
    returnDomain,
    senderBlocks: [
      { name: 'From', value: from ?? '—', note: fromDomain },
      { name: 'Reply-To', value: replyTo ?? '—', suspicious: Boolean(replyTo && extractAddr(replyTo) !== fromAddr) },
      { name: 'Return-Path', value: returnPath ?? '—', note: returnDomain, suspicious: Boolean(returnDomain && fromDomain && returnDomain !== fromDomain) },
      { name: 'Subject', value: subject ?? '—' },
      { name: 'Date', value: date ?? '—' },
      { name: 'Message-ID', value: messageId ?? '—' },
    ],
    receivedCount: received.length,
  }
}

const SAMPLE = `Delivered-To: you@example.com
Received: from mx.example.com (mx.example.com [198.51.100.22])
        by inbox.example.com with LMTP id x1F2
        for <you@example.com>; Tue, 3 Mar 2026 09:14:11 +0000
Authentication-Results: mx.example.com;
       spf=pass smtp.mailfrom=mailer.newsletter.io;
       dkim=pass header.d=newsletter.io;
       dmarc=pass (p=quarantine sp=quarantine) header.from=newsletter.io
Received: from mailer.newsletter.io (mailer.newsletter.io [203.0.113.9])
        by mx.example.com with ESMTPS id u9;
        Tue, 3 Mar 2026 09:14:02 +0000
Received: from batch01 (unknown [10.0.0.4])
        by mailer.newsletter.io with SMTP id zz;
        Tue, 3 Mar 2026 08:49:40 +0000
From: "Newsletter Digest" <digest@newsletter.io>
Reply-To: support@reply.newsletter.io
Return-Path: <bounce@mailer.newsletter.io>
Subject: Your weekly digest
Message-ID: <9f2c@newsletter.io>
Date: Tue, 3 Mar 2026 08:49:31 +0000`

export function EmailInspector() {
  const [raw, setRaw] = useState(SAMPLE)
  const report = useMemo(() => parseHeaders(raw), [raw])

  const verdictColor = (v: string) =>
    v === 'pass' ? 'var(--accent)' : v === 'fail' ? 'var(--err)' : v === 'softfail' ? 'var(--warn)' : 'var(--dim)'

  return (
    <div className="grid gap-3 p-3 xl:grid-cols-[minmax(320px,1fr)_1.25fr]">
      <div className="flex flex-col gap-3">
        <Section title="Raw headers" right={<span className="text-[10px] text-[var(--dim)]">parsed locally · never uploaded</span>}>
          <textarea
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            className="code-surface h-[300px] rounded p-2"
            placeholder="Paste the full email source (Show original → copy)…"
            spellCheck={false}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button className="btn btn-xs" onClick={() => setRaw(SAMPLE)}>
              load sample
            </button>
            <button className="btn btn-xs" onClick={() => setRaw('')}>
              clear
            </button>
            <CopyButton text={raw} label="copy headers" />
          </div>
        </Section>

        <Section title="Authentication verdicts">
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { k: 'SPF', v: report.spf },
              { k: 'DKIM', v: report.dkim },
              { k: 'DMARC', v: report.dmarc },
            ].map(({ k, v }) => (
              <div key={k} className="rounded border px-2 py-2 text-center" style={{ borderColor: verdictColor(v) }}>
                <div className="text-[9.5px] uppercase tracking-wider text-[var(--dim)]">{k}</div>
                <div className="flex items-center justify-center gap-1 text-[13px]" style={{ color: verdictColor(v) }}>
                  {v === 'pass' ? <CheckCircle2 size={12} /> : v === 'fail' ? <XCircle size={12} /> : <AlertTriangle size={12} />}
                  {v}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Stat label="hops" value={report.receivedCount} />
            <Stat label="total delay" value={formatDelay(report.totalDelayMs)} accent={report.totalDelayMs > 60000} />
          </div>
        </Section>

        <Section title="Anomalies">
          {report.anomalies.length === 0 ? (
            <p className="text-[11px] text-[var(--accent)]">✓ Nothing suspicious detected in these headers.</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {report.anomalies.map((a, i) => (
                <li
                  key={i}
                  className={cx('flex gap-1.5 rounded border p-1.5 text-[11px] leading-relaxed', '')}
                  style={{
                    borderColor: a.level === 'error' ? 'color-mix(in srgb, var(--err) 45%, var(--border))' : a.level === 'warn' ? 'color-mix(in srgb, var(--warn) 45%, var(--border))' : 'var(--border-soft)',
                    background: a.level === 'error' ? 'color-mix(in srgb, var(--err) 8%, transparent)' : a.level === 'warn' ? 'color-mix(in srgb, var(--warn) 7%, transparent)' : 'var(--panel-2)',
                  }}
                >
                  {a.level === 'error' ? (
                    <ShieldAlert size={12} className="mt-0.5 shrink-0 text-[var(--err)]" />
                  ) : a.level === 'warn' ? (
                    <AlertTriangle size={12} className="mt-0.5 shrink-0 text-[var(--warn)]" />
                  ) : (
                    <Mail size={12} className="mt-0.5 shrink-0 text-[var(--accent-2)]" />
                  )}
                  <span className="text-[var(--fg)]">{a.text}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      <div className="flex flex-col gap-3">
        <Section title="Envelope & sender">
          <div className="flex flex-col gap-1">
            {report.senderBlocks.map((b) => (
              <div key={b.name} className="flex gap-2 border-b py-1 text-[11px] last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
                <span className="w-24 shrink-0 text-[var(--muted)]">{b.name}</span>
                <span className={cx('min-w-0 flex-1 break-all', b.suspicious ? 'text-[var(--warn)]' : 'text-[var(--fg)]')}>
                  {b.value}
                  {b.suspicious && ' ⚠'}
                </span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Hop timeline" right={<span className="text-[10px] text-[var(--dim)]">newest → oldest</span>}>
          {report.hops.length === 0 ? (
            <Empty>No Received headers parsed yet.</Empty>
          ) : (
            <div className="flex flex-col">
              {report.hops.map((hop, i) => {
                const slow = (hop.delayMs ?? 0) > 60_000
                return (
                  <div key={hop.index}>
                    <div className="rounded border p-2" style={{ borderColor: slow ? 'color-mix(in srgb, var(--warn) 50%, var(--border))' : 'var(--border-soft)', background: 'var(--panel-2)' }}>
                      <div className="mb-1 flex items-center gap-2 text-[10.5px]">
                        <span className="chip chip-accent">hop {hop.index}</span>
                        {hop.with && <span className="chip">{hop.with}</span>}
                        {hop.delayMs != null && (
                          <span className={cx('ml-auto flex items-center gap-1 tabular-nums', slow ? 'text-[var(--warn)]' : 'text-[var(--dim)]')}>
                            <Clock size={10} /> {formatDelay(hop.delayMs)}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-col gap-0.5 text-[11px]">
                        <span className="break-all text-[var(--muted)]">
                          <span className="text-[var(--dim)]">from </span>
                          <span className="text-[var(--fg)]">{hop.from}</span>
                        </span>
                        <span className="break-all text-[var(--muted)]">
                          <span className="text-[var(--dim)]">by </span>
                          <span className="text-[var(--fg)]">{hop.by}</span>
                        </span>
                        {hop.date && <span className="text-[10px] text-[var(--dim)]">{hop.date}</span>}
                      </div>
                    </div>
                    {i < report.hops.length - 1 && <ArrowDown size={12} className="mx-auto my-0.5 text-[var(--dim)]" />}
                  </div>
                )
              })}
            </div>
          )}
        </Section>

        <Section title="Raw auth results">
          {report.authRaw.length === 0 ? (
            <p className="text-[11px] text-[var(--dim)]">No Authentication-Results / Received-SPF headers found.</p>
          ) : (
            <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded p-2 text-[10.5px] text-[var(--muted)]" style={{ background: 'var(--bg-deep)' }}>
              {report.authRaw.join('\n\n')}
            </pre>
          )}
        </Section>
      </div>
    </div>
  )
}

function formatDelay(ms: number): string {
  if (!ms || ms < 0) return '—'
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const mins = Math.floor(ms / 60_000)
  if (mins < 60) return `${mins}m ${Math.round((ms % 60_000) / 1000)}s`
  return `${Math.floor(mins / 60)}h ${mins % 60}m`
}
