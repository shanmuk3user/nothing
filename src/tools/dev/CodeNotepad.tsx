import { Download, Eye, Play, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CopyButton, Section } from '../../components/controls'
import { useLocalStorage } from '../../lib/hooks'
import { cx, downloadText, randomId } from '../../lib/utils'

type Lang = 'html' | 'js' | 'css' | 'json' | 'markdown' | 'text'

interface Tab {
  id: string
  name: string
  lang: Lang
  content: string
}

const LANGS: Array<{ value: Lang; label: string }> = [
  { value: 'html', label: 'HTML' },
  { value: 'js', label: 'JavaScript' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'text', label: 'Plain text' },
]

const LANG_COLOR: Record<Lang, string> = {
  html: '#e34c26',
  js: '#f1e05a',
  css: '#563d7c',
  json: '#cbcb41',
  markdown: '#519aba',
  text: '#8b949e',
}

const STARTER: string = `<!doctype html>
<html>
  <head>
    <style>
      body { background:#0d1117; color:#c9d1d9; font-family: ui-monospace, monospace;
             display:grid; place-items:center; height:100vh; margin:0; }
      h1 { color:#39d353; letter-spacing:.08em; }
      button { background:#161c25; color:#39d353; border:1px solid #263041;
               padding:8px 14px; border-radius:4px; cursor:pointer; font:inherit; }
      button:hover { background:#1c2430; }
    </style>
  </head>
  <body>
    <div style="text-align:center">
      <h1>hello, sandbox</h1>
      <p>Edit the code on the left — the preview reloads on ⌘/Ctrl+Enter.</p>
      <button id="b">click me</button>
    </div>
    <script>
      let n = 0;
      document.getElementById('b').onclick = () => {
        n++;
        console.log('clicks:', n);
        document.getElementById('b').textContent = 'clicked ' + n + '×';
      };
      console.info('sandbox booted', new Date().toLocaleTimeString());
    </script>
  </body>
</html>`

const DEFAULT_TABS: Tab[] = [
  { id: 'tab-1', name: 'scratch.html', lang: 'html', content: STARTER },
  { id: 'tab-2', name: 'notes.md', lang: 'markdown', content: '# scratch pad\n\n- autosaves to localStorage\n- ⌘/Ctrl + Enter runs the sandbox\n- per-tab language selector\n' },
]

