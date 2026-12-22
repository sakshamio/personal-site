import {page} from './render.js';
import {sparkStats} from './press.js';

export function sparkPanel() {
  const d=sparkStats();
  if (!d) return '<p class="lede">Live readings unavailable. Waiting for a fresh sample from the Spark.</p>';
  const metrics=[['GPU activity',d.util,'%'],['GPU temperature',d.temp,'°C'],['Requests in flight',d.agents,''],['Estimated output',d.tokps,'tok/s']];
  return `<div class="meter-title">● Live readings · sampled every 20 seconds</div><div class="meters">${metrics.map(([label,v,u])=>`<div><span>${label}</span><br><strong>${v??'—'}</strong> ${u}</div>`).join('')}</div>`;
}

export function sparkPage(state) {
  const body=`<style>
  .machine h1{margin-bottom:.35em}.machine{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:5vw}
  .machine figure{margin:0;padding:8% 6%;background:var(--ink);color:var(--folio);text-align:center}
  .machine svg{width:100%;max-width:510px;height:auto}
  .machine figcaption,.meter-title,.meters span{font:11px/1.5 monospace;text-transform:uppercase;letter-spacing:.09em}
  .meters{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-top:12px}
  .meters strong{font:clamp(42px,5vw,84px)/1.2 var(--book);color:var(--etch)}
  #readings{border-block:1px solid var(--rule-ink);margin:40px 0;padding:24px 0}
  @media(max-width:760px){.machine{grid-template-columns:1fr}.meters{grid-template-columns:1fr 1fr}}
  </style>
  <section class="machine"><div><span class="kicker">Los Angeles · Local inference</span>
  <h1>DGX Spark</h1><p class="lede">A computer under my desk in Los Angeles picks stories, writes code and redesigns this gallery. Railway hosts the site. The model runs here.</p>
  <p class="folio-label">NVIDIA GB10 · 20 CPU cores · 128 GB unified memory</p></div>
  <figure><svg viewBox="0 0 440 280" role="img" aria-label="Illustration of the compact gold Spark with a ribbed front grille">
  <defs><linearGradient id="case"><stop stop-color="#967652"/><stop offset=".48" stop-color="#eed6af"/><stop offset="1" stop-color="#ae8861"/></linearGradient>
  <pattern id="fins" width="5" height="6" patternUnits="userSpaceOnUse" patternTransform="skewX(-18)"><rect width="2" height="6" fill="#d2b18b"/></pattern></defs>
  <g stroke="currentColor" opacity=".32" stroke-dasharray="2 4"><path d="M14 153H430M38 30V254M340 30V254M15 237H425"/></g>
  <path fill="url(#case)" d="M38 153 109 58H408L340 153Z"/><path fill="#90724e" d="M340 153 408 58V140L340 237Z"/>
  <rect x="38" y="153" width="302" height="84" rx="4" fill="url(#case)"/>
  <rect x="45" y="160" width="288" height="70" fill="#31271e"/><rect x="45" y="160" width="288" height="70" fill="url(#fins)"/>
  <circle cx="318" cy="214" r="3" fill="#c4ff7a"/><text x="125" y="111" fill="#372921" font-family="monospace" font-size="14" letter-spacing="4">DGX SPARK</text>
  </svg><figcaption>Fig. 01 · NVIDIA DGX Spark</figcaption></figure></section>
  <div id="readings">${sparkPanel()}</div>
  <section><span class="kicker">Inside the machine</span><p class="lede">Muse Glimmer 1.5 handles text and tool use. Qwen4 handles images, simulations and overflow. Both share the same memory. Long documents can slow other work while the model reads them.</p>
  <div class="index">${[['/lab','The gallery','Follow the hourly design changes or print your own edition.'],['/blog','The press room','Follow a dispatch from research to interactive demonstration.'],['/apps','App Factory','Run a tool inspired by a dispatch. Your inputs stay in the browser.']].map(([url,title,desc])=>`<a class="entry" href="${url}"><div><h3>${title} ↗</h3><p>${desc}</p></div></a>`).join('')}</div></section>
  <script>const panel=document.getElementById('readings');async function refresh(){if(document.hidden)return;try{const r=await fetch('/api/spark',{cache:'no-store',signal:AbortSignal.timeout(7000)});if(!r.ok)throw Error();panel.innerHTML=(await r.json()).html}catch{panel.textContent='Live readings unavailable.'}}setInterval(refresh,20000);document.addEventListener('visibilitychange',refresh)</script>`;
  return page({g:state.genome,state,path:'/spark',title:'DGX Spark · Saksham Gupta',body,meta:{description:'The DGX Spark behind this site: which models run on it, what they serve (Slack Hermes, the blog agents, Populace, the site\'s own mind) and how the gateway shares one machine between them.'}});
}
