import { esc, page, bustBlock, ago, fieldBand, friezeBar } from './render.js';
import { MOTIFS } from './ascii.js';
import { ME, INTRO, PROJECTS, RESUME } from './content.js';
import { palette, SCHEMA, effective } from './genome.js';
import { arcProgress } from './mind.js';
import { explainerFor } from './explainers.js';

const n2 = (i) => String(i + 1).padStart(2, '0');

export function home(state) {
  const g = state.genome;
  const body = `
<section class="hero">
  ${bustBlock(g)}
  <div class="herotext">
    <span class="kicker">Specimen 01 &middot; living exhibit</span>
    <h1>${esc(ME.name)}</h1>
    <p class="lede" style="margin-top:30px">${esc(g.tagline)}</p>
    <p class="small muted">${esc(ME.role)} &middot; ${esc(ME.where)}</p>
    <a class="btn" href="/works">View the collection</a>
    <a class="btn" href="/dossier" style="margin-left:10px">Read the dossier</a>
  </div>
</section>

<div class="flow">
<div class="blk-field">${fieldBand(g)}</div>

<div class="blk-placard">
<section class="placard">
  <span class="kicker">Placard</span>
  ${INTRO.map((t) => `<p class="lede">${esc(t)}</p>`).join('\n  ')}
  <p class="note" id="op-note">${esc(g.note)} <span class="pill${g.by === 'reflex' ? ' reflex' : ''}" id="op-by">${esc(g.by)}</span></p>
  <div class="summon" id="summon-box" hidden>
    <button class="btn" id="summon">Summon an operation</button>
    <span class="summonmsg" id="summon-msg">Ask the Spark to operate on this page now</span>
  </div>
  <div class="think" id="think" aria-live="polite"></div>
</section>
${friezeBar(g)}
</div>

<section class="blk-collection">
  <span class="kicker">The collection</span>
  <h2>Four things that run</h2>
  <div class="index">
    ${PROJECTS.map((p, i) => `<a class="entry" data-id="${esc(p.id)}" href="/works/${esc(p.id)}">
      <span class="num">${n2(i)}</span>
      <div>
        <h3>${esc(p.name)}</h3>
        <p>${esc(p.blurb)}</p>
      </div>
    </a>`).join('\n    ')}
  </div>
  <a class="btn" href="/works" style="margin-top:34px">All four in full</a>
</section>
</div>`;
  return page({ g, state, path: '/', title: `${ME.name} — ${ME.role}`, body });
}

export function works(state) {
  const g = state.genome;
  const body = `
<section>
  <span class="kicker">The collection</span>
  <h1>Works</h1>
  <p class="lede" style="margin-top:22px">Four systems, all of which run rather than demo. Each is built to be measured: an oracle, a calibration set, or a number that would be embarrassing if it were wrong.</p>
</section>

<section class="specs" style="margin-top:40px">
  ${PROJECTS.map((p, i) => `<article class="spec" data-id="${esc(p.id)}">
    <pre class="motif" aria-hidden="true">${esc(MOTIFS[p.motif] || MOTIFS.column)}</pre>
    <div>
      <span class="num">${n2(i)}</span>
      <h3 style="margin-top:14px">${esc(p.name)}</h3>
      <span class="tag">${esc(p.tag)}</span>
      <p>${esc(p.blurb)}</p>
      <p class="muted">${esc(p.detail)}</p>
      <ul class="facts">
        ${p.facts.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join('\n        ')}
      </ul>
      ${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}
      <a class="btn" href="/works/${esc(p.id)}">Interactive explainer</a>
      <a class="btn" href="${esc(p.url)}" rel="noopener" style="margin-left:10px">View source</a>
    </div>
  </article>`).join('\n  ')}
</section>`;
  return page({ g, state, path: '/works', title: `Works — ${ME.name}`, body });
}

