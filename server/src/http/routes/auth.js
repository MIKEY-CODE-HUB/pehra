import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { parseBody } from '../validate.js';
import {
  ensureCsrfToken,
  httpError,
  requireAuth,
  requireCsrf,
} from '../middleware.js';

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export function createAuthRouter({ pool, loginLimiter }) {
  const router = Router();

  router.post('/login', async (req, res, next) => {
    try {
      const { email, password } = parseBody(loginSchema, req.body);
      const normalizedEmail = email.toLowerCase();

      if (loginLimiter.isBlocked(req.ip, normalizedEmail)) {
        throw httpError(
          429,
          'TOO_MANY_ATTEMPTS',
          'Too many failed login attempts. Try again later.'
        );
      }

      const { rows } = await pool.query(
        `SELECT id, agency_id, role, name, email, password_hash, is_active
         FROM users
         WHERE lower(email) = $1`,
        [normalizedEmail]
      );

      const userRow = rows[0];
      const passwordOk = userRow
        ? await bcrypt.compare(password, userRow.password_hash)
        : false;

      if (!userRow || !userRow.is_active || !passwordOk) {
        loginLimiter.recordFailure(req.ip, normalizedEmail);
        throw httpError(
          401,
          'INVALID_CREDENTIALS',
          'Invalid email or password'
        );
      }

      loginLimiter.reset(req.ip, normalizedEmail);

      await new Promise((resolve, reject) => {
        req.session.regenerate((err) => (err ? reject(err) : resolve()));
      });

      const sessionUser = {
        id: userRow.id,
        agencyId: userRow.agency_id,
        role: userRow.role,
        name: userRow.name,
        email: userRow.email,
      };
      req.session.user = sessionUser;
      const csrfToken = ensureCsrfToken(req.session);

      await new Promise((resolve, reject) => {
        req.session.save((err) => (err ? reject(err) : resolve()));
      });

      res.status(200).json({ user: sessionUser, csrfToken });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req, res) => {
    const csrfToken = ensureCsrfToken(req.session);
    res.status(200).json({ user: req.user, csrfToken });
  });

  router.post('/logout', requireAuth, requireCsrf, async (req, res, next) => {
    try {
      await new Promise((resolve, reject) => {
        req.session.destroy((err) => (err ? reject(err) : resolve()));
      });
      res.clearCookie('pehra.sid');
      res.status(200).json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
