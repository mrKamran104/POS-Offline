/**
 * Record Payilo promo video (Pharmacy or Retail): UI capture + TTS + ffmpeg merge.
 *
 * Usage (always pick a preset — there is no silent default video):
 *   npm run docs:video:short | :long | :howto
 *   npm run docs:video:retail:short | :long | :howto
 *   npm run docs:video:long -- --lang=ur
 *   npm run docs:video:long -- --list
 *
 * Or:
 *   node scripts/docs/record-promo-video.mjs --edition=pharmacy --preset=long
 *   node … --edition=retail --preset=short --lang=ur
 *
 * Output (by --lang), filename from config "outputFile":
 *   docs/customer/marketing/en/Payilo-Pharmacy-{Short|Long|HowTo}.mp4
 *   docs/customer/marketing/en/Payilo-Retail-{Short|Long|HowTo}.mp4
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { EdgeTTS } from 'edge-tts-universal';
import ffmpegPath from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';
import {
  PHARMACY_EDITION,
  RETAIL_EDITION,
  injectSession,
  posSearchSelector,
  root,
  sleep,
  startDemoEnvironment,
} from './docs-demo-env.mjs';
import { launchDocsBrowser } from './playwright-browser.mjs';
import {
  initPromoCursor,
  installPromoRecorder,
  PROMO_FPS,
  recordScene,
  waitForPaintedPage,
} from './promo-recorder.mjs';
import {
  PHARMACY_VIDEO_SCENES,
  listScenesHelp as listPharmacyScenes,
} from './pharmacy-promo-config.mjs';
import { getPharmacyPromoSteps } from './pharmacy-promo-scenario.mjs';
import { parsePromoLang } from './promo-narration.mjs';
import { TTS_RATE, voiceForLang } from './promo-voices.mjs';
import {
  RETAIL_VIDEO_SCENES,
  listScenesHelp as listRetailScenes,
} from './retail-promo-config.mjs';
import { getRetailPromoSteps } from './retail-promo-scenario.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const marketingRoot = path.join(root, 'docs/customer/marketing');

/** Final .mp4 + build temp dirs live under marketing/{en|ur|ur-roman}/ */
function videoOutputDir(lang) {
  return path.join(marketingRoot, lang);
}

const FPS = PROMO_FPS;
const VISUAL_PAD_SEC = 0.45;
/** Voice starts after the settled screen is already on camera. */
const AUDIO_LEAD_SEC = 0.55;
/** Very short scene blend — long crossfades are hard on the eyes. */
const SCENE_CROSSFADE_SEC = 0.08;
const VIEWPORT_W = 1920;
const VIEWPORT_H = 1080;
const ffprobe = ffprobeStatic.path;

const PRESET_CONFIG = {
  pharmacy: {
    short: 'pharmacy-video-short.config.json',
    long: 'pharmacy-video-long.config.json',
    howto: 'pharmacy-video-howto.config.json',
  },
  retail: {
    short: 'retail-video-short.config.json',
    long: 'retail-video-long.config.json',
    howto: 'retail-video-howto.config.json',
  },
};

const EDITIONS = {
  pharmacy: {
    edition: PHARMACY_EDITION,
    outputFile: 'Payilo-Pharmacy-Long.mp4',
    workDirName: '.video-build-pharmacy',
    sceneCatalog: PHARMACY_VIDEO_SCENES,
    listScenes: listPharmacyScenes,
    getSteps: getPharmacyPromoSteps,
  },
  retail: {
    edition: RETAIL_EDITION,
    outputFile: 'Payilo-Retail-Long.mp4',
    workDirName: '.video-build-retail',
    sceneCatalog: RETAIL_VIDEO_SCENES,
    listScenes: listRetailScenes,
    getSteps: getRetailPromoSteps,
  },
};

function printPresetHelp(exitCode = 1) {
  console.log(`
Payilo promo video — pick a length explicitly (no default):

  Pharmacy:  npm run docs:video:short | docs:video:long | docs:video:howto
  Retail:    npm run docs:video:retail:short | :retail:long | :retail:howto

  Flags:     --lang=en|ur|ur-roman   --list   --skip=…   --only=…
  Example:   npm run docs:video:long -- --lang=ur
`);
  process.exit(exitCode);
}

