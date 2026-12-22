import fs from 'node:fs';
import path from 'node:path';
import {page,esc} from './render.js';
import {inference} from './studio.js';
import {validateTool} from './tool-engine.js';

let dir;
const tools = new Map();
const day = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles'}).format(new Date());
export const catalog = () => [...tools.values()].sort((a,b)=>b.date.localeCompare(a.date));
export function initFactory(base) {
  dir = path.join(base,'apps');
  fs.mkdirSync(dir,{recursive:true});
  for (const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json'))) {
    try {
      const data=JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'));
      const tool=validateTool(data);
      if (tool.slug==='inference-stopwatch' && !tool.kind)
        tool.summary='Schedule a mix of short chats and long inference jobs. Compare queue policies, inspect deadlines and add your own latency estimates.';
      if (/^\d{4}-\d{2}-\d{2}$/.test(data.date)) tools.set(tool.slug,{...tool,date:data.date});
    } catch { console.warn('Skipping invalid factory file',f); }
  }
}
export async function factoryApi(req, {authorized,readBody,posts}) {
  if (req.method==='GET') return [200,{apps:catalog()}];
  if (req.method!=='POST') return [405,{error:'POST or GET only'}];
  if (!authorized(req)) return [403,{error:'forbidden'}];
  if (!dir) return [503,{error:'no storage'}];
  let tool;
  try { tool=validateTool(JSON.parse(await readBody(req,32000))); }
  catch (e) {return [422,{error:e.message}];}
  if (!posts.has(tool.source)) return [422,{error:'Missing source article'}];
  tool.date=day();
  if (tools.has(tool.slug) || catalog().some(t=>t.date===tool.date || t.source===tool.source || t.title.toLowerCase()===tool.title.toLowerCase()))
    return [409,{error:'Duplicate app, article or publication day'}];
  const file=path.join(dir,tool.slug+'.json');
  fs.writeFileSync(file+'.tmp',JSON.stringify(tool));
  fs.renameSync(file+'.tmp',file);
  tools.set(tool.slug,tool);
  return [201,{url:'/apps/'+tool.slug}];
}
export function factoryNote(source) {
  const t=source ? catalog().find(x=>x.source===source) : catalog()[0];
  if (source && !t) return '';
  return `<aside style="margin:1.2em 0;border-block:1px solid var(--rule);padding:1em 0">
    <a class="pr-sc" href="/apps">App Factory ↗</a> · <a href="/spark">Inside the Spark</a>
    ${t ? `<div style="font-size:1.25em;margin:.3em 0"><a href="/apps/${t.slug}">${esc(t.title)} →</a></div>${esc(t.summary)}` : ' · Daily browser tools'}
    </aside>`;
}
const css=`<style>
.stage>section h1+.lede{margin-top:clamp(24px,3vw,48px)}.workbench{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5vw;margin:36px 0}
.workbench label,.workbench .metric{display:block;border-top:1px solid var(--rule-ink);padding:16px 0;font:21px/1.25 var(--book)}
.workbench input{display:block;width:100%;padding:.4em;background:var(--folio);border:1px solid var(--rule-ink);font:24px var(--book);color:var(--ink);margin-top:6px}
.workbench small,.workbench span{font:12px/1.5 monospace;color:var(--etch)}
.workbench output{display:inline-block;font:clamp(36px,4vw,68px) var(--book);color:var(--etch);overflow-wrap:anywhere;max-width:100%}
.workbench button{background:none;cursor:pointer}
@media(max-width:680px){.workbench{grid-template-columns:1fr}}
.studio{margin:36px 0;padding:clamp(14px,3vw,42px);border:1px solid var(--rule-ink);background:var(--folio);font:19px/1.4 var(--book);overflow-wrap:anywhere}
.studio button,.studio input{font:inherit;color:var(--ink);border:1px solid var(--rule-ink);background:var(--folio);padding:8px 12px;border-radius:0;min-width:0}
.studio button{cursor:pointer;font:13px/1.4 monospace}
.studio button:hover,.studio [aria-pressed=true]{background:var(--etch);color:var(--folio)}
.studio button:disabled{opacity:.5;cursor:default}
.studio input:invalid{border-color:#c65338}
.studio .tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0}
.studio .tools input{width:72px}
.studio .metrics,.studio .weights{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:18px;border-block:1px solid var(--rule-ink);padding:20px 0;margin:24px 0}
.studio .metrics strong{display:block;font:clamp(32px,4vw,64px)/1.1 var(--book);letter-spacing:-.045em;color:var(--etch)}
.studio .metrics span,.studio .subhead,.studio .record label,.studio .axis{font:11px/1.5 monospace;text-transform:uppercase;letter-spacing:.07em}
.studio .subhead{font-size:13px;margin:32px 0 12px}
.studio .axis{display:flex;justify-content:space-between;margin-left:42px}
.studio .lane{display:grid;grid-template-columns:42px 1fr;align-items:center;margin:6px 0;font:13px monospace}
.studio .track{position:relative;display:flex;height:50px;background:color-mix(in srgb,var(--etch) 7%,transparent)}
.studio .block{position:absolute;top:0;bottom:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--etch);color:var(--folio);padding:0;border:1px solid var(--folio)}
.studio .late{background-image:repeating-linear-gradient(120deg,transparent 0 4px,#8887 4px 7px)}
.studio .block:focus-visible{z-index:2;outline:3px double var(--ink)}
.studio .block:hover{filter:brightness(1.35);text-decoration:underline}
.studio .scoreboard{display:grid;grid-template-columns:2fr repeat(3,1fr);gap:0 8px;font-variant-numeric:tabular-nums}
.studio .scoreboard>*{border-bottom:1px solid var(--rule-ink);padding:10px 0}
.studio .record{display:flex;align-items:end;gap:10px;border-top:1px solid var(--rule-ink);padding:12px 0}
.studio .record label{flex:1;min-width:0}
.studio .record label:first-child{flex:2}
.studio .record input,.studio .weights input{display:block;width:100%;font:18px var(--book);margin-top:5px;accent-color:var(--etch)}
.studio .rank{margin:18px 0}
.studio .rank .track{height:20px}
.studio .rank .track span{background:var(--etch);border-right:1px solid var(--folio)}
.studio .small,.studio small{font-size:16px;text-align:left}
.studio #notice{font-style:italic;color:var(--etch)}
@media(max-width:800px){
 .studio .record{display:grid;grid-template-columns:1fr 1fr}
 .studio .metrics{grid-template-columns:1fr 1fr}
 .studio .scoreboard{font-size:16px}
 .studio .metrics strong{font-size:clamp(22px,6vw,32px)}
 .studio button{padding:9px;font-size:12px}
 .studio .block{padding:0}
}
</style>`;
export function factoryPage(state, slug, posts) {
  const t=tools.get(slug);
  if (slug && !t) return null;
  const studio = t?.kind ? t : t?.slug==='inference-stopwatch' ? {...inference,slug:t.slug} : null;
  const body = t ? `<section><a class="kicker" href="/apps">← App Factory · ${t.date}</a>
    <h1>${esc(t.title)}</h1><p class="lede">${esc(t.summary)}</p>
    ${studio ? `<div class="studio" data-studio="${esc(JSON.stringify(studio))}"></div>
      <script type="module" src="/js/studio-ui.js"></script>
      ${!t.kind ? '<p class="lede">This simulation uses illustrative service times and independent workers. Real GPUs share resources and can batch requests. Use the stopwatch below to add a job with your own service time.</p><h2>Single request</h2>' : ''}` : ''}
    ${!t.kind ? `<div class="workbench" data-tool="${esc(JSON.stringify(t))}"><div>
    ${t.inputs.map(i=>`<label>${esc(i.label)} <span>${i.min} – ${i.max}</span><input type="number" step="any" min="${i.min}" max="${i.max}" value="${i.value}" required></label>`).join('')}
    <button class="btn" data-save>Save comparison</button> <button class="btn" data-reset>Reset</button>
    <p role="status"></p></div><div aria-live="polite">
    ${t.outputs.map(o=>`<div class="metric">${esc(o.label)}<br><output></output> ${esc(o.unit)}<br><small></small></div>`).join('')}
    </div></div><script type="module" src="/js/tool-engine.js"></script>` : ''}
    <p class="lede">${esc(t.assumptions)}</p>
    <p>Your inputs stay in your browser. Check the assumptions before using the results.</p>
    ${posts.has(t.source)?`<a href="/blog/${t.source}">Read the dispatch · ${esc(posts.get(t.source).title)} →</a>`:''}
    </section>`
    : `<section><a class="kicker" href="/blog">Dispatches from the Spark</a><h1>App Factory</h1>
    <p class="lede">A daily experiment in turning reporting into browser tools. The <a href="/spark">DGX Spark</a> turns a question from the blog into a scheduling experiment or a decision workspace. Edit the data, pin a baseline and export your results. Starting scenarios are illustrative.</p>
    <div class="index">${catalog().map(x=>`<a class="entry" href="/apps/${x.slug}"><div><span class="folio-label">${x.date} · ${x.kind==='matrix'?'Decision studio':x.kind==='queue'||x.slug==='inference-stopwatch'?'Simulation':'Calculator'}</span><h3>${esc(x.title)}</h3><p>${esc(x.summary)}</p></div></a>`).join('')||'The first tool is in preparation.'}</div></section>`;
  return page({g:state.genome,state,path:slug?'/apps/'+slug:'/apps',title:(t?.title||'App Factory')+' · Saksham Gupta',body:css+body});
}