export function dossier(state) {
  const g = state.genome;
  const r = RESUME;
  const body = `
<section>
  <span class="kicker">Dossier</span>
  <h1>Resume</h1>
  <p class="lede" style="margin-top:22px">${esc(ME.role)} &middot; ${esc(ME.where)}</p>
  <p class="small">
    <a href="mailto:${esc(ME.email)}">${esc(ME.email)}</a> &middot;
    <a href="${esc(ME.github)}">GitHub</a> &middot;
    <a href="${esc(ME.site)}">embedding.one</a>${ME.showPhone ? ` &middot; ${esc(ME.phone)}` : ''}
  </p>
</section>

<section class="panel" style="margin-top:48px">
  <span class="kicker">Work experience</span>
  ${r.experience.map((j) => `
  <div class="job">
    <div class="jobhead">
      <h3>${esc(j.role)}</h3>
      <span class="org">${esc(j.org)}</span>
      <span class="muted small">${esc(j.place)}</span>
      <span class="when">${esc(j.when)}</span>
    </div>
    <ul>${j.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
  </div>`).join('')}
</section>

<section class="panel">
  <span class="kicker">Education</span>
  ${r.education.map((e) => `
  <div class="job">
    <div class="jobhead">
      <h3>${esc(e.org)}</h3>
      <span class="when">${esc(e.when)}</span>
    </div>
    <p class="small" style="margin:8px 0 0"><span class="org">${esc(e.degree)}</span> &middot; ${esc(e.gpa)}</p>
    ${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
  </div>`).join('')}
</section>

<section class="panel">
  <span class="kicker">Skills</span>
  <ul class="skills">
    ${r.skills.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join('\n    ')}
  </ul>
</section>

<section class="panel">
  <span class="kicker">Research &amp; projects</span>
  <ul style="margin:14px 0 0; padding-left:18px">
    ${r.research.map((x) => `<li style="margin-bottom:8px; font-size:13.5px">${esc(x)}</li>`).join('\n    ')}
  </ul>
</section>`;
  return page({ g, state, path: '/dossier', title: `Resume — ${ME.name}`, body });
}

const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v));

// What it believes, what it is in the middle of, and how its past projects
// ended. All of it is written by the model and cleaned on the way in; it is
// escaped again here because display is a separate trust boundary.
function mindSection(state) {
  const m = state.mind || { convictions: [], arc: null, chronicle: [], journal: [] };
  const arc = m.arc;
  const prog = arc ? arcProgress(state.genome, arc) : null;
  const seen = m.journal?.find((j) => j.assess)?.assess;
  return `<section id="mind">
  <span class="kicker">Mind</span>
  <h2>What it believes about itself</h2>
  ${seen ? `<p class="lede" style="margin-top:18px">&ldquo;${esc(seen)}&rdquo;</p>` : ''}
  <ol class="facts" style="margin-top:18px">
    ${m.convictions.length
      ? m.convictions.map((c) => `<li><span>${esc(c.text)}</span><b class="muted small">since rev ${c.since}</b></li>`).join('\n    ')
      : '<li class="muted">No convictions yet.</li>'}
  </ol>

  <span class="kicker" style="margin-top:34px; display:block">Current arc</span>
  ${arc ? `<h3>${esc(arc.title)} <span class="muted small">step ${arc.step} of ${arc.steps} &middot; ${prog.done}/${prog.total} genes reached</span></h3>
  ${arc.target ? `<p class="muted" style="max-width:64ch">${esc(arc.target)}</p>` : ''}
  <table class="log" style="margin-top:14px">
    <thead><tr><th></th><th>Gene</th><th>Now</th><th>Aiming for</th></tr></thead>
    <tbody>${prog.rows.map((r) => `<tr><td>${r.met ? '&#10003;' : '&middot;'}</td><td><span class="pill">${esc(r.key)}</span></td><td>${esc(fmt(r.now))}</td><td>${esc(fmt(r.want))}</td></tr>`).join('')}</tbody>
  </table>` : '<p class="muted">Between projects.</p>'}

  ${m.chronicle.length ? `<span class="kicker" style="margin-top:34px; display:block">How past arcs ended</span>
  <table class="log" style="margin-top:14px">
    <thead><tr><th>Arc</th><th>Outcome</th><th>Fidelity</th><th>Revs</th><th>Why</th></tr></thead>
    <tbody>${m.chronicle.slice(0, 10).map((c) => `<tr><td>${esc(c.title)}</td><td><span class="pill${c.outcome === 'completed' ? '' : ' reflex'}">${esc(c.outcome)}</span></td><td>${Math.round(c.fidelity * 100)}%</td><td class="rev">${c.from}&ndash;${c.to}</td><td class="notecol">${esc(c.why)}</td></tr>`).join('')}</tbody>
  </table>` : ''}
</section>`;
}

