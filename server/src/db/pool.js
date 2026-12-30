import pg from 'pg';
import { getConfig } from '../config/env.js';

const { Pool } = pg;

let activePool = null;

export function getPool(connectionString) {
  if (connectionString) {
    return new Pool({ connectionString });
  }
  if (!activePool) {
    const { databaseUrl } = getConfig();
    activePool = new Pool({ connectionString: databaseUrl });
  }
  return activePool;
}

export async function query(text, params = [], pool = getPool()) {
  return pool.query(text, params);
}

/**
 * Run a callback inside a single PostgreSQL transaction.
 * Rolls back automatically if any query or audit write throws.
 */
export async function withTransaction(fn, pool = getPool()) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (activePool) {
    await activePool.end();
    activePool = null;
  }
}
