/**
 * Free Payilo POS listen ports on this machine (dev only — not in the .app).
 *
 *   npm run free:ports           # backend 3001 + frontend 8080
 *   npm run free:ports -- --force
 *
 * Import:
 *   import { freePort, ensureDevPortFree } from './free-port.mjs';
 */
import { execFileSync } from 'node:child_process';
import process from 'node:process';

/** POS API (Express) — same as electron/dev default. */
export const BACKEND_PORT = Number(process.env.POS_BACKEND_PORT || process.env.PORT || 3001);
/** Vite frontend. */
export const FRONTEND_PORT = Number(process.env.POS_FRONTEND_PORT || 8080);
/** @deprecated use BACKEND_PORT — kept for existing imports */
export const DEFAULT_PORT = BACKEND_PORT;

const POS_CMD_HINTS = [
  'server.js',
  'payilo',
  '/backend',
  '\\backend',
  'pos/backend',
  'pos\\backend',
  'createapp.js',
  'vitest.backend',
  'electron',
  'payilo pharmacy.app',
  'payilo retail.app',
  // frontend (Vite)
  'vite',
  'scripts/dev/dev.mjs',
  'scripts/dev/electron-dev.mjs',
];

const POS_OPEN_FILE_HINTS = [
  'server.js',
  'pos.db',
  '/backend/',
  '\\backend\\',
  'payilo pharmacy',
  'payilo retail',
  'application support/payilo',
  '/pos/pos/',
  'vite.config',
];