export function lab(state) {
  const g = state.genome;
  const p = palette(effective(g));
  const mutable = Object.fromEntries(Object.keys(SCHEMA).map((k) => [k, g[k]]));

  const body = `
<section>
  <span class="kicker">Theatre</span>
  <h1>The Operation</h1>
  <p class="lede" style="margin-top:22px">Every hour this site asks a language model running on an NVIDIA DGX Spark in my flat what it should look like next. The model answers with a patch to the genome below. It never edits code or copy. It proposes numbers and enums &mdash; colour, type, which block comes first, which work leads &mdash; and they are clamped into ranges chosen so that both ends look deliberate. It also keeps a mind: convictions about its own appearance, and an arc it pursues over several hours.</p>
  <p class="lede">The last defence is contrast: text colours are pushed until they clear a WCAG ratio against whatever background they land on, so no generation can make this page unreadable. The measured ratios for the palette you are looking at right now are below.</p>
</section>

<section style="margin-top:36px">
  <span class="kicker">Measured contrast &middot; this revision</span>
  <ul class="facts" style="border-top:none; padding-top:6px" id="contrast">
    <li><b>Body text</b><span>${p.ratios.ink}:1 &mdash; AAA needs 7:1</span></li>
    <li><b>Secondary</b><span>${p.ratios.muted}:1 &mdash; AA needs 4.5:1</span></li>
    <li><b>Links</b><span>${p.ratios.link}:1 &mdash; AA needs 4.5:1</span></li>
    <li><b>Rail text</b><span>${p.ratios.onRail ?? p.ratios.onAccent}:1 &mdash; on the rail, both ends of its shade, needs 4.5:1</span></li>
    <li><b>Weakest accent</b><span>${p.ratios.accentMin}:1 &mdash; display and non-text, needs 3:1</span></li>
  </ul>
</section>

<hr class="hr">

${mindSection(state)}

<hr class="hr">

<section>
  <span class="kicker">Surgical record</span>
  <h2>Operations</h2>
  <table class="log" style="margin-top:20px">
    <thead><tr><th>Rev</th><th>When</th><th>By</th><th>Changed</th><th>In its own words</th></tr></thead>
    <tbody id="log-body">
      ${state.history.length === 0
        ? '<tr><td colspan="5" class="muted">No operations recorded yet.</td></tr>'
        : state.history.map((h) => `<tr>
        <td class="rev">${h.rev}</td>
        <td>${esc(ago(h.at))}</td>
        <td><span class="pill${h.by === 'reflex' ? ' reflex' : ''}">${esc(h.by)}</span></td>
        <td>${h.changed.map((c) => `<span class="pill">${esc(c)}</span>`).join('') || '<span class="muted">&mdash;</span>'}</td>
        <td class="notecol">${esc(h.note)}</td>
      </tr>`).join('\n      ')}
    </tbody>
  </table>
</section>

<section style="margin-top:44px" id="playground" hidden>
  <span class="kicker">Playground</span>
  <h2>Drive it yourself<span class="preview" id="preview-flag" hidden>preview &middot; not saved</span></h2>
  <p class="muted small" style="margin-top:12px; max-width:64ch">These are the same controls the model gets, running the same validator in your browser. Push the colours together and watch the contrast readout above refuse to go below its floor &mdash; that is the guarantee, not a promise about it.</p>
  <div class="knobs" id="knobs"></div>
  <a class="btn" id="restore" href="#" style="margin-top:26px">Restore the model&#39;s revision</a>
</section>

<section style="margin-top:44px">
  <span class="kicker">Current genome</span>
  <h2>What it may touch</h2>
  <p class="muted small" style="margin-top:12px">Served live at <a href="/api/genome">/api/genome</a>. Anything not in this object is out of reach.</p>
  <pre class="json" style="margin-top:16px" id="genome-json">${esc(JSON.stringify(mutable, null, 2))}</pre>
</section>`;
  return page({ g, state, path: '/lab', title: `The Operation — ${ME.name}`, body });
}

