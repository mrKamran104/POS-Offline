/**
 * Simulates PrintPreviewFrame writeHtml + inject flow.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');

function readCss() {
  const base = fs.readFileSync(path.join(root, 'backend/reports/reportBase.css'), 'utf8');
  const table = fs.readFileSync(path.join(root, 'backend/reports/reportTable.css'), 'utf8');
  return base
    .replaceAll('__PAGE_WIDTH__', '210mm')
    .replaceAll('__PAGE_MIN_HEIGHT__', '297mm')
    .replaceAll('__PAGE_SIZE__', 'A4')
    .concat('\n', table);
}

function buildFullHtml(rowCount = 50) {
  const rows = Array.from({ length: rowCount }, (_, i) => {
    const n = i + 1;
    return `<tr>
      <td class="col-serial c-center">${n}</td>
      <td class="col-date c-left">2026-01-15</td>
      <td class="col-text col-fill c-left">Kamran</td>
      <td class="col-text c-left">create</td>
      <td class="col-text c-left">purchase_order</td>
      <td class="col-text col-fill c-left">Event ${n}</td>
    </tr>`;
  }).join('');
  const css = readCss();
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>${css}</style></head>
<body data-promo="Powered by Payilo Pharmacy">
<div class="rpt-doc">
  <div class="rpt-head"><div class="rpt-head-row"><div class="rpt-brand"><div class="rpt-shop">Test</div></div>
  <div class="rpt-head-right"></div></div>
  <div class="rpt-head-doc"><div class="rpt-head-doc-left"><div class="rpt-title">Audit Log</div></div></div></div>
  <table class="rpt"><thead><tr>
    <th class="col-serial c-center">#</th><th class="col-date c-left">Date</th>
    <th class="col-text col-fill c-left">User</th><th class="col-text c-left">Action</th>
    <th class="col-text c-left">Entity</th><th class="col-text col-fill c-left">Details</th>
  </tr></thead><tbody>${rows}</tbody></table>
</div></body></html>`;
}

function extractBodyHtml(fullHtml) {
  const match = fullHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  return match ? match[1] : fullHtml;
}

function extractStyleCss(fullHtml) {
  const match = fullHtml.match(/<style[^>]*>([\s\S]*?)<\/style>/i);
  return match ? match[1] : null;
}

async function main() {
  const bundlePath = path.join(root, 'scripts/.test-output/pageFeet.bundle.js');
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  await page.setContent(`
    <html><body>
      <div id="host" style="width:794px;height:12000px">
        <iframe id="preview" src="about:blank" style="width:794px;height:320px;border:0"></iframe>
      </div>
    </body></html>
  `);

  const fullHtml = buildFullHtml(50);
  const bodyHtml = extractBodyHtml(fullHtml);
  const css = extractStyleCss(fullHtml);

  const result = await page.evaluate(
    async ({ bodyHtml, css, bundlePath: _bp }) => {
      const iframe = document.getElementById('preview');
      const doc = iframe.contentDocument;
      doc.open();
      doc.write(
        '<!DOCTYPE html><html><head><style id="s"></style></head><body></body></html>'
      );
      doc.close();
      doc.querySelector('style').textContent = css;
      doc.body.innerHTML = bodyHtml;

      // Load PageFeet bundle
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = '/bundle.js';
        s.onload = resolve;
        s.onerror = reject;
        iframe.contentDocument.head.appendChild(s);
      }).catch(() => {
        /* inline below */
      });

      return {
        hasRpt: !!doc.querySelector('.rpt-doc'),
        rowCount: doc.querySelectorAll('tbody tr').length,
        iframeH: iframe.style.height,
      };
    },
    { bodyHtml, css }
  );

  // Serve bundle via route
  await page.route('**/bundle.js', (route) => {
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      path: bundlePath,
    });
  });

  // Re-run with route
  await page.evaluate(
    async ({ bodyHtml, css }) => {
      const iframe = document.getElementById('preview');
      const doc = iframe.contentDocument;
      doc.open();
      doc.write(
        '<!DOCTYPE html><html><head></head><body></body></html>'
      );
      doc.close();
      const style = doc.createElement('style');
      style.textContent = css;
      doc.head.appendChild(style);
      doc.body.innerHTML = bodyHtml;

      await new Promise((resolve, reject) => {
        const s = doc.createElement('script');
        s.src = 'http://localhost/bundle.js';
        s.onload = resolve;
        s.onerror = () => reject(new Error('bundle load failed'));
        doc.head.appendChild(s);
      });

      iframe.style.height = '12000px';
      const pages = PageFeet.injectA4PreviewFeet(doc, 'portrait');
      const sheets = doc.querySelectorAll('.a4-preview-sheet');
      return {
        pages,
        sheets: sheets.length,
        p1: sheets[0]?.querySelectorAll('tbody tr').length ?? 0,
        p2: sheets[1]?.querySelectorAll('tbody tr').length ?? 0,
        bodyKids: Array.from(doc.body.children).map((c) => c.className),
      };
    },
    { bodyHtml, css }
  ).then((r) => {
    console.log('Frame simulation:', JSON.stringify(r, null, 2));
    if (r.sheets < 2 || r.p2 === 0) process.exitCode = 1;
  });

  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
