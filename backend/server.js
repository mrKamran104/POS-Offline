import path from 'path';
import { fileURLToPath } from 'url';
import { loadRootEnv } from './loadRootEnv.js';
import { createApp } from './createApp.js';
import { resolveListenHost, isLanListenEnabled } from './lanAccess.js';

loadRootEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3001;
const isDesktopProcess = process.env.IS_DESKTOP === '1';
const lanListen = isLanListenEnabled();
const HOST = resolveListenHost({ isDesktopProcess, lanListen });
if (isDesktopProcess && !lanListen && process.env.HOST && process.env.HOST !== HOST) {
  console.warn(`[security] Ignoring HOST=${process.env.HOST} on desktop; binding ${HOST} only.`);
}

let appHandle;
try {
  appHandle = await createApp({
    dataDir: process.env.POS_DATA_DIR || path.join(__dirname, 'data'),
  });
} catch (err) {
  console.error('Database initialization failed:', err);
  process.exit(1);
}

const { app, dbPath, isSqlite } = appHandle;

if (isSqlite) {
  console.log('Database ready (SQLite):', dbPath);
} else {
  console.log('Database ready (PostgreSQL)');
}
console.log(`Prisma client ready`);

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

const server = app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
  if (lanListen) {
    console.log('LAN tills enabled — other PCs can use this PC as the database server.');
  }
  if (isSqlite) {
    console.log(`SQLite database: ${dbPath}`);
  }
});

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other process or change PORT.`);
  } else {
    console.error('Server failed to start:', err);
  }
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; closing database connections...`);

  server.close(async () => {
    await appHandle.close();
    process.exit(0);
  });
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
