import crypto from 'node:crypto';

export function httpError(status, code, message, details = []) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  err.details = details;
  return err;
}

export function ensureCsrfToken(session) {
  if (!session.csrfToken) {
    session.csrfToken = crypto.randomBytes(32).toString('hex');
  }
  return session.csrfToken;
}

export function requireAuth(req, _res, next) {
  if (!req.session || !req.session.user) {
    return next(
      httpError(
        401,
        'UNAUTHENTICATED',
        'Sign in required to access this resource'
      )
    );
  }
  req.user = req.session.user;
  return next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(httpError(401, 'UNAUTHENTICATED', 'Sign in required'));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        httpError(
          403,
          'FORBIDDEN',
          'You do not have permission for this action'
        )
      );
    }
    return next();
  };
}

/**
 * Verify X-CSRF-Token header against the server-stored session CSRF token
 * on every state-changing request once authenticated.
 */
export function requireCsrf(req, _res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }
  const token = req.get('x-csrf-token');
  const expected = req.session?.csrfToken;
  if (!expected || !token) {
    return next(
      httpError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token')
    );
  }
  const tokenBuf = Buffer.from(token);
  const expectedBuf = Buffer.from(expected);
  if (
    tokenBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(tokenBuf, expectedBuf)
  ) {
    return next(
      httpError(403, 'CSRF_INVALID', 'Missing or invalid CSRF token')
    );
  }
  return next();
}