export function CodeNotepad() {
  const [tabs, setTabs] = useLocalStorage<Tab[]>('notepad:tabs', DEFAULT_TABS)
  const [activeId, setActiveId] = useLocalStorage('notepad:active', 'tab-1')
  const [autoRun, setAutoRun] = useLocalStorage('notepad:autoRun', false)
  const [srcDoc, setSrcDoc] = useState('')
  const [logs, setLogs] = useState<Array<{ level: string; text: string }>>([])
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]
  const gutterRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!tabs.find((t) => t.id === activeId) && tabs[0]) setActiveId(tabs[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs])

  const updateActive = useCallback(
    (patch: Partial<Tab>) => {
      setTabs((prev) => prev.map((t) => (t.id === active?.id ? { ...t, ...patch } : t)))
      setSavedAt(new Date().toLocaleTimeString())
    },
    [active?.id, setTabs],
  )

  const addTab = () => {
    const id = randomId()
    const n = tabs.length + 1
    setTabs((prev) => [...prev, { id, name: `untitled-${n}.js`, lang: 'js', content: '// new tab\n' }])
    setActiveId(id)
  }

  const closeTab = (id: string) => {
    setTabs((prev) => (prev.length === 1 ? prev : prev.filter((t) => t.id !== id)))
    if (id === activeId) {
      const remaining = tabs.filter((t) => t.id !== id)
      if (remaining[0]) setActiveId(remaining[0].id)
    }
  }

  const run = useCallback(() => {
    if (!active) return
    setLogs([])
    let html = active.content
    if (active.lang === 'js') html = `<body style="background:#0d1117;color:#c9d1d9;font-family:ui-monospace,monospace;padding:12px"><script>${active.content}<\/script></body>`
    else if (active.lang === 'css') html = `<style>${active.content}</style><body style="font-family:ui-monospace,monospace;padding:12px"><h1>h1</h1><p>paragraph <a href="#">link</a></p><button>button</button></body>`
    else if (active.lang === 'json') {
      try {
        const pretty = JSON.stringify(JSON.parse(active.content), null, 2)
        html = `<pre style="background:#0d1117;color:#c9d1d9;padding:12px;font-family:ui-monospace,monospace">${escapeHtml(pretty)}</pre>`
        setLogs([{ level: 'info', text: 'valid JSON ✓ — pretty printed in preview' }])
      } catch (err) {
        html = `<pre style="background:#2d1214;color:#f85149;padding:12px;font-family:ui-monospace,monospace">${escapeHtml(String(err))}</pre>`
        setLogs([{ level: 'error', text: String(err) }])
      }
    }

    const bridge = `<script>
      (function(){
        var send=function(level,args){
          try{ parent.postMessage({__nullbox:'console',level:level,text:Array.from(args).map(function(a){
            if(typeof a==='object'){try{return JSON.stringify(a)}catch(e){return String(a)}}
            return String(a)
          }).join(' ')} ,'*') }catch(e){}
        };
        ['log','info','warn','error','debug'].forEach(function(lv){
          var orig=console[lv].bind(console);
          console[lv]=function(){ send(lv,arguments); orig.apply(console,arguments) };
        });
        window.addEventListener('error',function(e){ send('error',[e.message+' (line '+e.lineno+')']) });
        window.addEventListener('unhandledrejection',function(e){ send('error',['Unhandled rejection: '+e.reason]) });
      })();
    <\/script>`
    setSrcDoc(bridge + html)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id, active?.content, active?.lang])

  // collect console messages from the sandboxed iframe
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { __nullbox?: string; level?: string; text?: string }
      if (!data || data.__nullbox !== 'console') return
      setLogs((prev) => [...prev.slice(-120), { level: data.level ?? 'log', text: data.text ?? '' }])
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  // run on mount so the preview is never empty
  useEffect(() => {
    if (!srcDoc) run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // debounced auto-run
  useEffect(() => {
    if (!autoRun) return
    const id = setTimeout(run, 700)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.content, autoRun])

  const keyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      run()
      return
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const ta = e.currentTarget
      const { selectionStart: s, selectionEnd: en, value } = ta
      const next = value.slice(0, s) + '  ' + value.slice(en)
      updateActive({ content: next })
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = s + 2
      })
    }
  }

  const lines = useMemo(() => (active?.content.split('\n').length ?? 1), [active?.content])
  const stats = useMemo(() => {
    const text = active?.content ?? ''
    return { chars: text.length, words: text.trim() ? text.trim().split(/\s+/).length : 0 }
  }, [active?.content])

  return (
    <div className="flex h-full min-h-[560px] flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 rounded border p-1" style={{ borderColor: 'var(--border)', background: 'var(--panel-2)' }}>
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={cx(
                'group flex shrink-0 items-center gap-1.5 rounded border px-2 py-1 text-[11.5px] transition-colors',
                tab.id === active?.id
                  ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--fg-strong)]'
                  : 'border-transparent text-[var(--muted)] hover:bg-[var(--panel-3)]',
              )}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: LANG_COLOR[tab.lang] }} />
              <button onClick={() => setActiveId(tab.id)} className="max-w-[140px] truncate" title={tab.name}>
                {tab.name}
              </button>
              {tabs.length > 1 && (
                <button onClick={() => closeTab(tab.id)} className="opacity-0 transition-opacity group-hover:opacity-70 hover:opacity-100" title="Close tab">
                  <X size={10} />
                </button>
              )}
            </div>
          ))}
          <button className="btn btn-xs ml-1" onClick={addTab} title="New tab">
            <Plus size={11} />
          </button>
        </div>
        <button className="btn btn-primary" onClick={run} title="Run (Ctrl/Cmd + Enter)">
          <Play size={12} /> run
        </button>
        <button className="btn" onClick={() => downloadText(active?.content ?? '', active?.name ?? 'untitled.txt')} title="Download this tab">
          <Download size={12} />
        </button>
        <CopyButton text={active?.content ?? ''} />
      </div>

      <div className="grid min-h-0 flex-1 gap-2 xl:grid-cols-2">
        {/* editor */}
        <div className="flex min-h-[300px] flex-col overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
          <div className="flex items-center gap-2 px-2 py-1 text-[10.5px]" style={{ background: 'var(--panel-2)', borderBottom: '1px solid var(--border-soft)' }}>
            <input
              value={active?.name ?? ''}
              onChange={(e) => updateActive({ name: e.target.value })}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-[11px] focus:shadow-none"
              spellCheck={false}
            />
            <select
              value={active?.lang ?? 'text'}
              onChange={(e) => updateActive({ lang: e.target.value as Lang })}
              className="border-0 bg-transparent py-0 text-[10.5px] focus:shadow-none"
            >
              {LANGS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
            <span className="shrink-0 text-[var(--dim)]">{lines} ln · {stats.chars} ch</span>
          </div>
          <div className="relative flex min-h-0 flex-1">
            <div
              ref={gutterRef}
              className="select-none overflow-hidden px-2 py-2 text-right text-[12.5px] leading-[1.55] text-[var(--dim)]"
              style={{ background: 'var(--bg-deep)', borderRight: '1px solid var(--border-soft)', minWidth: 44 }}
              aria-hidden
            >
              {Array.from({ length: lines }, (_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>
            <textarea
              value={active?.content ?? ''}
              onChange={(e) => updateActive({ content: e.target.value })}
              onKeyDown={keyDown}
              onScroll={(e) => {
                if (gutterRef.current) gutterRef.current.scrollTop = e.currentTarget.scrollTop
              }}
              spellCheck={false}
              className="code-surface h-full flex-1 resize-none rounded-none border-0 p-2 focus:shadow-none"
              style={{ minHeight: 260 }}
            />
          </div>
          <div className="flex items-center gap-2 px-2 py-1 text-[10px] text-[var(--dim)]" style={{ borderTop: '1px solid var(--border-soft)' }}>
            <span>{stats.words} words</span>
            <span>·</span>
            <span>autosaved {savedAt ?? 'on change'}</span>
            <label className="ml-auto flex cursor-pointer items-center gap-1">
              <input type="checkbox" checked={autoRun} onChange={(e) => setAutoRun(e.target.checked)} /> live run
            </label>
            <button className="btn btn-xs" onClick={() => updateActive({ content: '' })} title="Clear this tab">
              <RotateCcw size={10} />
            </button>
            <button className="btn btn-xs btn-danger" onClick={() => setTabs(DEFAULT_TABS)} title="Reset all tabs">
              <Trash2 size={10} />
            </button>
          </div>
        </div>

        {/* preview + console */}
        <div className="flex min-h-[300px] flex-col gap-2">
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
            <div className="panel-head">
              <span className="flex items-center gap-1.5">
                <Eye size={11} /> live preview
              </span>
              <span className="text-[9.5px] text-[var(--dim)]">sandboxed iframe</span>
            </div>
            <iframe
              title="sandbox preview"
              srcDoc={srcDoc || '<body style="background:#0d1117"></body>'}
              sandbox="allow-scripts allow-modals allow-forms allow-popups"
              className="min-h-[220px] w-full flex-1 bg-white"
            />
          </div>
          <div className="flex h-40 flex-col overflow-hidden rounded border" style={{ borderColor: 'var(--border)' }}>
            <div className="panel-head">
              <span>console</span>
              <button className="text-[10px] text-[var(--dim)] hover:text-[var(--fg)]" onClick={() => setLogs([])}>
                clear
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2 text-[11px] leading-relaxed" style={{ background: 'var(--bg-deep)' }}>
              {logs.length === 0 && <p className="text-[var(--dim)]">console output appears here…</p>}
              {logs.map((l, i) => (
                <div
                  key={i}
                  className="whitespace-pre-wrap break-words"
                  style={{
                    color:
                      l.level === 'error'
                        ? 'var(--err)'
                        : l.level === 'warn'
                          ? 'var(--warn)'
                          : l.level === 'info'
                            ? 'var(--accent-2)'
                            : 'var(--fg)',
                  }}
                >
                  <span className="mr-1 text-[var(--dim)]">{l.level === 'error' ? '✕' : l.level === 'warn' ? '!' : '›'}</span>
                  {l.text}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Section title="Sandbox notes">
        <p className="text-[10.5px] leading-relaxed text-[var(--dim)]">
          The preview runs in a <code>sandbox="allow-scripts"</code> iframe with no same-origin access, so your notes
          can never touch this app or your other tabs. Console output is bridged back with <code>postMessage</code>.
          Tabs autosave to <code>localStorage</code> on every keystroke.
        </p>
      </Section>
    </div>
  )
}

function escapeHtml(s: string) {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] as string)
}
