/**
 * Simple in-memory login attempt limiter keyed by IP + normalized email.
 * Blocks after maxAttempts failed logins inside windowMs; clears on success.
 */
export function createLoginLimiter({
  maxAttempts = 5,
  windowMs = 15 * 60 * 1000,
} = {}) {
  const attempts = new Map();

  function keyFor(ip, email) {
    return `${ip || 'unknown'}::${String(email || '').toLowerCase()}`;
  }

  function prune(entry, now) {
    return entry.filter((ts) => now - ts < windowMs);
  }

  return {
    isBlocked(ip, email, now = Date.now()) {
      const key = keyFor(ip, email);
      const recent = prune(attempts.get(key) || [], now);
      attempts.set(key, recent);
      return recent.length >= maxAttempts;
    },
    recordFailure(ip, email, now = Date.now()) {
      const key = keyFor(ip, email);
      const recent = prune(attempts.get(key) || [], now);
      recent.push(now);
      attempts.set(key, recent);
      return recent.length;
    },
    reset(ip, email) {
      attempts.delete(keyFor(ip, email));
    },
    clearAll() {
      attempts.clear();
    },
  };
}