function parseArgs() {
  if (process.argv.includes('--help-presets')) {
    printPresetHelp(1);
  }
  if (process.argv.includes('--help')) {
    printPresetHelp(0);
  }

  const editionArg = process.argv.find((a) => a.startsWith('--edition='));
  const editionKey = editionArg?.split('=')[1] === 'retail' ? 'retail' : 'pharmacy';
  const profile = EDITIONS[editionKey];

  if (process.argv.includes('--list')) {
    console.log(`Edition: ${editionKey}`);
    profile.listScenes();
    process.exit(0);
  }

  const langArg = process.argv.find((a) => a.startsWith('--lang='));
  const lang = parsePromoLang(langArg?.split('=')[1] || 'en');

  const skipArg = process.argv.find((a) => a.startsWith('--skip='));
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const configArg = process.argv.find((a) => a.startsWith('--config='));
  const presetArg = process.argv.find((a) => a.startsWith('--preset='));
  const presetRaw = (presetArg?.split('=')[1] || '').trim().toLowerCase();

  const skip = new Set(
    (skipArg?.split('=')[1] || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  // --only=a,b,c keeps CLI order
  const only = (onlyArg?.split('=')[1] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let configPath = null;
  if (configArg) {
    configPath = path.resolve(root, configArg.split('=').slice(1).join('='));
  } else if (presetRaw) {
    const file = PRESET_CONFIG[editionKey][presetRaw];
    if (!file) {
      console.error(`Unknown --preset=${presetRaw}. Use short | long | howto.`);
      printPresetHelp(1);
    }
    configPath = path.join(marketingRoot, file);
  }

  if (!configPath && !only.length) {
    console.error('Missing --preset=short|long|howto (or --config=… / --only=…).');
    printPresetHelp(1);
  }

  return { lang, skip, only, configPath, profile, editionKey, preset: presetRaw || null };
}

function loadVideoConfig(configPath) {
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const ids = raw.enabledScenes || raw.scenes || raw.include;
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new Error(`Config ${configPath} must have non-empty "enabledScenes": ["intro", ...]`);
  }
  const outputFile =
    typeof raw.outputFile === 'string' && raw.outputFile.trim()
      ? raw.outputFile.trim()
      : null;
  // Preserve config array order (Set would scramble insertion in some engines — use array).
  return { enabled: ids.map(String), outputFile };
}

function filterSteps(allSteps, profile, { skip, only, configPath }) {
  const known = new Set(profile.sceneCatalog.map((s) => s.id));
  const byId = new Map(allSteps.map((s) => [s.id, s]));

  let enabledIds = [];
  let outputFile = null;
  if (only.length) {
    enabledIds = only;
  } else if (configPath && fs.existsSync(configPath)) {
    const cfg = loadVideoConfig(configPath);
    enabledIds = [...cfg.enabled];
    outputFile = cfg.outputFile;
    console.log(`Using scene config: ${path.relative(root, configPath)}`);
  } else {
    throw new Error(
      'No scene list. Use --preset=short|long|howto, or --config=…, or --only=intro,pos-sale,...'
    );
  }

  for (const id of [...enabledIds, ...skip]) {
    if (id && !known.has(id)) {
      console.warn(`Unknown scene id "${id}" — run with --list`);
    }
  }

  const steps = [];
  for (const id of enabledIds) {
    if (skip.has(id)) continue;
    const step = byId.get(id);
    if (step) steps.push(step);
  }
  return { steps, outputFile };
}

function ensureFfmpeg() {
  if (!ffmpegPath) {
    throw new Error('ffmpeg-static not available. Run npm install.');
  }
}

function runFfmpeg(args, tmpDir, cwd) {
  execFileSync(ffmpegPath, args, {
    stdio: 'inherit',
    cwd: cwd || undefined,
    env: tmpDir
      ? { ...process.env, TMPDIR: tmpDir, TMP: tmpDir, TEMP: tmpDir }
      : process.env,
  });
}

function probeDurationSec(file) {
  const out = execFileSync(
    ffprobe,
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      file,
    ],
    { encoding: 'utf8' }
  );
  return Math.max(0.05, parseFloat(out.trim()) || 1);
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function synthesizeSpeech(text, outFile, voice) {
  const attempts = 4;
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      console.log(`     Edge TTS ${i}/${attempts}…`);
      const client = new EdgeTTS(text, voice, { rate: TTS_RATE });
      const { audio } = await withTimeout(client.synthesize(), 40000, 'Edge TTS');
      const buf = Buffer.from(await audio.arrayBuffer());
      if (!buf.length) throw new Error('Empty TTS audio');
      fs.writeFileSync(outFile, buf);
      return;
    } catch (err) {
      lastErr = err;
      console.warn(`     TTS failed: ${err instanceof Error ? err.message : err}`);
      await sleep(1200 * i);
    }
  }
  throw lastErr;
}

