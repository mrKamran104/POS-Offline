import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const pkg = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf-8'));
const coreSrc = path.join(repoRoot, 'packages', 'core', 'src');
const tailwindConfig = path.join(repoRoot, 'tailwind.config.ts');

function siteOrigin(env: Record<string, string>) {
  return (env.VITE_SITE_URL || '').replace(/\/$/, '');
}

/** Shared Vite config for edition apps under apps/<edition>. */
export function createEditionViteConfig(
  edition: string,
  pageAliases: Record<string, string> = {}
) {
  const shopEdition = String(edition || 'general').trim().toLowerCase();

  return defineConfig(({ mode }) => {
    const env = loadEnv(mode, repoRoot, '');
    const origin = siteOrigin(env);
    const ogImage = origin ? `${origin}/PayiloLogo.jpg` : '/PayiloLogo.jpg';

    const aliasEntries = Object.entries(pageAliases).map(([find, replacement]) => [
      find,
      replacement,
    ] as const);

    return {
      envDir: repoRoot,
      publicDir: path.join(repoRoot, 'public'),
      define: {
        'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version),
        'import.meta.env.VITE_SHOP_EDITION': JSON.stringify(shopEdition),
      },
      server: {
        host: '::',
        port: 8080,
        proxy: {
          '/api': {
            target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3001',
            changeOrigin: true,
          },
        },
        fs: {
          allow: [repoRoot],
        },
      },
      css: {
        postcss: {
          plugins: [tailwindcss({ config: tailwindConfig }), autoprefixer()],
        },
      },
      plugins: [
        react(),
        {
          name: 'html-branding-meta',
          transformIndexHtml(html: string) {
            return html.replaceAll('%SITE_URL%', origin).replaceAll('%OG_IMAGE%', ogImage);
          },
        },
      ],
      resolve: {
        alias: [
          ...aliasEntries,
          { find: '@', replacement: coreSrc },
          { find: '@payilo/core', replacement: coreSrc },
        ],
      },
      build: {
        outDir: path.join(repoRoot, 'dist'),
        emptyOutDir: true,
        sourcemap: false,
        chunkSizeWarningLimit: 600,
        rollupOptions: {
          output: {
            manualChunks(id: string) {
              if (
                id.includes('node_modules/recharts') ||
                id.includes('node_modules/victory-vendor') ||
                id.includes('node_modules/d3-')
              ) {
                return 'recharts';
              }
            },
          },
        },
      },
    };
  });
}
