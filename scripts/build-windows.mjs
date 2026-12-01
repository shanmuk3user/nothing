#!/usr/bin/env node
/**
 * scripts/build-windows.mjs
 *
 * Produces the two downloads that live in releases/:
 *
 *   nullbox.exe          the app itself (launcher + native screensaver engine)
 *   nullbox-setup.exe    the installer, with nullbox.exe embedded inside it
 *
 * The toolchain is Zig used as a C compiler (`zig cc`), which cross-compiles to
 * x86_64-windows-gnu and ships its own mingw-w64 headers, so the build needs no
 * Visual Studio, no Windows SDK and no Wine. Everything is statically linked:
 * the resulting EXEs have zero DLL dependencies beyond kernel32/user32/gdi32.
 *
 * Requirements:
 *   - zig on PATH, or ZIG=/path/to/zig
 *   - the portable web build (scripts/build-single.mjs) for dist-single/index.html
 *
 *   node scripts/build-windows.mjs              full build
 *   node scripts/build-windows.mjs --skip-web   reuse an existing dist-single
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'desktop/win32')
const build = join(root, '.build/windows')
const releases = join(root, 'releases')
const skipWeb = process.argv.includes('--skip-web')

const ZIG = process.env.ZIG ?? 'zig'

/* The mingw headers bundled with Zig already define _WIN32_WINNT; passing it
 * again is harmless but noisy, so we leave it out. */
const COMMON = ['cc', '-target', 'x86_64-windows-gnu', '-O2', '-Wall', '-Wextra', '-Wno-unused-parameter',
  '-Wno-macro-redefined', '-Wl,--subsystem,windows', '-static', '-fno-ident']
const LIBS = ['-lole32', '-luuid', '-lshell32', '-lshlwapi', '-ladvapi32', '-lgdi32', '-luser32', '-lcomdlg32']

const step = (label) => console.log(`\n▸ ${label}`)
const ok = (label) => console.log(`  ✓ ${label}`)

function run(command, args, options = {}) {
  return execFileSync(command, args, { stdio: 'inherit', cwd: root, ...options })
}

function must(command, args, options) {
  try {
    return run(command, args, options)
  } catch (error) {
    console.error(`\n  ✗ ${command} ${args.join(' ')}`)
    console.error(`    ${error.message}`)
    process.exit(1)
  }
}

/* ------------------------------------------------------------------ 0 toolchain */
step('checking the toolchain')
let zigVersion = ''
try {
  zigVersion = execFileSync(ZIG, ['version'], { encoding: 'utf8' }).trim()
} catch {
  console.error(`  ✗ could not run "${ZIG} version".`)
  console.error('    Install Zig (https://ziglang.org/download) or set ZIG=/path/to/zig.')
  console.error('    In this sandbox: python3 -m pip install --target /tmp/zigenv ziglang')
  process.exit(1)
}
ok(`zig ${zigVersion} → x86_64-windows-gnu`)

/* ------------------------------------------------------------------ 1 icons */
step('rasterising icons')
must(process.execPath, ['scripts/generate-icons.mjs'])
must(process.execPath, ['scripts/make-ico.mjs'])

/* -------------------------------------------------------------- 2 web payload */
const single = join(root, 'dist-single/index.html')
if (!skipWeb || !existsSync(single)) {
  step('building the portable web app (dist-single/index.html)')
  must(process.execPath, ['scripts/build-single.mjs'])
}
if (!existsSync(single)) {
  console.error('  ✗ dist-single/index.html is missing')
  process.exit(1)
}
const singleBytes = statSync(single).size
ok(`dist-single/index.html  ${(singleBytes / 1024).toFixed(0)} kB`)

mkdirSync(build, { recursive: true })
mkdirSync(releases, { recursive: true })

/* The .rc template needs real paths and per-target metadata. */
const ICON = join(root, 'public/icon.ico')
const LOGO = join(src, 'logo.txt')
const NOTES = join(src, 'notes.txt')
const template = readFileSync(join(src, 'nullbox.rc.in'), 'utf8')

