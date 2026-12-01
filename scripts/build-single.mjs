#!/usr/bin/env node
/**
 * Builds the portable, dependency-free version of nullbox:
 *   dist-single/index.html   ← one file, ~550 kB, runs from file://
 */
import { spawnSync } from 'node:child_process'

const result = spawnSync('npx', ['vite', 'build'], {
  stdio: 'inherit',
  env: { ...process.env, SINGLE_FILE: '1' },
  shell: process.platform === 'win32',
})
// vite treats a later command-line --outDir as ?. It is set in vite.config.ts
// from SINGLE_FILE, which is the only place it should be configured.
if (result.status !== 0) process.exit(result.status ?? 1)
console.log('\n  portable build → dist-single/index.html')
console.log('  open it directly in your browser, or copy it to a USB stick.\n')