function uniquePids(pids) {
  return [...new Set(pids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

function listListeningPidsUnix(port) {
  try {
    const out = execFileSync(
      'lsof',
      ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'],
      { encoding: 'utf8' }
    );
    return uniquePids(out.trim().split(/\s+/).filter(Boolean));
  } catch {
    return [];
  }
}

function listListeningPidsWindows(port) {
  try {
    const out = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' });
    const pids = [];
    for (const line of out.split(/\r?\n/)) {
      if (!/LISTENING/i.test(line)) continue;
      const parts = line.trim().split(/\s+/);
      if (parts.length < 5) continue;
      const local = parts[1] || '';
      const pid = parts[parts.length - 1];
      if (local.endsWith(`:${port}`) || local.endsWith(`]:${port}`)) {
        pids.push(pid);
      }
    }
    return uniquePids(pids);
  } catch {
    return [];
  }
}

export function listListeningPids(port) {
  return process.platform === 'win32'
    ? listListeningPidsWindows(port)
    : listListeningPidsUnix(port);
}

function processCommandLine(pid) {
  try {
    if (process.platform === 'win32') {
      try {
        const out = execFileSync(
          'powershell.exe',
          [
            '-NoProfile',
            '-Command',
            `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
          ],
          { encoding: 'utf8' }
        );
        return out.trim();
      } catch {
        const out = execFileSync(
          'wmic',
          ['process', 'where', `ProcessId=${pid}`, 'get', 'CommandLine', '/VALUE'],
          { encoding: 'utf8' }
        );
        const match = out.match(/CommandLine=(.*)/i);
        return (match?.[1] || '').trim();
      }
    }
    const out = execFileSync('ps', ['-p', String(pid), '-o', 'command='], {
      encoding: 'utf8',
    });
    return out.trim();
  } catch {
    return '';
  }
}

function processParentPid(pid) {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").ParentProcessId`,
        ],
        { encoding: 'utf8' }
      );
      const n = Number(out.trim());
      return Number.isInteger(n) && n > 0 ? n : null;
    }
    const out = execFileSync('ps', ['-p', String(pid), '-o', 'ppid='], {
      encoding: 'utf8',
    });
    const n = Number(out.trim());
    return Number.isInteger(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

function processOpenFilesHint(pid) {
  if (process.platform === 'win32') return '';
  try {
    const out = execFileSync('lsof', ['-p', String(pid), '-Fn'], {
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
    });
    return out.toLowerCase();
  } catch {
    return '';
  }
}

/** True when the listener looks like a Payilo backend / Vite / Electron-dev process. */
export function looksLikePosBackend(commandLine, pid) {
  const cmd = String(commandLine || '').toLowerCase();
  if (cmd && POS_CMD_HINTS.some((hint) => cmd.includes(hint.toLowerCase()))) {
    if (cmd.includes('electron') && !/(server\.js|\/backend|\\backend|payilo|vite)/i.test(cmd)) {
      /* fall through to open-files check */
    } else {
      return true;
    }
  }
  if (pid == null) return false;
  const files = processOpenFilesHint(pid);
  if (!files) return false;
  return POS_OPEN_FILE_HINTS.some((hint) => files.includes(hint));
}

/**
 * Electron's API listens inside a utilityProcess (Electron Helper / NodeService).
 * Killing only that helper leaves the GUI alive with a dead backend — which surfaces
 * as "Cannot reach the server". Prefer killing the parent Electron.app instead.
 */
function resolveKillTargetPid(pid, commandLine) {
  const cmd = String(commandLine || '');
  const isElectronUtility =
    /Electron Helper/i.test(cmd) ||
    /utility-sub-type=node\.mojom\.NodeService/i.test(cmd) ||
    /NodeService/i.test(cmd);
  if (!isElectronUtility) return pid;

  let cur = pid;
  for (let i = 0; i < 10; i += 1) {
    const parent = processParentPid(cur);
    if (!parent || parent <= 1) break;
    const parentCmd = processCommandLine(parent);
    if (/Electron\.app\/Contents\/MacOS\/Electron(?:\.exe)?(?:\s|$)/i.test(parentCmd)) {
      return parent;
    }
    if (/[/\\]electron(?:\.exe)?(?:\s|$)/i.test(parentCmd) && !/Helper/i.test(parentCmd)) {
      return parent;
    }
    cur = parent;
  }
  return pid;
}

function sleepMs(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    /* spin — short wait only */
  }
}

function killPid(pid) {
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        return true;
      }
      sleepMs(300);
      try {
        process.kill(pid, 0);
        process.kill(pid, 'SIGKILL');
      } catch {
        /* already gone */
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * @param {number} [port]
 * @param {{ force?: boolean, quiet?: boolean }} [opts]
 * @returns {{ freed: number[], skipped: { pid: number, cmd: string }[], stillBusy: number[] }}
 */
export function freePort(port = BACKEND_PORT, opts = {}) {
  const force = Boolean(opts.force);
  const quiet = Boolean(opts.quiet);
  const log = quiet ? () => {} : (...args) => console.log(...args);
  const n = Number(port) || BACKEND_PORT;

  const pids = listListeningPids(n).filter((pid) => pid !== process.pid);
  if (pids.length === 0) {
    log(`Port ${n} is already free.`);
    return { freed: [], skipped: [], stillBusy: [] };
  }

  const freed = [];
  const skipped = [];

  for (const pid of pids) {
    const cmd = processCommandLine(pid);
    const isOurs = looksLikePosBackend(cmd, pid);
    if (!isOurs && !force) {
      skipped.push({ pid, cmd: cmd || '(unknown command)' });
      log(
        `Port ${n}: leaving PID ${pid} (not a Payilo process). Use --force to kill anyway.`
      );
      if (cmd) log(`  ${cmd.slice(0, 200)}`);
      continue;
    }
    const targetPid = resolveKillTargetPid(pid, cmd);
    if (targetPid !== pid) {
      log(
        `Port ${n}: stopping Electron app PID ${targetPid} (owns helper PID ${pid})…`
      );
    } else {
      log(
        `Port ${n}: stopping PID ${pid}${isOurs ? ' (Payilo)' : ' (--force)'}…`
      );
    }
    if (cmd && !quiet) log(`  ${cmd.slice(0, 200)}`);
    if (killPid(targetPid)) freed.push(targetPid);
    if (targetPid !== pid) killPid(pid);
  }

  // Electron main exit can take a moment to release the utility listener.
  sleepMs(400);
  const stillBusy = listListeningPids(n).filter((pid) => pid !== process.pid);
  if (stillBusy.length === 0) {
    if (freed.length) log(`Port ${n} is free.`);
  } else if (!quiet) {
    console.error(
      `Port ${n} still in use by PID(s): ${stillBusy.join(', ')}. ` +
        `Run: npm run free:ports -- --force`
    );
  }

  return { freed, skipped, stillBusy };
}

/** Ensure port is free enough to start POS; throws if an unknown process blocks it. */
export function ensureDevPortFree(port = BACKEND_PORT, opts = {}) {
  const result = freePort(port, opts);
  if (result.stillBusy.length > 0) {
    const err = new Error(
      `Port ${port} is still in use. Stop the other process or run: npm run free:ports -- --force`
    );
    err.code = 'EADDRINUSE';
    throw err;
  }
  return result;
}

function parseArgs(argv) {
  let force = false;
  const ports = [];
  for (const arg of argv) {
    if (arg === '--force' || arg === '-f') {
      force = true;
      continue;
    }
    if (/^\d+$/.test(arg)) {
      ports.push(Number(arg));
    }
  }
  // Default: both POS ports
  if (ports.length === 0) {
    ports.push(BACKEND_PORT, FRONTEND_PORT);
  }
  return { force, ports: [...new Set(ports)] };
}

const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('free-port.mjs') ||
    process.argv[1].includes(`${process.platform === 'win32' ? '\\' : '/'}free-port.mjs`));

if (isMain) {
  const { force, ports } = parseArgs(process.argv.slice(2));
  let exitCode = 0;
  for (const port of ports) {
    const label =
      port === BACKEND_PORT ? 'backend' : port === FRONTEND_PORT ? 'frontend' : 'port';
    console.log(`Checking ${label} port ${port}…`);
    const result = freePort(port, { force });
    if (result.stillBusy.length > 0) exitCode = 1;
    if (result.skipped.length > 0 && result.freed.length === 0) exitCode = 1;
  }
  process.exit(exitCode);
}
