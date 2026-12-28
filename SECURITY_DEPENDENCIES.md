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

## Build and runtime provenance

On the production branch at `8248fb9`, 81 lockfile entries had a fixed
version but no registry tarball URL or SHA-512 integrity hash. These are
restored from the npm registry's metadata for those exact versions. No
package version, dependency edge or package range is changed in this
follow-up. CI and the Docker build check every downloaded lockfile entry
for an HTTPS npm-registry URL and SHA-512 integrity before installing.
`npm ci` then checks the downloaded tarball against that hash.

The container's application files, frontend bundle and production
dependencies are now owned by root, with the existing non-root runtime
user. The offline Docker smoke test checks that the runtime user can
read but cannot write those files and directories. This limits persistent
application-file modifications after compromise; it is not a complete
process sandbox, and does not make the whole container read-only.

The Node 24 release line is supported until April 2028 and Debian 12
(bookworm) receives LTS security support until June 2028. Bookworm is
already in its LTS phase, with some packages excluded from that support.
See [Node release lifecycle](https://nodejs.org/en/about/previous-releases),
[Debian release information](https://www.debian.org/releases/bookworm/),
and [Debian LTS package coverage](https://wiki.debian.org/LTS/Bookworm).
Plan a tested upgrade to Debian 13 or later before bookworm LTS ends.
Do not switch distribution merely to suppress advisory findings.

Before each release involving runtime/base/dependency changes:

1. Run `node scripts/check-lock-integrity.mjs`, `npm ci`, both npm
   audits, tests and production build. Review any version, registry,
   integrity or dependency-edge change.
2. Rebuild with a fresh official base image and apt metadata
   (`docker build --pull --no-cache`). The major-version base tag is
   mutable; record the resolved base digest and built image digest for
   reliable rollback. A mutable apt repository is not a bit-for-bit
   reproducible OS build either.
3. Review exact Node/npm and Debian package versions from the Docker CI
   runtime inventory (includes Poppler, Tesseract and Python). Compare
   against [Node security releases](https://nodejs.org/en/blog/vulnerability/)
   and [Debian security tracker](https://security-tracker.debian.org/tracker/).
   Scan the exact built image with a maintained container vulnerability
   scanner when available. npm audit is not an OS scan; local Docker and
   container scanners were unavailable in this audit, so the OS package
   vulnerability count is unverified.
4. Repeat constrained offline OCR and non-root file-permission tests,
   record CI results and image digest before promotion; preserve the
   previous healthy build. A clean build/test is not proof of zero
   OS vulnerabilities.

CI now pulls the current official base image and logs its actual
runtime package inventory on each existing interface-checks run.
No extra scheduled job or service is required.
