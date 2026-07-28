import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { readFileSync } from "fs";
import { componentTagger } from "lovable-tagger";

const pkg = JSON.parse(readFileSync("./package.json", "utf-8"));

function siteOrigin(env: Record<string, string>) {
  const url = (env.VITE_SITE_URL || "").replace(/\/$/, "");
  return url;
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const origin = siteOrigin(env);
  const ogImage = origin ? `${origin}/PayiloLogo.jpg` : "/PayiloLogo.jpg";
  const shopEdition = (env.VITE_SHOP_EDITION || process.env.VITE_SHOP_EDITION || "general")
    .trim()
    .toLowerCase();

  return {
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
      "import.meta.env.VITE_SHOP_EDITION": JSON.stringify(shopEdition),
    },
    server: {
      host: "::",
      port: 8080,
      proxy: {
        "/api": {
          // Electron/backend default is 3001; override via VITE_API_PROXY_TARGET if needed.
          target: process.env.VITE_API_PROXY_TARGET || "http://127.0.0.1:3001",
          changeOrigin: true,
        },
      },
    },
    plugins: [
      react(),
      mode === "development" && componentTagger(),
      {
        name: "html-branding-meta",
        transformIndexHtml(html) {
          return html
            .replaceAll("%SITE_URL%", origin)
            .replaceAll("%OG_IMAGE%", ogImage);
        },
      },
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    build: {
      sourcemap: false,
      // recharts is lazy-loaded with Analytics; keep warning threshold above that chunk
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          // Only isolate heavy, lazy-only vendors. Do NOT split react/radix —
          // that breaks React.forwardRef across chunks in production.
          manualChunks(id) {
            if (
              id.includes("node_modules/recharts") ||
              id.includes("node_modules/victory-vendor") ||
              id.includes("node_modules/d3-")
            ) {
              return "recharts";
            }
          },
        },
      },
    },
  };
});
