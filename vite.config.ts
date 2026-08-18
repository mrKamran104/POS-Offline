import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'path';
import { fileURLToPath } from 'url';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import { brandStudioDevPlugin } from './scripts/dev/brand-studio-plugin.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const srcDir = path.join(repoRoot, 'src');
const tailwindConfig = path.join(repoRoot, 'tailwind.config.ts');

function siteOrigin(env: Record<string, string>) {
  return (env.VITE_SITE_URL || '').replace(/\/$/, '');
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, '');
  const origin = siteOrigin(env);
  const ogImage = origin ? `${origin}/PayiloLogo.jpg` : '/PayiloLogo.jpg';
  const shopTypeRaw = (env.SHOP_TYPE || env.VITE_SHOP_TYPE || 'pharmacy').trim().toLowerCase();
  const shopType =
    shopTypeRaw === 'general' || shopTypeRaw === 'retail' ? 'general' : 'pharmacy';
  const productName = shopType === 'general' ? 'Payilo Retail' : 'Payilo Pharmacy';
  const productTagline =
    shopType === 'general' ? 'Smart billing for every shop' : 'Smart Billing for Pharmacies';

  return {
    envDir: repoRoot,
    publicDir: path.join(repoRoot, 'public'),
    define: {
      'import.meta.env.VITE_SHOP_TYPE': JSON.stringify(shopType),
    },
    server: {
      host: '::',
      port: 8080,
      fs: { allow: [repoRoot] },
      proxy: {
        '/api': {
          target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:3001',
          changeOrigin: true,
        },
      },
    },
    css: {
      postcss: {
        plugins: [tailwindcss({ config: tailwindConfig }), autoprefixer()],
      },
    },
    plugins: [
      react(),
      brandStudioDevPlugin(shopType),
      {
        name: 'html-branding-meta',
        transformIndexHtml(html: string) {
          return html
            .replaceAll('%SITE_URL%', origin)
            .replaceAll('%OG_IMAGE%', ogImage)
            .replaceAll('%PRODUCT_NAME%', productName)
            .replaceAll('%PRODUCT_TAGLINE%', productTagline);
        },
      },
    ],
    resolve: {
      alias: [{ find: '@', replacement: srcDir }],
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
