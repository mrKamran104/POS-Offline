import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, '../..');

dotenv.config({ path: path.join(repoRoot, '.env') });
dotenv.config({ path: path.join(__dirname, '../.env') });

const PORT = process.env.PORT || 4000;
const isProd = process.env.NODE_ENV === 'production';
const clientDist = path.join(repoRoot, 'client/dist');
const serveAdminUi = process.env.SERVE_CLIENT !== 'false' && fs.existsSync(clientDist);

const app = express();

const defaultOrigins = serveAdminUi
  ? []
  : ['http://localhost:5174'];
const origins = (process.env.CORS_ORIGINS || defaultOrigins.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (origins.length > 0) {
  app.use(cors({ origin: origins, credentials: true }));
}

app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'payilo-license-platform',
    adminUi: serveAdminUi,
  });
});

app.use('/api/v1', publicRoutes);
app.use('/api/v1/admin', adminRoutes);

if (serveAdminUi) {
  app.use(express.static(clientDist, { index: false }));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  console.log(`Admin UI: serving ${clientDist}`);
} else if (isProd) {
  console.warn(
    '\n⚠️  client/dist not found — API only. Run `npm run build` from license-platform, or set SERVE_CLIENT=false.\n'
  );
}

const hasFileKeys =
  fs.existsSync(path.join(__dirname, '../keys/private.pem')) &&
  fs.existsSync(path.join(__dirname, '../keys/public.pem'));
const hasEnvKeys = process.env.RSA_PRIVATE_KEY && process.env.RSA_PUBLIC_KEY;

if (!hasFileKeys && !hasEnvKeys) {
  console.warn('\n⚠️  RSA keys missing. Run: npm run keys:generate (local) or set RSA_*_KEY on Render.\n');
}

app.listen(PORT, () => {
  console.log(`Payilo License Platform: http://localhost:${PORT}`);
  console.log(`API: http://localhost:${PORT}/api/v1`);
  if (!serveAdminUi) {
    console.log(`Admin API: http://localhost:${PORT}/api/v1/admin`);
  }
});
