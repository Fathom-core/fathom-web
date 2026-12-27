# Dependency security maintenance

## 2026-12-28 targeted remediation

A fresh `npm audit` against the pre-change lockfile reported 18 vulnerable dependency records (8 critical, 6 moderate, 4 low). These were three underlying advisories propagated through dependent packages, not 18 independent defects.

| Advisory | Affected locked version | Remediation |
| --- | --- | --- |
| [GHSA-p4f5-76q4-ffq7](https://github.com/vitejs/vite/security/advisories/GHSA-p4f5-76q4-ffq7) | Vite 7.3.7 | Raise the Vite 7 minimum and lock to 7.3.8. |
| [GHSA-rfgr-cjwv-66j6](https://github.com/npm/node-semver/security/advisories/GHSA-rfgr-cjwv-66j6) | semver 6.3.1 in Babel's build-time graph | Lock semver 6 to 6.3.2 (sharp's semver 7.8.6 already meets the patched floor). |
| [GHSA-238p-pmpm-9mq7](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-238p-pmpm-9mq7) | Two KaTeX 0.16.47 copies beneath the Markdown plugins | Use npm's `$katex` override to keep the Markdown renderers and existing direct KaTeX dependency on the same patched 0.19 release. |

After the targeted updates, both full and production-only npm audits reported zero findings. The installed tree resolves Vite 7.3.8, KaTeX 0.19.4, and semver 6.3.2 / 7.8.6. This is a point-in-time audit, not a permanent guarantee.

The Vite advisory specifically affects a network-exposed development server. Keep local Vite bound to loopback; the deployed Docker runtime serves the built assets via Express and does not launch Vite. The KaTeX advisory depends on a separate prototype-pollution condition; nevertheless, the affected nested copies are removed. The override is intentional because the existing Markdown plugins declare a KaTeX 0.16 dependency ([upstream discussion](https://github.com/remarkjs/remark-math/issues/121)); remove it when compatible upstream versions are available and a clean install resolves only patched KaTeX versions.

## Recheck on dependency changes

Use the checked-in lockfile and Node 24, matching the production Docker baseline:

```sh
npm ci
npm ls vite semver katex --all
npm audit
npm audit --omit=dev
npm test
npm run build
node --check server/index.mjs
```

The math integration regression covers inline/display rendering, invalid math recovery, ignored inherited trust options, and blocked untrusted links/images. The existing GitHub Actions workflow also builds the Node 24 Debian bookworm image and exercises PDF extraction/OCR under service resource constraints. The image installs Poppler, Tesseract and Python from Debian packages during its build and runs as the non-root Node user. An npm audit does **not** scan Debian packages or establish that the deployed image has no vulnerabilities; check OS/base-image advisories separately when rebuilding. Do not use a broad forced `npm audit fix` that may make incompatible upgrades.
