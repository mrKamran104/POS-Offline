#!/usr/bin/env node
/**
 * Prepare desktop app icons + PWA touch icon from public branding assets.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import png2icons from 'png2icons';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const publicDir = path.join(root, 'public');
const buildDir = path.join(root, 'build');

const sourceIcon = path.join(publicDir, 'favicon.ico');
const markPng = path.join(publicDir, 'PayiloLogo_1.png');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function resize(input, size, output) {
  await sharp(input)
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toFile(output);
}

async function prepare() {
  ensureDir(buildDir);

  const iconSource = fs.existsSync(sourceIcon) ? sourceIcon : markPng;
  if (!fs.existsSync(iconSource)) {
    console.error('Missing favicon.ico or PayiloLogo_1.png in public/');
    process.exit(1);
  }

  const buildIcon = path.join(buildDir, 'icon.png');
  const appleTouch = path.join(publicDir, 'apple-touch-icon.png');

  await resize(iconSource, 512, buildIcon);
  await resize(iconSource, 180, appleTouch);

  const pngBuffer = fs.readFileSync(buildIcon);

  const ico = png2icons.createICO(pngBuffer, png2icons.BICUBIC, 0, true);
  if (ico) {
    fs.writeFileSync(path.join(buildDir, 'icon.ico'), ico);
    console.log('Windows: build/icon.ico');
  }

  const icns = png2icons.createICNS(pngBuffer, png2icons.BICUBIC, 0);
  if (icns) {
    fs.writeFileSync(path.join(buildDir, 'icon.icns'), icns);
    console.log('macOS: build/icon.icns');
  }

  console.log('Icons ready: build/icon.png, public/apple-touch-icon.png');
}

try {
  await prepare();
} catch (err) {
  console.error('Icon preparation failed:', err.message);
  process.exit(1);
}
