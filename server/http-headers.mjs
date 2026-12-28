// Apply the same narrowly compatible browser boundary on both production origins.
// frame-ancestors restricts parents embedding Fathom, not children or OAuth popups.
export const browserSecurityHeaders = Object.freeze({
  'Content-Security-Policy': "frame-ancestors 'self'",
  'X-Frame-Options': 'SAMEORIGIN',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
})

export function httpSecurityHeaders(_req, res, next) {
  res.set(browserSecurityHeaders)
  next()
}

export function apiNoStore(_req, res, next) {
  res.set('Cache-Control', 'no-store')
  next()
}
