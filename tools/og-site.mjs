// Builds public/og/site.png, the 1200x630 share card for the main pages (blog posts use og/blog.png).
// Run from the repo root with Playwright available:
//   CHROME=/path/to/chrome-headless-shell PLAYWRIGHT=/path/to/node_modules/playwright node tools/og-site.mjs
// It is a build step, not a runtime dependency: the server only serves the PNG this writes.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ME } from '../src/content.js';
import zlib from 'node:zlib';
import { readPlate, plateSvg } from '../src/engrave.js';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const font = (f) => `data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public', 'fonts', f)).toString('base64')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const plate = (n) => readPlate(zlib.gunzipSync(fs.readFileSync(path.join(root, 'public', 'art', `${n}.plate`))));
const bust = plateSvg(plate('antoninus'), { lines: 128 });

const html = `<!doctype html><html><head><style>
@font-face{font-family:Fell;src:url(${font('fell-roman.woff2')})}
@font-face{font-family:FellSC;src:url(${font('fell-sc.woff2')})}
@font-face{font-family:EBG;src:url(${font('ebg-italic.woff2')});font-style:italic}
html,body{margin:0;width:1200px;height:630px;background:#f3ebdd;color:#231a14}
.frame{position:absolute;inset:28px;border:1px solid #231a14;outline:1px solid #b9ab97;outline-offset:-7px;
  display:grid;grid-template-columns:1fr 420px;align-items:center;padding:0 56px 0 72px}
.kick{font:28px/1 FellSC,serif;letter-spacing:.14em;color:#6b5848}
h1{font:400 104px/0.95 Fell,serif;margin:18px 0 22px}
.role{font:italic 40px/1.2 EBG,serif;margin:0}
hr{border:0;border-top:3px double #231a14;width:420px;margin:30px 0}
.note{font:italic 27px/1.35 EBG,serif;color:#3d3027;margin:0;max-width:560px}
.bust svg{height:510px;fill:#8a2b1c;display:block}
</style></head><body><div class="frame">
<div><div class="kick">anotherdns.com</div><h1>${esc(ME.name)}</h1><p class="role">${esc(ME.role)}</p><hr>
<p class="note">Simulation, reinforcement learning and agent systems. The site restyles itself every hour.</p></div>
<div class="bust">${bust}</div></div></body></html>`;

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const out = path.join(root, 'public', 'og', 'site.png');
await page.screenshot({ path: out });
await browser.close();
console.log('wrote', out);
