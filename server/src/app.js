import express from 'express';
import { getPool } from './db/pool.js';

export function createApp({ pool = getPool() } = {}) {
  const app = express();

  app.use(express.json());

  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({ status: 'ok', db: 'ok' });
    } catch {
      res.status(503).json({
        error: {
          code: 'DB_UNAVAILABLE',
          message: 'Database health check failed',
          details: [],
        },
      });
    }
  });

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    const code = err.code || 'INTERNAL_ERROR';
    const message =
      status >= 500 ? 'Internal server error' : err.message || 'Request failed';
    res.status(status).json({
      error: {
        code,
        message,
        details: err.details || [],
      },
    });
  });

  return app;
}
