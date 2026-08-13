/**
 * Browser test — A4 preview pagination (PrintPreviewFrame flow).
 * Simulates re-seed from source HTML on every sync (as PrintPreviewFrame does).
 * Run: npm run test:preview-pagination
 * Env: ROWS=40 TARGET_PAGES=2
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const ROWS = Number(process.env.ROWS || 40);
const TARGET_PAGES = Number(process.env.TARGET_PAGES || 2);

function readCss() {
  const base = fs.readFileSync(path.join(root, 'backend/reports/reportBase.css'), 'utf8');
  const table = fs.readFileSync(path.join(root, 'backend/reports/reportTable.css'), 'utf8');
  return base
    .replaceAll('__PAGE_WIDTH__', '210mm')
    .replaceAll('__PAGE_MIN_HEIGHT__', '297mm')
    .replaceAll('__PAGE_SIZE__', 'A4')
    .concat('\n', table);
}

function buildFullHtml(rowCount) {
  const rows = Array.from({ length: rowCount }, (_, i) => {
    const n = i + 1;
    return `<tr>
      <td class="col-serial c-center">${n}</td>
      <td class="col-date c-left">2026-01-${String((n % 28) + 1).padStart(2, '0')} 14:30</td>
      <td class="col-text col-fill c-left">Kamran</td>
      <td class="col-text c-left">${n % 3 === 0 ? 'update' : 'create'}</td>
      <td class="col-text c-left">${n % 2 ? 'purchase_order' : 'invoice'}</td>
      <td class="col-text col-fill c-left">Audit event ${n} — PO-${1000 + n} with longer detail text for realistic row height</td>
    </tr>`;
  }).join('');

  const css = readCss();
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><style>${css}</style></head>
<body data-promo="Powered by Payilo Pharmacy | Visit payilo.vercel.app">
<div class="rpt-doc">
  <div class="rpt-head">
    <div class="rpt-head-row">
      <div class="rpt-brand"><div class="rpt-brand-text"><div class="rpt-shop">Test Pharmacy</div></div></div>
      <div class="rpt-head-right">
        <div class="rpt-print-label">Print Date/Time</div>
        <div class="rpt-print-at">13-08-26 09:10</div>
      </div>
    </div>
    <div class="rpt-head-doc">
      <div class="rpt-head-doc-left">
        <div class="rpt-title">Audit Log</div>
        <div class="rpt-meta">${rowCount} events · 2-page preview test</div>
      </div>
    </div>
  </div>
  <table class="rpt">
    <thead><tr>
      <th class="col-serial c-center">#</th>
      <th class="col-date c-left">When</th>
      <th class="col-text col-fill c-left">User</th>
      <th class="col-text c-left">Action</th>
      <th class="col-text c-left">Entity</th>
      <th class="col-text col-fill c-left">Details</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
</div>
</body></html>`;
}

function extractBodyHtml(fullHtml) {
  const match = fullHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return match ? match[1] : fullHtml;
}

async function main() {
  const bundlePath = path.join(root, 'scripts/.test-output/pageFeet.bundle.js');
  if (!fs.existsSync(bundlePath)) {
    console.error(
      'Run: npx esbuild src/lib/print/pageFeet.ts --bundle --format=iife --global-name=PageFeet --outfile=scripts/.test-output/pageFeet.bundle.js --platform=browser'
    );
    process.exit(1);
  }

  const outDir = path.join(root, 'scripts/.test-output');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 940, height: 900 } });

  const fullHtml = buildFullHtml(ROWS);

  await page.setContent(`
    <html><body style="margin:0;background:#e5e5e5;padding:12px">
      <iframe id="preview" title="preview" src="about:blank"
        style="width:794px;height:320px;border:0;background:#fff;display:block"></iframe>
    </body></html>
  `);

  const result = await page.evaluate(
    async ({ fullHtml, bundleSrc, bodyHtml }) => {
      const iframe = document.getElementById('preview');
      const doc = iframe.contentDocument;
      doc.open();
      doc.write(fullHtml);
      doc.close();

      const s = doc.createElement('script');
      s.textContent = bundleSrc;
      doc.head.appendChild(s);

      const PF = iframe.contentWindow.PageFeet;
      if (!PF?.injectA4PreviewFeet) throw new Error('PageFeet bundle not loaded');

      const runSync = () => {
        if (PF.clearA4SourceMarkup) PF.clearA4SourceMarkup(doc);
        doc.body.innerHTML = bodyHtml;
        iframe.style.height = '12000px';
        void doc.body.offsetHeight;
        const pages = PF.injectA4PreviewFeet(doc, 'portrait', { iframe });
        const layoutH = PF.measureA4PreviewLayoutHeight(doc, 'portrait', pages);
        iframe.style.height = `${layoutH}px`;
        return { pages, layoutH };
      };

      runSync();
      const { pages, layoutH } = runSync();

      const sheets = Array.from(doc.querySelectorAll('.a4-preview-sheet'));
      const sheet0 = sheets[0];
      const pad = sheet0 ? getComputedStyle(sheet0) : null;
      const allRowNums = Array.from(
        doc.querySelectorAll('.a4-preview-sheet tbody tr td.col-serial')
      ).map((td) => td.textContent.trim());
      return {
        pages,
        layoutH,
        rowCount: doc.querySelectorAll('.a4-preview-sheet tbody tr').length,
        sheets: sheets.length,
        page1Rows: sheets[0]?.querySelectorAll('tbody tr').length ?? 0,
        page2Rows: sheets[1]?.querySelectorAll('tbody tr').length ?? 0,
        page3Rows: sheets[2]?.querySelectorAll('tbody tr').length ?? 0,
        tables: doc.querySelectorAll('.a4-preview-sheet table.rpt').length,
        feet: doc.querySelectorAll('.a4-page-foot').length,
        foot1: sheets[0]?.querySelector('.a4-page-foot-page')?.textContent ?? '',
        foot2: sheets[1]?.querySelector('.a4-page-foot-page')?.textContent ?? '',
        hasOrphanRpt: !!doc.querySelector('body > .rpt-doc'),
        sheetOverflow: sheets[0] ? getComputedStyle(sheets[0]).overflow : '',
        padTop: pad?.paddingTop ?? '',
        padBottom: pad?.paddingBottom ?? '',
        padTopPx: pad ? parseFloat(pad.paddingTop) : 0,
        padBottomPx: pad ? parseFloat(pad.paddingBottom) : 0,
        firstRow: allRowNums[0] || '',
        lastRow: allRowNums[allRowNums.length - 1] || '',
        iframeHeight: iframe.style.height,
      };
    },
    {
      fullHtml,
      bundleSrc: fs.readFileSync(bundlePath, 'utf8'),
      bodyHtml: extractBodyHtml(fullHtml),
    }
  );

  console.log(`Test: ${ROWS} rows, target ${TARGET_PAGES} pages`);
  console.log(JSON.stringify(result, null, 2));

  await page.screenshot({
    path: path.join(outDir, 'preview-2pages.png'),
    fullPage: true,
  });

  await browser.close();

  const ok =
    result.pages === TARGET_PAGES &&
    result.sheets === TARGET_PAGES &&
    result.page1Rows > 0 &&
    result.page2Rows > 0 &&
    result.rowCount === ROWS &&
    result.firstRow === '1' &&
    result.lastRow === String(ROWS) &&
    result.tables >= TARGET_PAGES &&
    result.feet === TARGET_PAGES &&
    !result.hasOrphanRpt &&
    result.foot1.includes(`Page 1 of ${TARGET_PAGES}`) &&
    result.foot2.includes(`Page 2 of ${TARGET_PAGES}`) &&
    result.padTopPx > 40 &&
    result.padBottomPx > 40;

  if (!ok) {
    console.error(`FAIL — expected full ${ROWS}-row report across ${TARGET_PAGES} pages`);
    process.exit(1);
  }

  console.log(
    `PASS — ${ROWS} rows → ${TARGET_PAGES} pages (${result.page1Rows}+${result.page2Rows}), full 1…${ROWS}`
  );
  console.log(`Screenshot: scripts/.test-output/preview-2pages.png`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
