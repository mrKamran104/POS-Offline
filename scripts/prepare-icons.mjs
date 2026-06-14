#!/usr/bin/env node
/**
 * Prepare desktop app icons + PWA touch icon from public branding assets.
 */
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = path.join(root, 'public');
const buildDir = path.join(root, 'build');

const sourceIcon = path.join(publicDir, 'favicon.ico');
const markPng = path.join(publicDir, 'PayiloLogo_1.png');

function run(cmd) {
  execSync(cmd, { stdio: 'inherit' });
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function resize(input, size, output) {
  run(`sips -z ${size} ${size} "${input}" --out "${output}"`);
}

function prepare() {
  ensureDir(buildDir);

  const iconSource = fs.existsSync(sourceIcon) ? sourceIcon : markPng;
  if (!fs.existsSync(iconSource)) {
    console.error('Missing favicon.ico or PayiloLogo_1.png in public/');
    process.exit(1);
  }

  const buildIcon = path.join(buildDir, 'icon.png');
  const appleTouch = path.join(publicDir, 'apple-touch-icon.png');

  resize(iconSource, 512, buildIcon);
  resize(iconSource, 180, appleTouch);

  if (process.platform === 'darwin') {
    const iconset = path.join(buildDir, 'icon.iconset');
    ensureDir(iconset);

    const pairs = [
      [16, 32],
      [32, 64],
      [128, 256],
      [256, 512],
    ];

    for (const [size, size2x] of pairs) {
      resize(buildIcon, size, path.join(iconset, `icon_${size}x${size}.png`));
      resize(buildIcon, size2x, path.join(iconset, `icon_${size}x${size}@2x.png`));
    }

    run(`iconutil -c icns "${iconset}" -o "${path.join(buildDir, 'icon.icns')}"`);
    fs.rmSync(iconset, { recursive: true, force: true });
    console.log('macOS: build/icon.icns');
  }

  console.log('Icons ready: build/icon.png, public/apple-touch-icon.png');
}

try {
  prepare();
} catch (err) {
  console.error('Icon preparation failed:', err.message);
  process.exit(1);
}
