import { jwtVerify } from 'jose';
import { z } from 'zod';

export function accountMiddleware(authUrl, jwks, accountExists = async () => true) {
  return async function requireAccount(req, res, next) {
    const token = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_.-]+)$/i)?.[1];
    if (!token || token.length > 8192) return res.status(401).json({ error: 'Sign in required.' });
    try {
      const { payload } = await jwtVerify(token, jwks, { algorithms: ['EdDSA'], issuer: authUrl.origin, audience: authUrl.origin, requiredClaims: ['sub', 'exp', 'iat'], maxTokenAge: '16m' });
      if (!z.uuid().safeParse(payload.sub).success) return res.status(401).json({ error: 'Invalid account.' });
      req.accountId = payload.sub;
    } catch {
      return res.status(401).json({ error: 'Session expired or invalid. Sign in again.' });
    }
    // Database availability is not an authentication failure. But a deleted
    // identity must not retain access through a previously issued JWT.
    try {
      if (!await accountExists(req.accountId)) {
        delete req.accountId
        return res.status(401).json({error:'Account no longer exists.'})
      }
    } catch {
      delete req.accountId
      return res.status(503).json({error:'Account service temporarily unavailable.'})
    }
    next();
  }
}
