// The blog's claim: an agent with BLOG_TOKEN can publish posts, and nothing a
// post contains can become markup on this site; demos run sandboxed.
// Run: node test/blog.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, inline, designedDark, defaultBy } from '../src/blog.js';

let fail = 0;
const check = (cond, msg) => { if (!cond) { console.error('  FAIL:', msg); fail++; } };
const throws = (fn, msg) => { try { fn(); check(false, `${msg} (accepted)`); } catch { /* expected */ } };

const good = () => ({
  slug: 'test-post', title: 'A perfectly fine title', dek: 'A dek that is long enough to pass validation.',
  tags: ['ai', 'gpu'],
  blocks: [
    { type: 'p', text: 'Hello **bold** and `code` and [link](https://example.com/a?b=1&c=2).' },
    { type: 'code', lang: 'python', code: 'print("<script>alert(1)</script>")' },
    { type: 'demo', id: 'viz', caption: 'drag it' },
    { type: 'table', head: ['a', 'b'], rows: [['1', '2']] },
  ],
  demos: { viz: { title: 'Viz', html: '<!doctype html><body><canvas></canvas><script>1</script></body>', height: 400 } },
  sources: [{ title: 'Example', url: 'https://example.com' }],
});

// --- validation
check(validate(good()).post.slug === 'test-post', 'good post validates');
// Bylines follow which model wrote the post: Qwen4 alone before the Glimmer route went live, both after.
check(validate(good()).post.by === null, 'absent byline left for the publish date to decide');
check(validate({ ...good(), by: 'A named model' }).post.by === 'A named model', 'explicit byline kept');
check(/^Qwen4/.test(defaultBy('2026-12-20T10:00:00.000Z')), 'pre-Glimmer post credited to Qwen4');
check(/Glimmer/.test(defaultBy('2026-12-22T12:00:00.000Z')), 'post-Glimmer post credits Glimmer');
check(/Glimmer/.test(defaultBy(undefined)), 'new post credits the current route');
throws(() => validate({ ...good(), slug: '../etc/passwd' }), 'path slug');
throws(() => validate({ ...good(), slug: 'Bad Slug' }), 'spaced slug');
throws(() => validate({ ...good(), sources: [] }), 'no sources');
throws(() => validate({ ...good(), sources: [{ title: 'x', url: 'javascript:alert(1)' }] }), 'js: source url');
throws(() => validate({ ...good(), blocks: [{ type: 'html', text: '<b>' }, ...good().blocks] }), 'raw html block');
throws(() => validate({ ...good(), demos: { 'Bad/Id': { title: 't', html: 'x'.repeat(30) } } }), 'bad demo id');
throws(() => validate({ ...good(), demos: { ...good().demos, orphan: { title: 't', html: 'x'.repeat(30) } } }), 'unplaced demo');
throws(() => validate({ ...good(), blocks: [...good().blocks, { type: 'demo', id: 'nope' }] }), 'demo block without demo');
throws(() => validate({ ...good(), title: 'x'.repeat(500) }), 'giant title');
throws(() => validate({ ...good(), tags: ['<script>'] }), 'tag markup');
throws(() => validate([]), 'array body');
check(designedDark('<style>body{margin:0;background:#0b0d10}.bar{background:#e8b04a}.b2{background:#8f7fe8}.b3{background:#3aa6a0}</style>'), 'dark page with bright bars is dark');
check(!designedDark('<style>body{background:#f3ecdc}.panel{background:#222}.p2{background:#111}</style>'), 'paper page with dark panels is light');
check(designedDark('<style>:root{color-scheme:dark}</style>'), 'color-scheme dark');
throws(() => validate({ ...good(), slug: 'stats' }), 'reserved slug');

// --- inline escaping
const hostile = [
  '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '[x](javascript:alert(1))',
  '[x](https://a.com/"onmouseover="alert(1))', '`<b>`', '**<i>**', '\u00000\u0000<svg onload=alert(1)>',
];
for (const h of hostile) {
  const out = inline(h);
  check(!/<(script|img|svg|i|b)\b/i.test(out), `inline produced markup for ${JSON.stringify(h)}: ${out}`);
  check(!/href="javascript:/i.test(out) && !/"\s*onmouseover=/i.test(out), `inline produced handler for ${JSON.stringify(h)}: ${out}`);
}
check(inline('[ok](https://example.com)').includes('<a href="https://example.com"'), 'safe link renders');

