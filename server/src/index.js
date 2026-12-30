import { getConfig } from './config/env.js';
import { createApp } from './app.js';
import { closePool } from './db/pool.js';

const { port } = getConfig();
const app = createApp();

const server = app.listen(port, () => {
  console.log(`Pehra server listening on http://localhost:${port}`);
});

async function shutdown() {
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
