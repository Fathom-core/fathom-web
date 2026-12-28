import { readFileSync } from 'node:fs'

const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'))
if (lock.lockfileVersion !== 3 || !lock.packages) throw new Error('Expected npm v3 package lock')
const missing = []
for (const [path, entry] of Object.entries(lock.packages)) {
  if (!path) continue // Root package has no downloaded tarball.
  // Fathom uses published registry packages only. If the dependency strategy changes,
  // review this rule explicitly rather than silently bypassing the integrity check.
  const hash = typeof entry.integrity === 'string' && /^sha512-[A-Za-z0-9+/]{86}==$/.test(entry.integrity)
  if (typeof entry.resolved !== 'string' || !entry.resolved.startsWith('https://registry.npmjs.org/') || !hash) {
    missing.push(path)
  }
}
if (missing.length) {
  console.error('Missing registry URL or SHA-512 integrity:', missing.join('\n'))
  process.exitCode = 1
} else {
  console.log(`Lockfile integrity verified for ${Object.keys(lock.packages).length - 1} registry packages`)
}
