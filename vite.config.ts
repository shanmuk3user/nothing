import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

/** Turn a manifest + icons into data: URIs so a single-file build keeps them. */
function inlineWebManifest(): Plugin {
  const ICONS: { src: string; sizes: string; type: string }[] = [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
  ]
  const favicons: { href: string; type: string; sizes?: string }[] = [
    { href: 'icon.svg', type: 'image/svg+xml' },
    { href: 'icons/favicon-32.png', type: 'image/png', sizes: '32x32' },
  ]
  const dataUri = (file: string) => `data:${file.endsWith('.svg') ? 'image/svg+xml' : 'image/png'};base64,${readFileSync(join(process.cwd(), 'public', file)).toString('base64')}`

  return {
    name: 'nullbox-inline-manifest',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      const manifest = JSON.parse(readFileSync(join(process.cwd(), 'public/manifest.webmanifest'), 'utf8'))
      manifest.icons = manifest.icons.map((icon: { src: string }) => ({
        ...icon,
        src: `data:image/png;base64,${readFileSync(join(process.cwd(), 'public', icon.src.replace(/^\.?\/?/, '')), 'base64').toString('base64')}`,
      }))
      manifest.start_url = './index.html'
      manifest.scope = './'
      const manifestUri = `data:application/manifest+json;base64,${Buffer.from(JSON.stringify(manifest)).toString('base64')}`

      let out = html
        .replace(/<link[^>]+rel=["']?manifest["'][^>]*>/i, `<link rel="manifest" href="${manifestUri}" />`)
        .replace(/<link[^>]+rel=["']?(?:apple-touch-)?icon["'][^>]*>/gi, '')

      const tags = [
        ...favicons.map((icon) => `<link rel="icon" href="${dataUri(icon.href)}"${icon.sizes ? ` sizes="${icon.sizes}"` : ''} type="${icon.type}" />`),
        `<link rel="apple-touch-icon" href="${dataUri('icons/apple-touch-icon.png')}" />`,
        `<meta name="nullbox-single-file" content="true" />`,
      ]
      return out.replace('</head>', `  ${tags.join('\n    ')}\n  </head>`)
    },
  }
}

/**
 * Injects a version stamp + an offline service worker into the production build.
 *
 * - `SINGLE_FILE=1` builds one self-contained index.html (all JS/CSS inlined)
 *   that runs from `file://` — no server, no install.
 * - Otherwise a normal static bundle is emitted, plus sw.js which precaches
 *   every asset so the installed PWA works with the network completely gone.
 */
function nullboxServiceWorker(): Plugin {
  let outDir = 'dist'
  return {
    name: 'nullbox-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: { name: 'nullbox-build', content: new Date().toISOString().slice(0, 19) + 'Z' },
            injectTo: 'head',
          },
        ],
      }
    },
    closeBundle() {
      const root = process.cwd()
      const absOut = join(root, outDir)
      const version = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')

      // collect everything we just built (recursively) so it works offline
      const files: string[] = []
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir)) {
          const full = join(dir, entry)
          const stat = statSync(full)
          if (stat.isDirectory()) walk(full)
          else files.push('./' + relative(absOut, full).split('\\').join('/'))
        }
      }
      walk(absOut)

      const precache = files.filter((f) => !f.endsWith('sw.js') && !f.endsWith('.map'))
      const sw = `/* nullbox://os service worker — generated ${version} */
const VERSION = 'nullbox-${version}'
const PRECACHE = ${JSON.stringify(precache, null, 2)}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)

  // never intercept third-party telemetry (ISS API) — let it fail naturally so the
  // app falls back to its own localStorage cache.
  if (url.origin !== self.location.origin) return

  // navigations: serve the cached shell (hash router means any URL is the app)
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then((hit) => hit || fetch(req))
    )
    return
  }

  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit
      return fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone()
            caches.open(VERSION).then((cache) => cache.put(req, copy))
          }
          return res
        })
        .catch(() => caches.match('./index.html'))
    })
  )
})
`
      writeFileSync(join(absOut, 'sw.js'), sw)

      // Make sure the manifest ships even if public/ was empty.
      const manifestSrc = join(root, 'public/manifest.webmanifest')
      if (!existsSync(join(absOut, 'manifest.webmanifest')) && existsSync(manifestSrc)) {
        writeFileSync(join(absOut, 'manifest.webmanifest'), readFileSync(manifestSrc))
      }

      console.log(`\n  nullbox sw.js  ${precache.length} files precached · version ${version}`)
    },
  }
}

export default defineConfig(() => {
  const singleFile = process.env.SINGLE_FILE === '1'
  return {
    plugins: [
      react(),
      tailwindcss(),
      ...(singleFile
        ? [viteSingleFile({ removeViteModuleLoader: true }), inlineWebManifest()]
        : [nullboxServiceWorker()]),
    ],
    base: './',
    build: {
      target: 'es2020',
      outDir: singleFile ? 'dist-single' : 'dist',
      chunkSizeWarningLimit: 1600,
      cssCodeSplit: !singleFile,
      assetsInlineLimit: singleFile ? 100_000_000 : 4096,
      rollupOptions: singleFile ? { output: { inlineDynamicImports: true } } : undefined,
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      strictPort: true,
      // the preview proxy serves this app from *.e2b.app — allow any host/origin
      allowedHosts: true,
      cors: true,
      hmr: { clientPort: 443 },
    },
    preview: {
      host: '0.0.0.0',
      port: 4173,
    },
  }
})