function writeResourceScript(name, fields, withAppExe) {
  const rc = template
    .replaceAll('@ICON@', ICON.replaceAll('\\', '/'))
    .replaceAll('@LOGO@', LOGO.replaceAll('\\', '/'))
    .replaceAll('@INDEX@', single.replaceAll('\\', '/'))
    .replaceAll('@NOTES@', NOTES.replaceAll('\\', '/'))
    .replaceAll('@MANIFEST@', join(src, 'app.manifest').replaceAll('\\', '/'))
    .replaceAll('@APP_EXE_RESOURCE@', withAppExe ? `13 RCDATA "${withAppExe.replaceAll('\\', '/')}"` : '')
    .replaceAll('@FILETYPE@', fields.filetype)
    .replaceAll('@DESCRIPTION@', fields.description)
    .replaceAll('@INTERNALNAME@', fields.internal)
    .replaceAll('@ORIGINALNAME@', fields.original)
  const path = join(build, name)
  writeFileSync(path, rc)
  const res = path.replace(/\.rc$/, '.res')
  // `rc` wants the input and output as separate arguments; the "--" stops it
  // from treating a path as a compiler flag.
  must(ZIG, ['rc', '--', path, res])
  ok(`${name} → ${res.replace(root + '/', '')}`)
  return res
}

/* ------------------------------------------------------------------ 3 the app */
step('compiling nullbox.exe')
const appExe = join(build, 'nullbox.exe')
const appRes = writeResourceScript(
  'app.rc',
  {
    filetype: 'VFT_APP',
    description: 'nullbox:os — dev IDE & screensaver suite',
    internal: 'nullbox',
    original: 'nullbox.exe',
  },
  null,
)
must(ZIG, [
  ...COMMON,
  '-o', appExe,
  join(src, 'main.c'),
  join(src, 'nullbox.c'),
  join(src, 'nb_util.c'),
  appRes,
  ...LIBS,
])
ok(`nullbox.exe  ${(statSync(appExe).size / 1024).toFixed(0)} kB`)

/* -------------------------------------------------------------- 4 the setup */
step('compiling nullbox-setup.exe (app embedded)')
const setupExe = join(build, 'nullbox-setup.exe')
const setupRes = writeResourceScript(
  'setup.rc',
  {
    filetype: 'VFT_APP',
    description: 'nullbox:os — installer',
    internal: 'nullbox-setup',
    original: 'nullbox-setup.exe',
  },
  appExe,
)
must(ZIG, [
  ...COMMON,
  '-DNB_IS_SETUP=1',
  '-o', setupExe,
  join(src, 'main.c'),
  join(src, 'installer.c'),
  join(src, 'nb_util.c'),
  setupRes,
  ...LIBS,
])
ok(`nullbox-setup.exe  ${(statSync(setupExe).size / 1024).toFixed(0)} kB`)

/* Release assembly: the site's download links point at these two files. */
for (const [from, to] of [
  [appExe, join(releases, 'nullbox.exe')],
  [setupExe, join(releases, 'nullbox-setup.exe')],
]) {
  writeFileSync(to, readFileSync(from))
}
writeFileSync(join(releases, 'nullbox-portable.html'), readFileSync(single))
writeFileSync(join(releases, 'verify-nullbox.cmd'), readFileSync(join(src, 'verify.cmd.in')))

/* checksums, so a download can be verified after it leaves the repo */
const sha = (buffer) => createHash('sha256').update(buffer).digest('hex')
const sums = ['nullbox-setup.exe', 'nullbox.exe', 'nullbox-portable.html']
  .map((name) => `${sha(readFileSync(join(releases, name)))}  ${name}`)
  .join('\n')
writeFileSync(join(releases, 'SHA256SUMS.txt'), `${sums}\n`)

/* ------------------------------------------------------------------ 5 verify */
step('verifying the PE images')
must(process.execPath, ['scripts/verify-windows.mjs'])
step('checking the embedded payloads byte for byte')
must(process.execPath, ['scripts/extract-test.mjs'])

rmSync(build, { recursive: true, force: true })

console.log(`\n  downloads → ${releases.replace(root + '/', '')}/`)
for (const name of ['nullbox-setup.exe', 'nullbox.exe', 'nullbox-portable.html', 'verify-nullbox.cmd', 'SHA256SUMS.txt']) {
  const size = statSync(join(releases, name)).size
  console.log(`    ${name.padEnd(24)} ${(size / 1024).toFixed(0).padStart(6)} kB`)
}
console.log('')
