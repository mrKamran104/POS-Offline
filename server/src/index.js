import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'fs';
import path from 'path';
import { repoRoot } from './env.js';
import licenseRoutes from './routes/license.js';
import adminRoutes from './routes/admin.js';
import { createRateLimiter } from './middleware/rateLimit.js';

const PORT = process.env.PORT || 4000;
const isProd = process.env.NODE_ENV === 'production';
const clientDist = path.join(repoRoot, 'client/dist');
const serveAdminUi = process.env.SERVE_CLIENT !== 'false' && fs.existsSync(clientDist);

const app = express();

app.use(
  helmet({
    contentSecurityPolicy: serveAdminUi ? undefined : false,
    crossOriginEmbedderPolicy: false,
  })
);

const defaultOrigins = serveAdminUi ? [] : ['http://localhost:5174'];
const origins = (process.env.CORS_ORIGINS || defaultOrigins.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (origins.length > 0) {
  app.use(cors({ origin: origins, credentials: true }));
} else if (serveAdminUi) {
  // Same-origin admin UI — no open CORS
} else if (!isProd) {
  app.use(cors({ origin: true, credentials: true }));
}

app.use(express.json({ limit: '1mb' }));
app.set('trust proxy', 1);

const posApiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Too many license requests. Try again later.',
});

const adminLoginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many login attempts. Try again later.',
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'payilo-license-platform',
    version: '2.1.0',
    adminUi: serveAdminUi,
  });
});

app.use('/api/v1/activate', posApiLimiter);
app.use('/api/v1/validate', posApiLimiter);
app.use('/api/v1/public-key', posApiLimiter);
app.use('/api/v1/admin/login', adminLoginLimiter);

// POS licensing API (activate, validate, public-key)
app.use('/api/v1', licenseRoutes);

// Admin portal API
app.use('/api/v1/admin', adminRoutes);

if (serveAdminUi) {
  app.use(express.static(clientDist, { index: false }));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  console.log(`Admin UI: serving ${clientDist}`);
} else if (isProd) {
  console.warn('\n⚠️  client/dist not found — API only.\n');
}

async function start() {
  try {
    const { assertBootSecrets } = await import('./utils/bootSecrets.js');
    assertBootSecrets();
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }

  try {
    const { ensurePlansReady } = await import('./services/planService.js');
    await ensurePlansReady();
  } catch (err) {
    console.error('Failed to ensure license plans:', err.message || err);
    process.exit(1);
  }

  app.listen(PORT, () => {
    console.log(`Payilo License Platform v2.1: http://localhost:${PORT}`);
    console.log(`POS API: http://localhost:${PORT}/api/v1/activate`);
    console.log(`Admin API: http://localhost:${PORT}/api/v1/admin`);
  });
}

start();
