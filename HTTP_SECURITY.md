# HTTP security boundary and release checks

At backend commit `64484b78` a read-only check observed the following
on the two public deployment origins:

- Both served the SPA shell and linked JavaScript/CSS with correct MIME
  types and revalidation cache policies. The canonical Vercel origin
  also supplied HSTS. The browser-facing shell did not advertise
  anti-framing, MIME-sniffing or referrer protection.
- With a synthetic foreign Origin, unauthenticated account requests
  returned JSON 401 and preflights returned JSON 404. Both origins
  preserved `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
  and did not allow that foreign Origin or credentials. The API is
  authenticated by a verified bearer token; no cross-origin fetch or
  cookie policy changes are made here.
- A clean production build contained 16 source maps. A read-only pattern
  scan of the generated JavaScript, maps, HTML, JSON, CSS and text files
  did not find recognizable database credential URLs, private keys,
  GitHub/OpenAI/Google/Resend/AWS key formats or server-only secret
  environment names. This is not a comprehensive secret-scanning
  guarantee. Source maps remain intentionally available for diagnosis;
  never put credentials into frontend source or build-time public config.

The HTTP policy now sends `Content-Security-Policy: frame-ancestors 'self'`
and `X-Frame-Options: SAMEORIGIN` from the static host and Express. This
blocks foreign pages from embedding Fathom's sign-in, chat and provider
settings while preserving same-origin framing. The policy does not
restrict Fathom's own descendant frames, scripts, fetches, popup windows
or microphone. The current PDF attachments use file URLs; HTML artifact
and local workspace previews use sandboxed srcdoc child frames. The
current authentication flow is email/OTP with a same-origin login
navigation; no user-requested OAuth popup or external embedding flow
was found in the app. Vercel Toolbar overlays on the deployment itself
and this policy does not set `frame-src`. A future external embedding
feature will need a deliberate, narrow ancestor allowlist.

`X-Content-Type-Options: nosniff` now covers public pages/assets as well
as the API. `Referrer-Policy: strict-origin-when-cross-origin` limits
third-party requests to the source origin rather than chat URL paths.
No broader CSP, COOP, permission/microphone policy, auth redirect
or CORS changes are introduced.

The regression test exercises both static-host header config and an
isolated Express HTTP fixture: HTML/deep links, JS/CSS MIME,
unauthenticated JSON and foreign-origin preflight status/cache controls.
Browser-level synthetic framing/microphone execution could not run
because this local runner has no usable Chromium binary. Retest these
features in a normal browser after deploying; this is not a claim that
live OAuth, microphone capture or preview-host embedding was verified.

References: [CSP frame-ancestors](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors),
[Vercel toolbar CSP compatibility](https://vercel.com/docs/vercel-toolbar/managing-toolbar),
[MIME verification](https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/MIME_types),
[referrer policy](https://developer.mozilla.org/en-US/docs/Web/Security/Practical_implementation_guides/Referrer_policy).