function writeFrameConcatList(framesDir, listFile, meta) {
  const { start, end, stamps } = meta;
  const lines = ['ffconcat version 1.0'];
  for (let i = 0; i < stamps.length; i++) {
    const t0 = stamps[i];
    const t1 = i + 1 < stamps.length ? stamps[i + 1] : end;
    const dur = Math.max(1 / FPS, (t1 - t0) / 1000);
    const name = `frame_${String(i).padStart(5, '0')}.png`;
    lines.push(`file ${name}`);
    lines.push(`duration ${dur.toFixed(4)}`);
  }
  const last = `frame_${String(stamps.length - 1).padStart(5, '0')}.png`;
  lines.push(`file ${last}`);
  fs.writeFileSync(listFile, `${lines.join('\n')}\n`);
}

function encodeSilentVideo(framesDir, outFile, tmpDir) {
  const meta = JSON.parse(fs.readFileSync(path.join(framesDir, 'timestamps.json'), 'utf8'));
  const listFile = path.join(framesDir, 'concat.txt');
  writeFrameConcatList(framesDir, listFile, meta);
  runFfmpeg(
    [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'concat.txt',
      '-r',
      String(FPS),
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '22',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outFile,
    ],
    tmpDir,
    framesDir
  );
}

function mergeVideoAudio(videoFile, audioFile, outFile, audioLeadSec = AUDIO_LEAD_SEC, tmpDir) {
  const delayMs = Math.max(0, Math.round(audioLeadSec * 1000));
  const voiceSec = probeDurationSec(audioFile);
  const videoSec = probeDurationSec(videoFile);
  const outSec = Math.max(videoSec, voiceSec + audioLeadSec + 0.08);
  const videoPad = Math.max(0, outSec - videoSec);
  const vFilter =
    videoPad > 0.02
      ? `[0:v]tpad=stop_mode=clone:stop_duration=${videoPad.toFixed(3)}[v]`
      : `[0:v]setpts=PTS-STARTPTS[v]`;
  runFfmpeg(
    [
      '-y',
      '-i',
      videoFile,
      '-i',
      audioFile,
      '-filter_complex',
      `${vFilter};[1:a]adelay=${delayMs}:all=1,apad=whole_dur=${outSec.toFixed(3)}[a]`,
      '-map',
      '[v]',
      '-map',
      '[a]',
      '-t',
      outSec.toFixed(3),
      '-c:v',
      'libx264',
      '-preset',
      'medium',
      '-crf',
      '22',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outFile,
    ],
    tmpDir
  );
}

function segmentDurationSec(file) {
  return probeDurationSec(file);
}

function concatSegments(segmentFiles, workDir, outFile) {
  if (segmentFiles.length === 1) {
    fs.copyFileSync(segmentFiles[0], outFile);
    return;
  }

  const fade = SCENE_CROSSFADE_SEC;
  const durations = segmentFiles.map(segmentDurationSec);
  const inputs = segmentFiles.flatMap((f) => ['-i', f]);

  const filters = [];
  let vIn = '[0:v]';
  for (let i = 1; i < segmentFiles.length; i++) {
    const vOut = i === segmentFiles.length - 1 ? '[vout]' : `[v${i}]`;
    let offset = 0;
    for (let j = 0; j < i; j++) offset += durations[j];
    offset -= i * fade;
    filters.push(
      `${vIn}[${i}:v]xfade=transition=fade:duration=${fade}:offset=${offset.toFixed(3)}${vOut}`
    );
    vIn = vOut;
  }

  let aIn = '[0:a]';
  for (let i = 1; i < segmentFiles.length; i++) {
    const aOut = i === segmentFiles.length - 1 ? '[aout]' : `[a${i}]`;
    filters.push(`${aIn}[${i}:a]acrossfade=d=${fade}:c1=tri:c2=tri${aOut}`);
    aIn = aOut;
  }

  runFfmpeg([
    '-y',
    ...inputs,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '22',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outFile,
  ], workDir);
}