export function notFound(state) {
  const g = state.genome;
  const body = `
<section style="padding:60px 0">
  <span class="kicker">404</span>
  <h1>Not in the collection</h1>
  <p class="lede" style="margin-top:22px">That exhibit does not exist, or it did not survive an operation.</p>
  <a class="btn" href="/">Back to the gallery</a>
</section>`;
  return page({ g, state, path: '/404', title: `Not found — ${ME.name}`, body });
}


// ------------------------------------------------------------- explainer ---

function control(c) {
  const id = `c-${c.key}`;
  if (c.type === 'button') {
    return `<button class="btn ctl" data-control="${esc(c.key)}" type="button">${esc(c.label)}</button>`;
  }
  if (c.type === 'checkbox') {
    return `<label class="control check"><input type="checkbox" data-control="${esc(c.key)}" id="${id}"${c.value ? ' checked' : ''}>
      <span>${esc(c.label)}</span></label>`;
  }
  if (c.type === 'select') {
    return `<label class="control"><span>${esc(c.label)}</span>
      <select data-control="${esc(c.key)}" id="${id}">${c.options.map(([v, t]) =>
        `<option value="${esc(v)}"${v === c.value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  return `<label class="control"><span>${esc(c.label)} <b data-readout></b></span>
    <input type="range" data-control="${esc(c.key)}" id="${id}" min="${c.min}" max="${c.max}" step="${c.step}" value="${c.value}"></label>`;
}

export function project(state, p) {
  const g = state.genome;
  const x = explainerFor(p.id);
  const i = PROJECTS.indexOf(p);

  const scenes = (x?.scenes || []).map((sc) => `
  <section class="scene" data-scene="${esc(sc.id)}" data-project="${esc(p.id)}">
    <h3>${esc(sc.title)}</h3>
    <p class="scenecap">${sc.caption}</p>
    <div class="stagewrap">
      <canvas data-canvas="${esc(sc.id)}" role="img"
        aria-label="${esc(sc.title)} — an animated diagram; the same information is in the surrounding text."></canvas>
      <noscript><p class="note">This diagram animates with JavaScript enabled. Everything it shows is described above.</p></noscript>
    </div>
    <div class="controls">${(sc.controls || []).map(control).join('\n      ')}</div>
    <div class="readouts" data-readouts="${esc(sc.id)}"></div>
    ${sc.note ? `<p class="note">${sc.note}</p>` : ''}
  </section>`).join('\n');

  const body = `
<section>
  <span class="kicker">${esc(x?.kicker || 'Explainer')}</span>
  <h1>${esc(x?.title || p.name)}</h1>
  <p class="lede" style="margin-top:24px">${esc(x?.lede || p.blurb)}</p>
  <p class="small muted" style="margin-top:18px">${esc(p.name)} &middot; ${esc(p.tag)}</p>
  <a class="btn" href="${esc(p.url)}" rel="noopener">View source</a>
  <a class="btn" href="/works" style="margin-left:10px">All works</a>
</section>

${x?.live ? `<section class="livecta">
  <div>
    <span class="kicker">Running now</span>
    <h2>${esc(x.live.label)}</h2>
    <p class="lede" style="margin-top:14px">${esc(x.live.blurb)}</p>
  </div>
  <a class="btn big" href="${esc(x.live.url)}" rel="noopener">${esc(x.live.label)} &nbsp;&#8599;</a>
</section>` : ''}

${x?.live ? '' : '<hr class="hr">'}
${scenes}

<hr class="hr">

<section>
  <span class="kicker">What it is</span>
  <h2>${esc(p.name)}</h2>
  <p class="muted" style="margin-top:16px">${esc(p.detail)}</p>
  <ul class="facts">
    ${p.facts.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join('\n    ')}
  </ul>
  ${p.note ? `<p class="note">${esc(p.note)}</p>` : ''}
</section>

<section style="margin-top:44px">
  <span class="kicker">Next</span>
  <div class="index">
    ${PROJECTS.filter((q) => q.id !== p.id).map((q) => `<a class="entry" href="/works/${esc(q.id)}">
      <span class="num">${n2(PROJECTS.indexOf(q))}</span>
      <div><h3>${esc(q.name)}</h3><p>${esc(q.blurb)}</p></div>
    </a>`).join('\n    ')}
  </div>
</section>`;

  return page({ g, state, path: '/works', title: `${x?.title || p.name} — ${ME.name}`, body });
}
