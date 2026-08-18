/**
 * DEV-only Vite middleware. Not used in `vite build` — production dist has no
 * Brand Studio route and this plugin is not registered for build.
 *
 * GET  /__shop-brand          → verify bundled (or SHOP_BRAND_JWT) token
 * POST /__brand-studio/export → sign a shop pack into shops/out/<stem>/
 */
import fs from 'fs';
import path from 'path';
import { REPO_ROOT, prepareIconBuffer, dataUrlToBuffer, prepareIconFromPath, sanitizeStem, writeShopPack, resolveShopIconPath, resolveAppIconPath } from '../shop-brand/signLib.mjs';

const EXPECTED_TYP = 'payilo-shop-brand-v1';

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8') || '{}';
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function bundledDir(shopType) {
  const id = shopType === 'general' ? 'general' : 'pharmacy';
  return path.join(REPO_ROOT, 'electron', 'branding', id);
}

async function verifyTokenFile(jwtPath, iconDir) {
  if (!fs.existsSync(jwtPath)) return null;
  const publicPath = path.join(REPO_ROOT, 'electron', 'license', 'public.pem');
  if (!fs.existsSync(publicPath)) {
    throw new Error('electron/license/public.pem missing. Run: npm run license:copy-public-key');
  }
  const { importSPKI, jwtVerify } = await import('jose');
  const pem = fs.readFileSync(publicPath, 'utf8');
  const key = await importSPKI(pem, 'RS256');
  const token = fs.readFileSync(jwtPath, 'utf8').trim();
  const { payload, protectedHeader } = await jwtVerify(token, key, {
    issuer: 'payilo-license-platform',
    audience: 'payilo-pos',
    clockTolerance: 300,
  });
  const typ = String(protectedHeader.typ || payload.typ || '');
  if (typ !== EXPECTED_TYP) throw new Error(`Unexpected branding token type "${typ}"`);
  const shop = payload.shop;
  if (!shop?.name) throw new Error('Branding token has no shop.name');
  let iconDataUrl = null;
  const sha = payload.iconSha256;
  if (sha) {
    const iconFile = path.join(iconDir, String(payload.iconFile || 'branding-icon.png'));
    if (fs.existsSync(iconFile)) {
      const buf = fs.readFileSync(iconFile);
      const crypto = await import('crypto');
      const got = crypto.createHash('sha256').update(buf).digest('hex');
      if (got === String(sha).toLowerCase()) {
        iconDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      }
    }
  }
  let appIconDataUrl = null;
  const appSha = payload.appIconSha256;
  if (appSha) {
    const iconFile = path.join(iconDir, String(payload.appIconFile || 'branding-app-icon.png'));
    if (fs.existsSync(iconFile)) {
      const buf = fs.readFileSync(iconFile);
      const crypto = await import('crypto');
      const got = crypto.createHash('sha256').update(buf).digest('hex');
      if (got === String(appSha).toLowerCase()) {
        appIconDataUrl = `data:image/png;base64,${buf.toString('base64')}`;
      }
    }
  }
  return {
    locked: true,
    source: 'bundled',
    shop,
    iconDataUrl,
    app: payload.app?.name ? payload.app : null,
    appIconDataUrl,
    error: null,
    print: payload.print || null,
  };
}

export function brandStudioDevPlugin(shopType) {
  return {
    name: 'payilo-brand-studio-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split('?')[0] || '';
        try {
          if (req.method === 'GET' && url === '/__shop-brand') {
            const override = process.env.SHOP_BRAND_JWT;
            const dir = bundledDir(shopType);
            const jwtPath = override
              ? path.resolve(override)
              : path.join(dir, 'branding.jwt');
            const iconDir = override ? path.dirname(jwtPath) : dir;
            try {
              const brand = await verifyTokenFile(jwtPath, iconDir);
              return json(res, 200, brand || { locked: false, shop: null, iconDataUrl: null, app: null, appIconDataUrl: null, error: null, source: null });
            } catch (err) {
              return json(res, 200, {
                locked: false,
                shop: null,
                iconDataUrl: null,
                app: null,
                appIconDataUrl: null,
                error: err.message || String(err),
                source: null,
              });
            }
          }

          if (req.method === 'POST' && url === '/__brand-studio/export') {
            const body = await readBody(req);
            const spec = body.spec && typeof body.spec === 'object' ? body.spec : {};
            const stem = sanitizeStem(body.stem || spec.shop?.name || spec.name);
            let iconPng;
            if (body.iconDataUrl) {
              const buf = dataUrlToBuffer(body.iconDataUrl);
              const prepared = buf ? await prepareIconBuffer(buf) : { skip: 'invalid icon data' };
              if (prepared.skip) console.warn(`Shop icon skipped: ${prepared.skip}`);
              iconPng = prepared.png;
            } else {
              const shopIcon = resolveShopIconPath(spec);
              if (shopIcon) {
                const prepared = await prepareIconFromPath(shopIcon, REPO_ROOT);
                if (prepared.skip) console.warn(`Shop icon skipped: ${prepared.skip}`);
                iconPng = prepared.png;
              }
            }
            let appIconPng;
            if (body.appIconDataUrl) {
              const buf = dataUrlToBuffer(body.appIconDataUrl);
              const prepared = buf ? await prepareIconBuffer(buf) : { skip: 'invalid app icon data' };
              if (prepared.skip) console.warn(`App icon skipped: ${prepared.skip}`);
              appIconPng = prepared.png;
            } else {
              const appIcon = resolveAppIconPath(spec);
              if (appIcon) {
                const prepared = await prepareIconFromPath(appIcon, REPO_ROOT);
                if (prepared.skip) console.warn(`App icon skipped: ${prepared.skip}`);
                appIconPng = prepared.png;
              }
            }
            const outDir = path.join(REPO_ROOT, 'shops', 'out', stem);
            const sourcePath = path.join(REPO_ROOT, 'shops', `${stem}.json`);
            const shopBlock = spec.shop && typeof spec.shop === 'object' ? spec.shop : { ...spec };
            delete shopBlock.app;
            delete shopBlock.print;
            delete shopBlock._comment;
            delete shopBlock._limits;
            delete shopBlock._icon;
            const source = {
              ...(spec.app ? { app: spec.app } : {}),
              shop: shopBlock,
              ...(spec.print ? { print: spec.print } : {}),
            };
            fs.writeFileSync(sourcePath, `${JSON.stringify(source, null, 2)}\n`);
            await writeShopPack({ spec: source, outDir, iconPng, appIconPng });
            fs.copyFileSync(sourcePath, path.join(outDir, `${stem}.json`));
            return json(res, 200, {
              ok: true,
              stem,
              outDir,
              sourcePath,
              files: fs.readdirSync(outDir),
            });
          }
        } catch (err) {
          return json(res, 400, { ok: false, error: err.message || String(err) });
        }
        next();
      });
    },
  };
}