async function renderStep(page, step, voice, ctx, workDir) {
  const stepDir = path.join(workDir, step.id);
  const audioFile = path.join(stepDir, 'narration.mp3');
  const framesDir = path.join(stepDir, 'frames');
  const silentVideo = path.join(stepDir, 'silent.mp4');
  const merged = path.join(stepDir, 'segment.mp4');

  fs.mkdirSync(stepDir, { recursive: true });

  if (fs.existsSync(merged)) {
    try {
      if (probeDurationSec(merged) > 1) {
        console.log(`  → Reuse ${step.id}`);
        return merged;
      }
    } catch {
      /* re-encode */
    }
  }

  console.log(`  → TTS: ${step.id}`);
  await sleep(400);
  await synthesizeSpeech(step.text, audioFile, voice);
  const audioLeadSec = step.audioLeadSec ?? AUDIO_LEAD_SEC;
  const durationSec = probeDurationSec(audioFile) + audioLeadSec + VISUAL_PAD_SEC;

  if (typeof step.prepare === 'function') {
    console.log(`  → Prep: ${step.id}`);
    await step.prepare(page, ctx);
    await waitForPaintedPage(page);
    await sleep(220);
  }

  console.log(`  → UI:  ${step.id} (${durationSec.toFixed(1)}s, live capture)`);
  await recordScene(
    page,
    ctx,
    durationSec,
    async () => {
      if (audioLeadSec > 0) await sleep(Math.round(audioLeadSec * 1000));
      await step.run(page, ctx);
    },
    framesDir
  );

  console.log(`  → Encode ${step.id}`);
  encodeSilentVideo(framesDir, silentVideo, workDir);
  fs.rmSync(framesDir, { recursive: true, force: true });
  mergeVideoAudio(silentVideo, audioFile, merged, audioLeadSec, workDir);
  return merged;
}

async function main() {
  ensureFfmpeg();
  const { lang, skip, only, configPath, profile, editionKey, preset } = parseArgs();
  const voice = voiceForLang(lang);
  const allSteps = profile.getSteps(lang);
  const { steps, outputFile: configOutputFile } = filterSteps(allSteps, profile, {
    skip,
    only,
    configPath,
  });

  const videoOutDir = videoOutputDir(lang);
  const workDir = path.join(videoOutDir, profile.workDirName);
  const finalMp4 = path.join(videoOutDir, configOutputFile || profile.outputFile);

  if (!steps.length) {
    console.error('No scenes selected. Check --preset config enabledScenes or --only=...');
    process.exit(1);
  }

  fs.mkdirSync(videoOutDir, { recursive: true });
  const resume = process.argv.includes('--resume');
  if (!resume) {
    fs.rmSync(workDir, { recursive: true, force: true });
  } else {
    fs.rmSync(path.join(workDir, 'demo-data'), { recursive: true, force: true });
  }
  fs.mkdirSync(workDir, { recursive: true });

  console.log(`\nPayilo ${editionKey} promo video${preset ? ` (${preset})` : ''}`);
  const dataDir = path.join(workDir, 'demo-data');
  const env = await startDemoEnvironment(profile.edition, dataDir);
  const { browser, page } = await launchDocsBrowser();
  await installPromoRecorder(page, VIEWPORT_W / 2, VIEWPORT_H / 2);

  let authed = false;
  const ctx = {
    uiBase: env.uiBase,
    sleep,
    posSearchSelector,
    _posCartReady: false,
    _loggedIn: false,
    ensureAuth: async (p) => {
      if (authed) return;
      await injectSession(p, env.uiBase, env.session);
      authed = true;
      ctx._loggedIn = true;
    },
    markAuthed: () => {
      authed = true;
      ctx._loggedIn = true;
    },
  };
  initPromoCursor(ctx, VIEWPORT_W / 2, VIEWPORT_H / 2);

  console.log('Opening login screen…');
  await page.goto(`${env.uiBase}/auth`, { waitUntil: 'networkidle', timeout: 90000 });
  await page.locator('#email').first().waitFor({ state: 'visible', timeout: 20000 });
  await sleep(400);

  try {
    const segments = [];

    console.log(`Recording ${steps.length} scene(s): ${steps.map((s) => s.id).join(', ')}`);
    console.log(`Language: ${lang}`);
    console.log(`Voice: ${voice}\n`);

    for (const step of steps) {
      console.log(`[${step.id}]`);
      const segment = await renderStep(page, step, voice, ctx, workDir);
      segments.push(segment);
    }

    console.log('\nMerging segments…');
    concatSegments(segments, workDir, finalMp4);
    console.log(`\nDone → ${path.relative(root, finalMp4)}`);
    if (configPath) {
      console.log(`Edit scenes: ${path.relative(root, configPath)}`);
    }
  } finally {
    await browser.close();
    env.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
