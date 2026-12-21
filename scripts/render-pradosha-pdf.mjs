#!/usr/bin/env node
/**
 * Render the Pradosha Kala pooja book to PDF.
 *
 * Shell/Node exception to the Python-first script rule: the pages are only
 * complete after their JavaScript runs (the Sankalpam calendar values and the
 * Pradosha time widget are computed in the browser), and Playwright's Chromium
 * is also the only renderer here that shapes Tamil grantha and Devanagari
 * correctly. Both require a real browser, so this stage is Node.
 *
 * Usage:
 *   node scripts/render-pradosha-pdf.mjs \
 *     --manifest manifest.json --fonts ./fonts --out book.pdf \
 *     --base-url https://saivam.cloud \
 *     --date 2026-07-26 --locationid 47.0451,-122.8950 [--time 19:30] \
 *     [--keep-html book.html]
 */

import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const manifestPath = arg('manifest');
const fontsDir = arg('fonts');
const outPdf = arg('out');
const baseUrl = arg('base-url', 'https://saivam.cloud').replace(/\/$/, '');
const date = arg('date');
const locationId = arg('locationid');
const time = arg('time');
const keepHtml = arg('keep-html');

if (!manifestPath || !fontsDir || !outPdf) {
  console.error('Usage: --manifest <json> --fonts <dir> --out <pdf> [--base-url ...] [--date ...] [--locationid ...] [--time ...]');
  process.exit(1);
}

const FONT_FACES = [
  ['NotoSans', 'NotoSans-Regular.ttf', 400, 'normal'],
  ['NotoSans', 'NotoSans-Bold.ttf', 700, 'normal'],
  ['NotoSans', 'NotoSans-Italic.ttf', 400, 'italic'],
  ['NotoSansTamil', 'NotoSansTamil-Regular.ttf', 400, 'normal'],
  ['NotoSansTamil', 'NotoSansTamil-Bold.ttf', 700, 'normal'],
  ['NotoSansDevanagari', 'NotoSansDevanagari-Regular.ttf', 400, 'normal'],
  ['NotoSansDevanagari', 'NotoSansDevanagari-Bold.ttf', 700, 'normal'],
  // Monochrome emoji: the pages use 📅 🪔 📖 etc. as section markers.
  ['NotoEmoji', 'NotoEmoji-Regular.ttf', 400, 'normal'],
];

function fontCss(dir) {
  return FONT_FACES.map(([family, file, weight, style]) =>
    `@font-face{font-family:'${family}';src:url('${pathToFileURL(path.resolve(dir, file)).href}') format('truetype');` +
    `font-weight:${weight};font-style:${style};font-display:block;}`
  ).join('\n');
}

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const pages = JSON.parse(await readFile(manifestPath, 'utf8'));
const slugs = pages.map((p) => p.slug);

const query = new URLSearchParams();
if (date) query.set('date', date);
if (locationId) query.set('locationid', locationId);
const qs = query.toString() ? `?${query}` : '';

// Playwright has no download for this host's Ubuntu release, so allow an
// already-present Chromium to be pointed at explicitly.
const executablePath = arg('chromium', process.env.CHROMIUM_PATH);
const TIMEZONE = arg('timezone', 'America/Los_Angeles');
const OFFSET = arg('utc-offset', '-07:00');

const browser = await chromium.launch(executablePath ? { executablePath } : {});
const context = await browser.newContext({
  viewport: { width: 1200, height: 1600 },
  // Render in the worship location's zone so times print as they are recited.
  timezoneId: TIMEZONE,
  locale: 'en-US',
});
// The Pradosha widget reports "today"; pin the browser clock to the requested
// occasion so it reports that day rather than the day the PDF was built.
if (date) {
  const fixed = new Date(`${date}T${time || '20:00'}:00${OFFSET}`);
  if (!Number.isNaN(fixed.getTime())) await context.clock.setFixedTime(fixed);
}

const page = await context.newPage();
page.on('pageerror', (e) => console.error(`    page error: ${e.message}`));

const sections = [];
const toc = [];

