// scripts/electron/build-and-publish.mjs
import { createRequire } from 'module';
import { execSync } from 'child_process';

const require = createRequire(import.meta.url);
require('../../electron/loadEnv.cjs').loadLicenseEnv();

execSync('npm run electron:build -- --publish always', {
  stdio: 'inherit',
  env: process.env,
});