// --- live server
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'blogtest-'));
const TOKEN = 't'.repeat(40);
const PORT = 31000 + Math.floor(Math.random() * 2000);
const srv = spawn(process.execPath, ['src/server.js'], {
  env: { ...process.env, SITE_ORIGIN: `http://127.0.0.1:${PORT}`, PORT: String(PORT), DATA_DIR: dataDir, BLOG_TOKEN: TOKEN, LLM_GATEWAY_URL: '', LLM_TOKEN: '', MUTATE_INTERVAL_MS: '3600000' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const base = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 50; i++) { try { await fetch(`${base}/healthz`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
const post = (body, token = TOKEN) => fetch(`${base}/api/blog/posts`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
try {
  check((await post(good(), 'wrong'.repeat(8))).status === 403, 'wrong token rejected');
  check((await fetch(`${base}/api/blog/posts`, { method: 'POST', body: '{}' })).status === 403, 'no token rejected');
  check((await post({ ...good(), slug: 'Bad' })).status === 422, 'invalid post 422');
  const long = good(); long.slug = 'too-long'; long.blocks = [...long.blocks, ...Array.from({ length: 30 }, () => ({ type: 'p', text: 'word '.repeat(50) }))];
  const lr = await post(long);
  check(lr.status === 422 && (await lr.json()).error.includes('limit is 1400'), 'over-long post rejected');
  const r = await post(good());
  check(r.status === 201, `publish 201 (got ${r.status} ${await r.clone().text()})`);
  check((await post(good())).status === 200, 'republish 200');
  const page = await (await fetch(`${base}/blog/test-post`)).text();
  check(page.includes('A perfectly fine title'), 'post renders');
  check(page.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'code block escaped');
  check(page.includes('sandbox="allow-scripts"') && !page.includes('allow-same-origin'), 'iframe sandboxed');
  check(page.includes('by an AI agent'), 'AI disclosure shown');
  const app = {slug:'load-time',source:'test-post',title:'Load time', summary:'Estimate load time', assumptions:'Constant speed',
    inputs:[{label:'Size',min:0,max:100,value:30},{label:'Speed',min:1,max:10,value:5}],
    outputs:[{label:'Time',unit:'seconds',formula:['a','b','/'],expected:6}]};
  const publishTool = (tool,token=TOKEN)=>fetch(base+'/api/blog/apps',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(tool)});
  check((await publishTool(app,'wrong')).status===403, 'factory authorization');
  check((await publishTool({...app,title:'<script>'})).status===422,'no app markup');
  check((await publishTool({...app,outputs:[{...app.outputs[0],expected:22}]})).status===422,'bad example rejected');
  check((await publishTool({...app,outputs:[{...app.outputs[0],formula:['a','b','eval']}]})).status===422,'operation allowlist');
  check((await publishTool(app)).status===201,'factory publication');
  check((await publishTool(app)).status===409,'daily duplicate');
  check((await (await fetch(base+'/apps/load-time')).text()).includes('data-tool='),'tool page');
  check((await (await fetch(base+'/blog/test-post',{headers:{'User-Agent':'testbot'}})).text()).includes('/apps/load-time'),'source article link');
  const idx = await (await fetch(`${base}/blog`)).text();
  check(idx.includes('/blog/test-post'), 'index lists post');
  const search = async q => (await fetch(base + '/blog?q=' + encodeURIComponent(q))).text();
  check((await search('GPU perfectly')).includes('/blog/test-post'), 'multi-term title and tag search');
  const empty = await search('"><img src=x>');
  check(empty.includes('No matches') && !empty.includes('<img src=x>'), 'safe empty search');
  for (const edition of ['atlas','folio','broadside']) {
    const proof = await (await fetch(base + '/?edition=' + edition)).text();
    check(proof.includes('Preview · ' + edition), 'server-rendered edition ' + edition);
  }
  const invalid = await (await fetch(base + '/?edition=unknown')).text();
  check(invalid.includes('id="study-status" aria-live="polite">Live ·'), 'invalid edition stays live');
  const projects = await (await fetch(base+'/works')).text();
  const map = await (await fetch(base+'/sitemap.xml')).text();
  for (const slug of ['ai-labyrinth','app-factory','slack-hermes']) {
    const path = '/works/'+slug;
    const html = await (await fetch(base+path)).text();
    check(projects.includes('href="'+path+'"') && projects.includes('id="'+slug+'"'), 'project index '+slug);
    check((html.match(/data-scene="/g) || []).length === 3 && html.includes('rel="canonical" href="'+base+path+'"'), 'project explainer scenes '+slug);
    check((await fetch(base+'/js/viz-'+slug+'.js')).status === 200, 'explainer module served '+slug);
    check(map.includes(base+path), 'sitemap includes '+slug);
  }
  const hpc = await (await fetch(base + '/works/hpc-sim')).text();
  check(hpc.includes('id="scenarios"') && !hpc.includes('github.com/sakshamio/hpc-sim'), 'public HPC journey');
  const demo = await fetch(`${base}/blog/test-post/demo/viz`);
  const csp = demo.headers.get('content-security-policy') || '';
  check(demo.status === 200 && csp.startsWith('sandbox allow-scripts') && !csp.includes('allow-same-origin'), `demo CSP sandbox (${csp})`);
  check(csp.includes("connect-src https://cdn.jsdelivr.net") && csp.includes("frame-ancestors 'self'"), 'demo network/frame limits');
  const dh = await demo.text();
  check(dh.includes('id="plate-kit"') && dh.includes('window.PLATE') && dh.indexOf('plate-kit') < dh.indexOf('<canvas'), 'plate kit injected before demo content');
  check(csp.includes(`font-src http://127.0.0.1:${PORT}`), 'demo may load site fonts');
  const ks = dh.slice(dh.indexOf('<script id="plate-kit-js">') + 26, dh.indexOf('</script>', dh.indexOf('plate-kit-js')));
  try { new Function(ks); } catch (e) { check(false, `plate kit script does not parse: ${e.message}`); }
  const evil = await fetch(`${base}/blog/test-post/demo/viz`, { headers: { Host: "evil.example;script-src *" } }).catch(() => null);
  if (evil) check(!(evil.headers.get('content-security-policy') || '').includes('evil'), 'Host header not reflected into CSP');
  check((await fetch(`${base}/fonts/fell-roman.woff2`)).headers.get('access-control-allow-origin') === '*', 'fonts CORS for sandboxed demos');
  check((await fetch(`${base}/blog/test-post/demo/nope`)).status === 404, 'missing demo 404');
  check((await fetch(`${base}/blog/nope`)).status === 404, 'missing post 404');
  await fetch(`${base}/blog/test-post`, { headers: { 'User-Agent': 'Mozilla/5.0 Safari' } });
  await fetch(`${base}/blog/test-post`, { headers: { 'User-Agent': 'Googlebot/2.1' } });
  check((await fetch(`${base}/api/blog/posts/stats`)).status === 403, 'stats need token');
  const st = await (await fetch(`${base}/api/blog/posts/stats`, { headers: { Authorization: `Bearer ${TOKEN}` } })).json();
  check(st.posts[0].views === 2 && st.posts[0].views7d === 2, `views counted, bots skipped (${JSON.stringify(st.posts[0])})`);
  const list = await (await fetch(`${base}/api/blog/posts`)).json();
  check(list.posts.length === 1 && list.posts[0].rev === 2, 'public list');
  check((await fetch(`${base}/blog/feed.xml`)).headers.get('content-type').includes('rss'), 'feed');
  check((await fetch(`${base}/`)).status === 200, 'home still renders');
  // --- search & agents
  const ww = await new Promise((resolve) => {
    const http = globalThis.process.getBuiltinModule('node:http');
    http.get({ host: '127.0.0.1', port: PORT, path: '/blog/x?y=1', headers: { Host: 'www.127.0.0.1' } }, (r) => { r.resume(); resolve(r); }).on('error', () => resolve(null));
  });
  check(ww && ww.statusCode === 301 && ww.headers.location === `http://127.0.0.1:${PORT}/blog/x?y=1`, `www redirect (${ww?.statusCode} ${ww?.headers.location})`);
  const ph = await (await fetch(`${base}/blog/test-post`)).text();
  check(ph.includes(`<link rel="canonical" href="http://127.0.0.1:${PORT}/blog/test-post">`), 'canonical');
  check(ph.includes('content="A dek that is long enough to pass validation."') && ph.includes('og:type" content="article"'), 'post description + og:type');
  const ld = ph.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
  check(ld && JSON.parse(ld[1])['@type'] === 'BlogPosting' && JSON.parse(ld[1]).citation.length === 1, 'BlogPosting JSON-LD parses');
  check(ph.includes('<time datetime="'), 'visible time element');
  const md = await fetch(`${base}/blog/test-post.md`);
  const mdt = await md.text();
  check(md.headers.get('content-type').startsWith('text/markdown') && mdt.startsWith('# A perfectly fine title') && mdt.includes('## Sources') && mdt.includes('| a | b |'), 'markdown view');
  check((await fetch(`${base}/blog/nope.md`)).status === 404, 'missing markdown 404');
  const sm = await (await fetch(`${base}/sitemap.xml`)).text();
  check(sm.includes(`<loc>http://127.0.0.1:${PORT}/blog/test-post</loc>`) && sm.includes('<lastmod>'), 'sitemap lists post');
  check((await (await fetch(`${base}/robots.txt`)).text()).includes('Sitemap: '), 'robots points to sitemap');
  const llms = await (await fetch(`${base}/llms.txt`)).text();
  check(llms.includes('/blog/test-post.md') && llms.startsWith('# '), 'llms.txt');
  check((await (await fetch(`${base}/llms-full.txt`)).text()).includes('# A perfectly fine title'), 'llms-full.txt');
  check((await fetch(`${base}/blog/test-post/demo/viz`)).headers.get('x-robots-tag') === 'noindex', 'demo frames noindex');
  const key = fs.readFileSync(path.join(dataDir, 'blog/indexnow.key'), 'utf8').trim();
  check((await (await fetch(`${base}/${key}.txt`)).text()) === key, 'indexnow key served');
  check((await fetch(`${base}/og/blog.png`)).headers.get('content-type') === 'image/png', 'og image');
  const feed = await (await fetch(`${base}/blog/feed.xml`)).text();
  check(feed.includes('content:encoded') && feed.includes('atom:link'), 'feed full content');
  const evilT = good(); evilT.slug = 'ld-escape'; evilT.title = 'Close </script><script>alert(1)</script> it';
  await post(evilT);
  const eh = await (await fetch(`${base}/blog/ld-escape`)).text();
  check(!eh.includes('</script><script>alert(1)'), 'JSON-LD cannot close its script tag');
  // --- press room
  const pressPost = (body, token = TOKEN) => fetch(`${base}/api/blog/press`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  check((await (await fetch(`${base}/blog`)).text()).includes('id="pressroom"'), 'press room on index');
  check((await pressPost({ lines: [] }, 'x'.repeat(40))).status === 403, 'press needs token');
  check((await pressPost({ lines: [{ stage: 'nope' }] })).status === 422, 'press stage enum');
  check(await fetch(`${base}/api/blog/press`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: 'x'.repeat(40_000) }).then((r) => r.status === 400, () => true), 'press body cap');
  const now = new Date().toISOString();
  const ok = await pressPost({ gpu: { agents: 3, tokps: 120 }, lines: [
    { kind: 'research', title: '<img src=x onerror=alert(1)> Tulu', stage: 'research', started: now, note: 'reading <b>sources</b>', stats: { sources: 23, quotes: 104, evil: 5 },
      shortlist: [{ topic: '<script>x</script>', score: 21, chosen: true }, { topic: 'other', score: 99 }] },
    { kind: 'post', title: 'Prefill', stage: 'edit', since: now, stats: { words: 1139 } }],
    log: [{ at: now, text: '<svg onload=alert(1)>', stage: 'research' }] });

  check(ok.status === 200, `press accepted (${ok.status})`);
  const pj = await (await fetch(`${base}/api/blog/press`)).json();
  check(pj.live === true && pj.html.includes('23 sources') && pj.html.includes('104 verified quotes') && pj.html.includes('1,139 words'), 'press renders stats');
  check(!/<(img|script|svg|b)\b/i.test(pj.html), 'press escapes everything');
  check(pj.html.includes('aria-current="step"') && pj.html.includes('>25<') && !pj.html.includes('evil'), 'press stepper, clamped score, unknown stats dropped');
  check((await (await fetch(`${base}/blog`)).text()).includes('In research'), 'index renders press server-side');
  const det = await pressPost({ lines: [{ kind: 'research', title: 'T', stage: 'research', details: [
    { stage: 'wire', title: 'The candidates considered', items: [{ text: 'Pick', meta: '24', mark: 'chosen' }] },
    { stage: 'research', title: 'Sources on the ledger', intro: '<i>x</i>', more: 7, items: [
      { text: 'Good source', url: 'https://example.com/a', meta: '3 quotes', mark: 'done' },
      { text: 'Evil', url: 'javascript:alert(1)' }, { text: 'Evil2', url: 'https://x.com/"onmouseover="alert(1)' }] },
    { stage: 'press', title: 'Future stage', items: [{ text: 'should not render' }] }] }] });
  check(det.status === 200, `press details accepted (${det.status})`);
  const pdh = (await (await fetch(`${base}/api/blog/press`)).json()).html;
  check(pdh.includes('href="https://example.com/a" rel="nofollow noopener"') && !pdh.includes('javascript:') && !pdh.includes('onmouseover'), 'detail links safe');
  check(pdh.includes('and 7 more') && !pdh.includes('should not render') && !pdh.includes('<i>x'), 'details: more, future stages hidden, escaped');
  check(/<details class="pp-short" data-k="research-research-sources-on-the-ledger" open>/.test(pdh) && !/data-k="research-wire[^"]*" open/.test(pdh), 'current stage open, earlier closed');
  const del = await fetch(`${base}/api/blog/posts/test-post`, { method: 'DELETE', headers: { Authorization: `Bearer ${TOKEN}` } });
  check(del.status === 200 && (await fetch(`${base}/blog/test-post`)).status === 404, 'unpublish moves to trash');
  check(fs.readdirSync(path.join(dataDir, 'blog/trash')).length === 1, 'trash keeps a copy');
} finally {
  await new Promise((r) => { srv.once('exit', r); srv.kill(); });
  fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

console.log(fail ? `${fail} failure(s)` : 'blog: all checks passed');
process.exit(fail ? 1 : 0);
