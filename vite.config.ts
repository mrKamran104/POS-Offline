/**
 * Root Vite config retired — edition apps under apps/<edition> are the only entrypoints.
 * Use: npm run dev / npm run electron:dev:mobile / npm run build:pharmacy
 *
 * This stub exists so accidental `vite` at repo root fails clearly.
 */
import { defineConfig } from 'vite';

export default defineConfig(() => {
  throw new Error(
    'Run Vite from an edition app (apps/general|pharmacy|mobile), e.g. npm run dev:mobile or npm run build:pharmacy'
  );
});
