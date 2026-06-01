import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import publicRoutes from './routes/public.js';
import adminRoutes from './routes/admin.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4000;

const app = express();

const origins = (process.env.CORS_ORIGINS || 'http://localhost:5174').split(',').map((s) => s.trim());
app.use(cors({ origin: origins, credentials: true }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'payilo-license-platform' });
});

app.use('/api/v1', publicRoutes);
app.use('/api/v1/admin', adminRoutes);

// Ensure RSA keys exist
const keysDir = path.join(__dirname, '../keys');
if (!fs.existsSync(path.join(keysDir, 'private.pem'))) {
  console.warn('\n⚠️  Run: npm run keys:generate (in license-platform/server)\n');
}

app.listen(PORT, () => {
  console.log(`Payilo License Platform: http://localhost:${PORT}`);
  console.log(`Admin API: http://localhost:${PORT}/api/v1/admin`);
});
