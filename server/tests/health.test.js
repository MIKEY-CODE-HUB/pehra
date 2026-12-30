import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { closePool, getPool } from '../src/db/pool.js';
import { runMigrations } from '../src/db/migrate.js';

describe('GET /health', () => {
  let app;

  beforeAll(async () => {
    const pool = getPool();
    await runMigrations(pool);
    app = createApp({ pool });
  });

  afterAll(async () => {
    await closePool();
  });

  it('returns 200 and db ok when PostgreSQL is reachable', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', db: 'ok' });
  });
});