for (const [i, entry] of pages.entries()) {
  const url = `${baseUrl}/${entry.slug}/${qs}`;
  console.error(`  [${String(i + 1).padStart(2)}/${pages.length}] ${url}`);

  await page.goto(url, { waitUntil: 'networkidle', timeout: 120000 });

  // The Sankalpam page computes its calendar values from its own date/time
  // inputs, which default to "now" — drive them to the requested occasion.
  const hasSankalpam = await page.locator('#sankalpam-date').count();
  if (hasSankalpam && date) {
    await page.evaluate(
      ([d, t]) => {
        const di = document.getElementById('sankalpam-date');
        const ti = document.getElementById('sankalpam-time');
        if (di) {
          di.value = d;
          di.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (ti && t) {
          ti.value = t;
          ti.dispatchEvent(new Event('change', { bubbles: true }));
        }
      },
      [date, time]
    );
    // Wait for the widget to finish: its status element empties on success.
    await page
      .waitForFunction(
        () => {
          const s = document.getElementById('sankalpam-status');
          return s && s.textContent.trim() === '';
        },
        { timeout: 60000 }
      )
      .catch(() => console.error('    warning: sankalpam status did not clear'));
  }

  // Give any remaining widget work (pradosha dates, panchanga panel) time to land.
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.fonts.ready);

  const { title, html } = await page.evaluate((knownSlugs) => {
    const main = document.querySelector('main');
    if (!main) return { title: document.title, html: '' };

    // Mark runtime-hidden elements in the live DOM *before* cloning. Comparing
    // live and cloned node lists by index does not work: any removal from the
    // clone shifts every later index and silently deletes visible content.
    main.querySelectorAll('*').forEach((el) => {
      if (getComputedStyle(el).display === 'none') el.setAttribute('data-print-hidden', '');
    });

    const clone = main.cloneNode(true);

    clone
      .querySelectorAll(
        'script, noscript, .skip-to-main, .panchanga-version, .nav-sidebar, [data-print-hidden]'
      )
      .forEach((el) => el.remove());

    main.querySelectorAll('[data-print-hidden]').forEach((el) =>
      el.removeAttribute('data-print-hidden')
    );

    const slugOf = (href) => {
      try {
        const u = new URL(href, location.origin);
        if (u.origin !== location.origin) return null;
        return u.pathname.replace(/^\/|\/$/g, '').replace(/\.md$/, '').replace(/\.html$/, '');
      } catch {
        return null;
      }
    };

    clone.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href');
      if (href.startsWith('#')) return;
      const s = slugOf(href);
      if (s && knownSlugs.includes(s)) a.setAttribute('href', `#sec-${s}`);
      else a.setAttribute('href', new URL(href, location.origin).href);
    });

    const body = clone.querySelector('.wrapper') || clone;
    return { title: document.title, html: body.innerHTML };
  }, slugs);

  if (!html) {
    console.error(`    warning: no content extracted for ${entry.slug}`);
  }

  // Namespace ids so anchors from different pages cannot collide.
  const scoped = html.replace(/\sid="([^"]+)"/g, ` id="${entry.slug}--$1"`);

  const heading = escapeHtml(title || entry.label);
  toc.push(`<li><a href="#sec-${entry.slug}">${heading}</a></li>`);
  sections.push(
    `<div class="section" id="sec-${entry.slug}">` +
      `<div class="section-title"><h1><span class="section-num">Section ${i + 1}</span>${heading}</h1></div>` +
      scoped +
      `</div>`
  );
}

const css = fontCss(fontsDir) + '\n' + (await readFile(path.resolve(path.dirname(new URL(import.meta.url).pathname), 'pradosha-book.css'), 'utf8'));

const occasion = [
  date ? `Calendar values for ${date}` : null,
  locationId ? `Location ${locationId} (Olympia, Washington)` : null,
].filter(Boolean);

const book = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Pradosha Kala Pooja — Complete Text</title>
<style>${css}</style>
</head>
<body>

<div class="cover">
  <div class="om">ॐ</div>
  <h1>ப்ரதோஷ காலம்</h1>
  <div class="sub">Pradosha Kala Pooja</div>
  <div class="sub">Complete Collection of Worship Texts</div>
  <div class="meta">
    ${pages.length} sections<br>
    Tamil (grantha) script with romanized transliteration<br>
    ${occasion.join('<br>')}${occasion.length ? '<br>' : ''}
    saivam.cloud
  </div>
</div>

<div class="toc">
  <h1>Contents</h1>
  <div class="print-note">
    Calendar-dependent values (Sankalpam and Pradosha times) were captured for
    ${escapeHtml(date || 'the build date')}${locationId ? ` at ${escapeHtml(locationId)}` : ''}.
    Re-read them for your own occasion and place.
  </div>
  <ol>${toc.join('')}</ol>
</div>

${sections.join('\n')}

</body>
</html>
`;

const htmlPath = keepHtml
  ? path.resolve(keepHtml)
  : path.resolve(path.dirname(path.resolve(outPdf)), '.pradosha-book.html');
await writeFile(htmlPath, book, 'utf8');
console.error(`  assembled HTML: ${htmlPath} (${(book.length / 1024).toFixed(0)} KB)`);

const printPage = await context.newPage();
await printPage.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
await printPage.evaluate(() => document.fonts.ready);

await printPage.pdf({
  path: path.resolve(outPdf),
  format: 'A4',
  printBackground: true,
  displayHeaderFooter: true,
  margin: { top: '20mm', bottom: '18mm', left: '16mm', right: '16mm' },
  headerTemplate:
    `<div style="width:100%;font-size:8px;color:#8a9a92;padding:0 16mm;font-family:sans-serif;` +
    `display:flex;justify-content:space-between;"><span>Pradosha Kala Pooja</span><span>saivam.cloud</span></div>`,
  footerTemplate:
    `<div style="width:100%;font-size:8px;color:#8a9a92;padding:0 16mm;font-family:sans-serif;` +
    `text-align:center;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
});

await browser.close();
console.error(`Wrote ${path.resolve(outPdf)}`);
