import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../.env');

/**
 * Load key=value pairs from repo-root .env into process.env if not already set.
 * Keeps zero-dependency footprint for solo development without overriding shell env.
 */
export function loadDotEnv(envPath = rootEnvPath) {
  if (!fs.existsSync(envPath)) {
    return;
  }
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

export function getConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const databaseUrl =
    nodeEnv === 'test'
      ? process.env.TEST_DATABASE_URL ||
        'postgresql://mikey@127.0.0.1:5432/pehra_test'
      : process.env.DATABASE_URL ||
        'postgresql://mikey@127.0.0.1:5432/pehra_dev';

  return {
    nodeEnv,
    port: Number(process.env.PORT || 3001),
    databaseUrl,
    sessionSecret:
      process.env.SESSION_SECRET || 'dev-only-session-secret-change-me',
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  };
}
