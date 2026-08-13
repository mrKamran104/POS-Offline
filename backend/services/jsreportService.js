import { createRequire } from 'module';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const REPORTS_DIR = path.join(__dirname, '..', 'reports');

/** @type {import('@jsreport/jsreport-core').Reporter | null} */
let reporter = null;
let initPromise = null;

async function loadTemplateContent(name) {
  return fs.readFile(path.join(REPORTS_DIR, 'templates', `${name}.hbs`), 'utf8');
}

async function loadReportStyles(orientation = 'portrait') {
  const base = await fs.readFile(path.join(REPORTS_DIR, 'reportBase.css'), 'utf8');
  const table = await fs.readFile(path.join(REPORTS_DIR, 'reportTable.css'), 'utf8');
  const landscape = orientation === 'landscape';
  const widthMm = landscape ? '297mm' : '210mm';
  const minHeightMm = landscape ? '210mm' : '297mm';
  const pageSize = landscape ? 'A4 landscape' : 'A4';
  const oriented = base
    .replaceAll('__PAGE_WIDTH__', widthMm)
    .replaceAll('__PAGE_MIN_HEIGHT__', minHeightMm)
    .replaceAll('__PAGE_SIZE__', pageSize);
  return `${oriented}\n${table}`;
}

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
  const instance = await initJsreport();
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

  const chrome =
    recipe === 'chrome-pdf'
      ? {
          landscape: orientation === 'landscape',
          format: 'A4',
          marginTop: '12mm',
          marginBottom: '12mm',
          marginLeft: '12mm',
          marginRight: '12mm',
        }
      : undefined;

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
  if (recipe === 'html') {
    return { html: buffer.toString('utf8'), contentType: 'text/html' };
  }
  return { pdf: buffer, contentType: 'application/pdf' };
}
