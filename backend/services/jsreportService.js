import { createRequire } from 'module';
import path from 'path';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function reportsDirCandidates() {
  return [
    process.env.POS_REPORTS_DIR,
    path.join(process.cwd(), 'reports'),
    path.join(__dirname, 'reports'),
    path.join(__dirname, '..', 'reports'),
  ].filter(Boolean);
}

function resolveReportsDir() {
  for (const dir of reportsDirCandidates()) {
    if (existsSync(path.join(dir, 'templates', 'table-report.hbs'))) return dir;
  }
  return null;
}

function embeddedTableHbs() {
  const v = globalThis.__PAYILO_REPORT_TABLE_HBS__;
  return typeof v === 'string' && v.includes('rpt-doc') ? v : '';
}

function embeddedBaseCss() {
  const v = globalThis.__PAYILO_REPORT_BASE_CSS__;
  return typeof v === 'string' && v.includes('__PAGE_WIDTH__') ? v : '';
}

function embeddedTableCss() {
  const v = globalThis.__PAYILO_REPORT_TABLE_CSS__;
  return typeof v === 'string' && v.includes('.rpt') ? v : '';
}

async function loadTemplateContent(name) {
  const dir = resolveReportsDir();
  if (dir) {
    return fs.readFile(path.join(dir, 'templates', `${name}.hbs`), 'utf8');
  }
  if (name === 'table-report') {
    const embedded = embeddedTableHbs();
    if (embedded) return embedded;
  }
  throw new Error(
    `Report template "${name}" not found. Tried:\n${reportsDirCandidates().join('\n')}`
  );
}

async function loadReportStyles(orientation = 'portrait') {
  const landscape = orientation === 'landscape';
  const widthMm = landscape ? '297mm' : '210mm';
  const minHeightMm = landscape ? '210mm' : '297mm';
  const pageSize = landscape ? 'A4 landscape' : 'A4';
  let base = '';
  let table = '';
  const dir = resolveReportsDir();
  if (dir) {
    base = await fs.readFile(path.join(dir, 'reportBase.css'), 'utf8');
    table = await fs.readFile(path.join(dir, 'reportTable.css'), 'utf8');
  } else {
    base = embeddedBaseCss();
    table = embeddedTableCss();
  }
  if (!base || !table) {
    throw new Error('Report CSS not found (disk or embedded).');
  }
  const oriented = base
    .replaceAll('__PAGE_WIDTH__', widthMm)
    .replaceAll('__PAGE_MIN_HEIGHT__', minHeightMm)
    .replaceAll('__PAGE_SIZE__', pageSize);
  return `${oriented}\n${table}`;
}

/** @type {import('@jsreport/jsreport-core').Reporter | null} */
let reporter = null;
let initPromise = null;

export async function initJsreport() {
  if (reporter) return reporter;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const jsreport = require('@jsreport/jsreport-core')({
      loadConfig: false,
      discover: false,
      autoTempCleanup: true,
      logger: { silent: false },
      reportTimeout: 120000,
    });
    jsreport.use(require('@jsreport/jsreport-handlebars')());
    jsreport.use(require('@jsreport/jsreport-chrome-pdf')());
    reporter = jsreport;
    await reporter.init();
    return reporter;
  })();

  return initPromise;
}

export async function closeJsreport() {
  if (!reporter) return;
  await reporter.close().catch(() => {});
  reporter = null;
  initPromise = null;
}

/**
 * @param {{
 *   template?: string,
 *   content?: string,
 *   data: Record<string, unknown>,
 *   recipe?: 'html' | 'chrome-pdf',
 *   orientation?: 'portrait' | 'landscape',
 * }} opts
 */
export async function renderReport(opts) {
  const orientation = opts.orientation === 'landscape' ? 'landscape' : 'portrait';
  const recipe = opts.recipe === 'chrome-pdf' ? 'chrome-pdf' : 'html';
  const templateName = opts.template || 'table-report';
  const content = opts.content || (await loadTemplateContent(templateName));
  const styles = await loadReportStyles(orientation);

  const data = {
    ...opts.data,
    styles,
    orientation,
  };

  if (recipe === 'html') {
    const Handlebars = require('handlebars');
    const html = Handlebars.compile(content)(data);
    return { html: String(html || ''), contentType: 'text/html' };
  }

  const instance = await initJsreport();
  const chrome = {
    landscape: orientation === 'landscape',
    format: 'A4',
    marginTop: '12mm',
    marginBottom: '12mm',
    marginLeft: '12mm',
    marginRight: '12mm',
  };

  const result = await instance.render({
    template: {
      content,
      engine: 'handlebars',
      recipe,
      chrome,
    },
    data,
  });

  const buffer = result.content;
  return { pdf: buffer, contentType: 'application/pdf' };
}
