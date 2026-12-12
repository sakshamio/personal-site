// Rendering. Every visual decision reads from the genome; nothing here decides
// a colour on its own. That is what makes the hourly operation visible.
//
// The system is a duotone editorial layout: a solid rail of the accent colour
// down the left, a paper stage to the right, engraved display serif in caps for
// headings, uppercase monospace for every label, hairline rules everywhere else
// and crop marks at the trim. Because it is built from exactly two colours, the
// model can swing the hue right around the wheel each hour and the page stays
// coherent -- which a four-accent scheme does not.

import { palette, effective } from './genome.js';
import { carving } from './carving.js';
import { ornament, frieze } from './ascii-gen.js';
import { ME } from './content.js';

export const esc = (s) => String(s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const MONO = `ui-monospace, "SF Mono", "JetBrains Mono", "Fira Code", Menlo, Consolas, monospace`;

// The display face is the loudest thing the model can change short of the hue.
const DISPLAY = {
  serif: `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, "Times New Roman", serif`,
  grotesk: `"Helvetica Neue", Inter, system-ui, -apple-system, "Segoe UI", Arial, sans-serif`,
  mono: MONO,
};

// Reading faces for paragraphs. Labels stay monospace whatever this says: the
// small capitals are the system's spine.
const BODY = {
  mono: MONO,
  serif: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif`,
  grotesk: `"Helvetica Neue", Inter, system-ui, -apple-system, "Segoe UI", Arial, sans-serif`,
};
const WEIGHT = { light: 300, regular: 400, bold: 700 };
const RULES = {
  hairline: '1px solid var(--hairline)',
  double: '3px double var(--hairline)',
  dotted: '1px dotted var(--accent)',
  stitched: '1px dashed var(--accent)',
};

const FRAMES = {
  hairline: '1px solid var(--hairline)',
  double: '3px double var(--hairline)',
  thick: '2px solid var(--accent)',
  dashed: '1px dashed var(--hairline)',
  bracket: '1px solid var(--hairline)',
};

function washLayer(g, p) {
  switch (g.motif) {
    case 'grid':
      return `background-image:
        linear-gradient(${p.wash} 1px, transparent 1px),
        linear-gradient(90deg, ${p.wash} 1px, transparent 1px);
        background-size:52px 52px;`;
    case 'dots':
      return `background-image:radial-gradient(${p.wash} 1.5px, transparent 1.6px);
        background-size:22px 22px;`;
    case 'diagonal':
      return `background-image:repeating-linear-gradient(${g.seamAngle}deg,
        ${p.wash} 0 2px, transparent 2px 22px);`;
    case 'columns':
      return `background-image:repeating-linear-gradient(90deg,
        ${p.wash} 0 2px, transparent 2px 78px);`;
    default:
      return '';
  }
}

// The structural genes, as CSS. Order is set with grid `order`, never by
// moving markup: document (and tab) order stays fixed, the server render and the
// live client restyle agree, and a page without JavaScript gets the same result.
function structure(g) {
  const order = String(g.homeOrder || 'field-placard-collection').split('-');
  const f = /^[a-z0-9-]+$/.test(g.featured || '') ? g.featured : '';
  const cols = g.indexStyle === 'cards' ? 'repeat(auto-fit,minmax(250px,1fr))'
    : g.indexStyle === 'columns' ? 'repeat(2,minmax(0,1fr))' : 'minmax(0,1fr)';
  return `
.flow{display:grid; grid-template-columns:minmax(0,1fr)}
${order.map((name, i) => `.blk-${name}{order:${i}}`).join(' ')}
.index,.specs{display:grid; grid-template-columns:${cols}; column-gap:30px}
.specs{grid-template-columns:minmax(0,1fr)}
${f ? `.entry[data-id="${f}"],.spec[data-id="${f}"]{order:-1}` : ''}
${f && g.spotlight ? `.entry[data-id="${f}"]{grid-column:1 / -1; border-top:2px solid var(--accent)}
.entry[data-id="${f}"] h3{font-size:clamp(30px,4.6vw,62px)}
.entry[data-id="${f}"] .num{opacity:.75}
.entry[data-id="${f}"] p{font-size:15px; color:var(--ink)}
.spec[data-id="${f}"]{border-top:2px solid var(--accent)}
.spec[data-id="${f}"] h3{font-size:clamp(30px,4.6vw,62px)}` : ''}
${g.indexStyle === 'cards' ? `.index{gap:18px; margin-top:22px}
.entry{border:${FRAMES[g.border] || FRAMES.hairline}; border-radius:var(--radius); padding:22px;
  grid-template-columns:minmax(0,1fr); gap:10px}` : ''}
${g.worksLayout === 'ledger' ? '.spec{grid-template-columns:minmax(0,1fr); gap:10px; padding:36px 0}\n.spec pre.motif{display:none}' : ''}`;
}

function kickers(g) {
  if (g.kickerStyle === 'bracket') return `.kicker{padding-left:0}
.kicker::before{content:"[\\00a0"; position:static; width:auto; height:auto; background:none; opacity:.7}
.kicker::after{content:"\\00a0]"; opacity:.7}`;
  if (g.kickerStyle === 'numbered') return `body{counter-reset:kick}
.kicker{padding-left:0; counter-increment:kick}
.kicker::before{content:"\\00a7\\00a0" counter(kick, decimal-leading-zero) "\\00a0\\00a0\\2014\\00a0\\00a0";
  position:static; width:auto; height:auto; background:none; opacity:.75}`;
  return '';
}

function hovers(g) {
  switch (g.hoverMode) {
    case 'shift': return `.entry,.nav a,.btn{transition:transform calc(var(--t) * .4) ease}
.entry:hover{transform:translateX(8px)} .nav a:hover{transform:translateX(5px)} .btn:hover{transform:translateY(-2px)}`;
    case 'underline': return `.entry:hover h3,.nav a:hover span:first-child{text-decoration:underline;
  text-decoration-thickness:2px; text-underline-offset:6px}`;
    case 'invert': return `.entry:hover{background:var(--accent)} .entry:hover h3,.entry:hover .num,.entry:hover p{color:var(--on-accent); opacity:1}`;
    default: return '';
  }
}

function entrances(g) {
  if (!g.entrance || g.entrance === 'none') return '';
  const from = g.entrance === 'fade' ? 'opacity:0' : 'opacity:0; transform:translateY(18px)';
  const stagger = g.entrance === 'stagger'
    ? [1, 2, 3, 4, 5, 6].map((i) => `.stage > :nth-child(${i}),.flow > :nth-child(${i}),.index > :nth-child(${i}){animation-delay:calc(var(--t) * ${(i * 0.18).toFixed(2)})}`).join('\n')
    : '';
  return `@media (prefers-reduced-motion:no-preference){
@keyframes enter{from{${from}}}
.stage > section,.flow > *,.index > .entry{animation:enter calc(var(--t) * 1.3) cubic-bezier(.2,.7,.2,1) both}
${stagger}}`;
}

// Width of the name's longest word in em, measured in Chromium per face, case
// and weight (italic does not change it; heading tracking does not reach the
// h1). The title is capped so that word fits its column.
const TITLE_EM = {
  grotesk: { upper: { light: 4.86, regular: 4.86, bold: 5.53 }, title: { light: 4.50, regular: 4.50, bold: 5.01 } },
  serif: { upper: { light: 4.82, regular: 4.82, bold: 4.99 }, title: { light: 3.54, regular: 3.54, bold: 3.82 } },
  mono: { upper: { light: 4.14, regular: 4.14, bold: 4.14 }, title: { light: 4.14, regular: 4.14, bold: 4.14 } },
};
const heroFit = (g) => `${(100 / ((TITLE_EM[g.font]?.[g.caseMode]?.[g.displayWeight] ?? 5.6) + 0.1)).toFixed(2)}cqi`;

export function stylesheet(genome) {
  const g = effective(genome);
  const p = palette(g);
  const frame = FRAMES[g.border] || FRAMES.hairline;
  return `
:root{
  --paper:${p.paper}; --accent:${p.accent}; --accent2:${p.accent2};
  --ink:${p.ink}; --muted:${p.muted}; --link:${p.link};
  --on-accent:${p.onAccent}; --marble:${p.marble};
  --rail:${p.rail}; --rail-end:${p.railEnd}; --rail-rule:${p.railRule}; --on-rail:${p.onRail};
  --hairline:${p.hairline}; --wash:${p.wash};
  --body:${BODY[g.bodyFont] || MONO}; --weight:${WEIGHT[g.displayWeight] || 400};
  --hs:${(g.heroScale ?? 1).toFixed(3)}; --lt:${(g.labelTracking ?? 1).toFixed(3)};
  --os:${(g.ornamentScale ?? 1).toFixed(3)}; --rule:${RULES[g.ruleStyle] || RULES.hairline};
  --frame:${frame};
  --radius:${g.radius}px; --glow:${g.glow}px; --tracking:${g.tracking}px;
  --display:${DISPLAY[g.font] || DISPLAY.serif};
  --seam:${g.seamAngle}deg;
  /* Composition knobs the model owns. Spacing is one multiplier so the whole
     page loosens or tightens together instead of drifting out of rhythm. */
  --d:${g.density.toFixed(3)};
  --measure:${Math.round(g.measure)}ch;
  --display-line:${g.displayLine.toFixed(3)};
  --case:${g.caseMode === 'title' ? 'none' : 'uppercase'};
  /* Restlessness sets every duration at once; 0 is a still page. */
  --t:${(1.25 - g.restlessness * 0.95).toFixed(2)}s;
}
*,*::before,*::after{box-sizing:border-box}
/* An author display rule outranks the UA's [hidden]{display:none}, so .summon
   and .preview showed before any script ran -- meaning a no-JS visitor got a
   dead button. Restore the attribute's authority explicitly. */
[hidden]{display:none !important}
html{-webkit-text-size-adjust:100%}
body{margin:0; background:var(--accent); color:var(--ink);
  font-family:var(--body); font-size:${g.bodySize.toFixed(1)}px; line-height:1.62;
  font-variant-numeric:${g.numerals === 'oldstyle' ? 'oldstyle-nums proportional-nums' : 'lining-nums tabular-nums'};
  overflow-x:hidden;}
/* Labels are the spine of the system and stay monospace whatever the body is. */
.chip,.kicker,.nav a,.railfoot,.brand .sub,.pill,.btn,.tag,footer,.facts b,.skills b,.bustcap,
.fieldcap,.summonmsg,.control,.knob label,table.log th,.preview,.stat span,.jobhead .org,.jobhead .when{font-family:${MONO}}

/* ------------------------------------------------------------- shell ----- */
/* The rail can sit on either side. Ordering the grid children rather than
   reordering the markup keeps the document order (and therefore the tab order)
   the same however the page is composed. */
.shell{display:grid; min-height:100vh; padding:14px; gap:0; position:relative;
  grid-template-columns:${g.railSide === 'right'
    ? `minmax(0,1fr) ${Math.round(g.railWidth)}px`
    : `${Math.round(g.railWidth)}px minmax(0,1fr)`}}
${g.railSide === 'right' ? '.rail{order:2}\n.stage{order:1}' : ''}
/* Crop marks, the way a printed plate is trimmed. */
.shell::before,.shell::after{content:""; position:fixed; width:16px; height:16px;
  border:1px solid var(--on-accent); opacity:.55; pointer-events:none; z-index:9}
.shell::before{top:7px; left:7px; border-right:0; border-bottom:0}
.shell::after{bottom:7px; right:7px; border-left:0; border-top:0}

/* -------------------------------------------------------------- rail ----- */
.rail{position:sticky; top:14px; align-self:start; height:calc(100vh - 28px);
  display:flex; flex-direction:column; gap:calc(26px * var(--d));
  padding:calc(22px * var(--d)) 22px 18px;
  color:var(--on-rail); overflow-y:auto;
  ${g.railStyle === 'paper' ? `background:var(--paper); border-${g.railSide === 'right' ? 'left' : 'right'}:1px solid var(--rail-rule);`
    : g.railStyle === 'outline' ? 'background:var(--paper); border:3px solid var(--rail-rule);'
    : 'background:linear-gradient(var(--seam), var(--rail), var(--rail-end));'}}
${g.railOrder === 'vitals-first' ? `.brand{order:-2}
.railfoot{order:-1; margin-top:0 !important; border-top:0 !important; border-bottom:1px solid var(--on-rail); padding:0 0 14px !important}` : ''}
.brand{padding:2px 0 0}
.brand .mark{font-family:var(--display); font-size:27px; line-height:1.02;
  text-transform:uppercase; letter-spacing:var(--tracking); display:block}
.brand .sub{font-size:9.5px; letter-spacing:3px; text-transform:uppercase;
  opacity:.78; margin-top:9px; display:block}
/* Section labels: a letter-spaced word over a hairline, not a filled chip.
   Boxes everywhere made the page read as a spec sheet. */
.chip{display:block; color:var(--on-rail); opacity:.72; padding:0 0 8px;
  border-bottom:1px solid var(--on-rail); font-size:9px; letter-spacing:calc(3.4px * var(--lt));
  text-transform:uppercase}
.railgroup{display:flex; flex-direction:column; gap:11px}
.nav{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:2px}
.nav a{display:flex; align-items:baseline; gap:9px; text-decoration:none;
  color:var(--on-rail); font-size:11.5px; letter-spacing:calc(2.2px * var(--lt));
  text-transform:uppercase; padding:6px 0; opacity:.86}
.nav a .lead{flex:1; border-bottom:1px dotted var(--on-rail); opacity:.4;
  transform:translateY(-3px)}
/* Must restate the colour: the global .num rule paints accent2, which is mixed
   for the paper stage and is effectively invisible against the solid rail. */
.nav a .num{color:var(--on-rail); opacity:.72; font-size:10.5px}
.nav a:hover,.nav a.on{opacity:1}
.nav a.on .lead{opacity:.85}
.railfoot{margin-top:auto; border-top:1px solid var(--on-rail);
  padding-top:14px; font-size:10px; letter-spacing:1.5px; text-transform:uppercase;
  display:flex; flex-direction:column; gap:7px; opacity:.92}
.railfoot .row{display:flex; justify-content:space-between; gap:10px}
.railfoot b{font-weight:700}
.pulse{display:inline-block; width:7px; height:7px; border-radius:50%;
  background:var(--on-rail); margin-right:6px; vertical-align:middle;
  animation:beat 2.4s ease-in-out infinite}
.pulse.off{opacity:.35; animation:none}
@keyframes beat{0%,100%{opacity:1}50%{opacity:.2}}

/* ------------------------------------------------------------- stage ----- */
.stage{background:var(--paper); padding:calc(56px * var(--d)) calc(58px * var(--d)) calc(70px * var(--d));
  position:relative;
  overflow:hidden;   /* the hero carving bleeds; the frame does the trimming */
  ${washLayer(g, p)}}
/* Press grain. Decorative only, and kept faint -- the model may push it, but
   the ceiling in SCHEMA is low enough that body text never fights it. */
.stage::before{content:""; position:absolute; inset:0; pointer-events:none; z-index:0;
  opacity:${(g.grain * 0.55).toFixed(3)}; mix-blend-mode:${g.invert ? 'screen' : 'multiply'};
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='120' height='120'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3'/></filter><rect width='120' height='120' filter='url(%23n)' opacity='.55'/></svg>")}
${g.scanlines ? `.stage::after{content:""; position:absolute; inset:0; pointer-events:none; z-index:0;
  background:repeating-linear-gradient(180deg, var(--wash) 0 1px, transparent 1px 5px);}` : ''}
.stage > *{position:relative; z-index:1}
hr.hr{border:0; border-top:var(--rule); margin:calc(46px * var(--d)) 0}

/* -------------------------------------------------------------- type ----- */
h1,h2,h3{font-family:var(--display); font-weight:var(--weight); margin:0;
  font-style:${g.italicDisplay ? 'italic' : 'normal'};
  text-transform:var(--case); letter-spacing:var(--tracking); color:var(--accent)}
/* Scale is the whole composition. A title that merely sits above the text is a
   document; one that is four times the body size and overlaps the artwork is a
   poster. */
h1{font-size:clamp(calc(52px * var(--hs)),calc(10.5vw * var(--hs)),calc(148px * var(--hs)));
  line-height:var(--display-line); letter-spacing:-.01em;
  text-shadow:${g.glow > 0.5 ? `0 0 ${g.glow.toFixed(1)}px color-mix(in srgb, var(--accent) 40%, transparent)` : 'none'}}
h2{font-size:clamp(30px,4.6vw,62px); line-height:.96}
h3{font-size:clamp(21px,2.3vw,31px); line-height:1.06}
p{margin:0 0 15px; max-width:68ch}
a{color:var(--link)}
.lede{font-size:clamp(16px,1.35vw,19px); color:var(--ink); max-width:var(--measure);
  line-height:1.72}
${g.textAlign === 'justify' ? '.lede,.stage p{text-align:justify; hyphens:auto; -webkit-hyphens:auto}' : ''}
${g.dropCap ? `.placard .lede:first-of-type::first-letter{float:left; font-family:var(--display); color:var(--accent);
  font-size:3.6em; line-height:.82; padding:.06em .1em 0 0; font-weight:var(--weight)}` : ''}
.muted{color:var(--muted)}
.small{font-size:12.5px}
/* Floating label: hairline on the left, no box. */
.kicker{display:inline-block; font-size:9px; letter-spacing:calc(4px * var(--lt));
  text-transform:uppercase; color:var(--accent); margin-bottom:26px;
  padding-left:34px; position:relative}
.kicker::before{content:""; position:absolute; left:0; top:.62em; width:24px;
  height:1px; background:currentColor; opacity:.7}
.num{font-family:var(--display); font-size:clamp(28px,3.6vw,52px); line-height:1;
  color:var(--accent); opacity:.28}
.rule{color:var(--hairline); overflow:hidden; white-space:nowrap; user-select:none;
  margin:52px 0 42px; font-size:13px; font-family:${MONO}}

/* -------------------------------------------------------------- hero ----- */
/* Cinematic rather than columnar: the carving is set large, bled off the right
   edge of the stage, and the title is allowed to cross it. Nothing is boxed --
   the artwork is masked into the paper instead of framed on it. */
/* Both children occupy the SAME grid cell, so they overlap without either one
   leaving the flow. Absolute positioning did this badly: the artwork stopped
   contributing height, the section collapsed to its min-height and the carving
   escaped out of the top of the stage. */
.hero{display:grid; grid-template-columns:minmax(0,1fr); align-items:center;
  padding:calc(26px * var(--d)) 0 calc(52px * var(--d))}
.hero > *{grid-area:1 / 1}
/* Capped, because the caption is the widest child and would otherwise set the
   plate's width and shove the whole carving off the frame. */
.heroart{align-self:center; z-index:0; max-width:min(470px,42vw);
  pointer-events:none; user-select:none;
  ${g.heroArt === 'left' ? 'justify-self:start; margin-left:-4%;'
    : g.heroArt === 'behind' ? 'justify-self:center; opacity:.30;'
    : 'justify-self:end; margin-right:-4%;'}}
.herotext{z-index:1; align-self:center; container-type:inline-size;
  ${g.heroArt === 'left' ? 'justify-self:end; text-align:right; width:min(680px,60%);'
    : g.heroArt === 'behind' ? 'justify-self:center; text-align:center; width:min(760px,86%);'
    : 'width:min(680px,60%);'}}
/* The name is one unbreakable word per line, so it must fit its column rather
   than the viewport: at large heroScale it used to run off the frame. */
.herotext h1{font-size:min(clamp(calc(52px * var(--hs)),calc(10.5vw * var(--hs)),calc(148px * var(--hs))), ${heroFit(g)})}
${g.heroArt === 'left' ? '.herotext .kicker{padding-left:0; padding-right:34px}\n.herotext .kicker::before{left:auto; right:0}' : ''}
${g.heroArt === 'behind'
  ? `/* Behind the title the carving is a ground, not an exhibit: its caption
       would land on top of the buttons, so it is suppressed. */
     .heroart .bustcap{display:none}`
  : ''}

/* ------------------------------------------------------------ ornament ---- */
/* Generated, never drawn. See ascii-gen.js. */
.frieze{color:var(--accent); opacity:.55; overflow:hidden; white-space:pre;
  font-family:${MONO}; font-size:calc(11px * var(--os)); line-height:1; margin:calc(40px * var(--d)) 0;
  user-select:none}
${g.friezeOn === false ? '.frieze{display:none}' : ''}
.fieldband{position:relative; margin:calc(38px * var(--d)) 0;
  border-top:1px solid var(--hairline); border-bottom:1px solid var(--hairline);
  padding:14px 0; overflow:hidden; cursor:crosshair}
.fieldband pre{margin:0; color:var(--accent); font-family:${MONO}; font-size:calc(11px * var(--os));
  line-height:1.02; white-space:pre; opacity:.72; user-select:none}
.fieldband .fieldcap{position:absolute; right:0; bottom:0; font-size:8.5px;
  letter-spacing:2.4px; text-transform:uppercase; color:var(--muted);
  /* The caption sits on top of the pattern, so it needs its own ground or it
     is unreadable against a dense ramp. */
  background:var(--paper); padding:4px 8px 3px 10px}
.herotext h1{mix-blend-mode:${g.invert ? 'screen' : 'multiply'}}
.plate{position:relative}
/* The seam: a stitched line the model rotates, kept behind the content.
   An absolutely positioned box would otherwise paint over its static siblings
   and drag dashes across every paragraph. */
.seam{position:absolute; inset:0; overflow:hidden; pointer-events:none; z-index:0;
  border-radius:var(--radius)}
.seam::before{content:""; position:absolute; left:-25%; right:-25%; top:50%; height:1px;
  background:repeating-linear-gradient(90deg, var(--accent) 0 8px, transparent 8px 16px);
  transform:rotate(var(--seam)); opacity:.30}
.plate > *:not(.seam),.card > *:not(.seam),.panel > *:not(.seam){position:relative; z-index:1}

/* A monospace cell is ~0.6 as wide as it is tall; the <pre> is stretched 1.34x
   vertically so the carvings keep the proportions of the photographs they came
   from. The wrapper height is set in em from the real row count so the
   transform still occupies honest layout space. */
.bustbox{font-size:calc(11px * ${g.bustScale}); overflow:hidden;
  transform:rotate(${(g.bustTilt ?? 0).toFixed(2)}deg)${g.bustFlip ? ' scaleX(-1)' : ''};
  /* Feather the carving into the paper so it reads as a lit still rather than
     a pasted rectangle. Both properties: WebKit still wants the prefix. */
  -webkit-mask-image:radial-gradient(ellipse 74% 78% at 52% 44%, #000 46%, transparent 86%);
  mask-image:radial-gradient(ellipse 74% 78% at 52% 44%, #000 46%, transparent 86%)}
pre.bust{margin:0; color:var(--marble); font-family:${MONO}; font-size:1em;
  line-height:1; letter-spacing:0; white-space:pre;
  transform:scaleY(1.34); transform-origin:top center}
.bustcap{margin-top:16px; color:var(--muted); font-size:9px; letter-spacing:3px;
  text-transform:uppercase; text-align:right; opacity:.85; max-width:100%; line-height:1.7}

/* ------------------------------------------------------------- index ----- */
/* An index of works, not a grid of tiles: an oversized numeral, a large title,
   one hairline between entries and a lot of air. */
.index{margin-top:8px}
.entry{display:grid; grid-template-columns:auto minmax(0,1fr); gap:30px;
  align-items:start; padding:34px 0; border-top:var(--rule);
  text-decoration:none; color:inherit}
.entry:hover .num{opacity:.7}
.entry:hover h3{opacity:.72}
.entry .num{min-width:2.2ch}
.entry h3{margin-bottom:8px; transition:opacity .18s}
.entry p{font-size:14px; margin:0; color:var(--muted); max-width:60ch}

/* ---------------------------------------------------------- specimens ---- */
.spec{border-top:var(--rule); padding:52px 0; position:relative;
  display:grid; grid-template-columns:auto minmax(0,1fr); gap:44px}
.spec pre.motif{margin:0; color:var(--accent); font-family:${MONO}; font-size:11px;
  line-height:1.05; white-space:pre; opacity:.30}
.spec .tag{display:block; font-size:9px; letter-spacing:calc(3.2px * var(--lt)); text-transform:uppercase;
  color:var(--accent2); margin:12px 0 20px}
.facts{list-style:none; margin:18px 0 0; padding:16px 0 0; display:grid; gap:7px;
  border-top:1px solid var(--hairline)}
.facts li{font-size:12.5px; display:grid; grid-template-columns:158px minmax(0,1fr);
  gap:14px; align-items:baseline}
.facts b{color:var(--accent); font-weight:400; text-transform:uppercase;
  letter-spacing:1.6px; font-size:10px}
.note{margin-top:14px; font-size:12px; color:var(--muted);
  border-left:2px solid var(--hairline); padding-left:12px; max-width:70ch}
.btn{display:inline-block; margin-top:18px; font-size:10px; letter-spacing:calc(2.4px * var(--lt));
  text-transform:uppercase; text-decoration:none; color:var(--accent);
  border:1px solid var(--accent); padding:9px 16px}
.btn:hover{background:var(--accent); color:var(--paper)}

/* ------------------------------------------------------------ dossier ---- */
/* No frames. The genome's border style survives on the one element that still
   wants an edge -- the hero carving's optional rule -- and everything else is
   separated by space and hairlines. */
.panel{padding:0; margin-top:62px; position:relative}
.panel > .kicker{margin-bottom:20px}
.job{padding:20px 0; border-top:1px solid var(--hairline)}
.job:first-of-type{border-top:none; padding-top:6px}
.jobhead{display:flex; flex-wrap:wrap; gap:3px 14px; align-items:baseline}
.jobhead .org{color:var(--accent2); font-size:13px; letter-spacing:1.4px;
  text-transform:uppercase}
.jobhead .when{margin-left:auto; color:var(--muted); font-size:10.5px;
  letter-spacing:1.8px; text-transform:uppercase; white-space:nowrap}
.job ul{margin:11px 0 0; padding-left:18px}
.job li{margin-bottom:7px; font-size:13.5px}
.skills{list-style:none; margin:16px 0 0; padding:0; display:grid; gap:0}
.skills li{display:grid; grid-template-columns:174px minmax(0,1fr); gap:16px;
  border-top:1px solid var(--hairline); padding:11px 0; font-size:13px;
  align-items:baseline}
.skills li:first-child{border-top:none}
.skills b{color:var(--accent); font-weight:400; text-transform:uppercase;
  letter-spacing:1.6px; font-size:10px}

/* ---------------------------------------------------------------- lab ---- */
table.log{width:100%; border-collapse:collapse; font-size:12.5px}
table.log th{text-align:left; text-transform:uppercase; letter-spacing:1.8px;
  font-size:9.5px; color:var(--accent); border-bottom:1px solid var(--hairline);
  padding:9px 12px 9px 0; font-weight:400}
table.log td{border-bottom:1px solid var(--hairline); padding:12px 12px 12px 0;
  vertical-align:top; color:var(--muted)}
table.log td.rev{color:var(--accent); white-space:nowrap; font-size:13px}
table.log td.notecol{color:var(--ink)}
.pill{display:inline-block; border:1px solid var(--hairline); padding:2px 8px;
  font-size:9.5px; letter-spacing:1.6px; text-transform:uppercase;
  color:var(--accent2); margin:0 4px 4px 0; white-space:nowrap}
.pill.reflex{color:var(--muted)}
pre.json{border:1px solid var(--hairline); border-radius:var(--radius); padding:18px;
  overflow-x:auto; font-size:12px; color:var(--ink); font-family:${MONO};
  line-height:1.6; margin:0; background:var(--wash)}

footer{margin-top:56px; padding-top:20px; border-top:var(--rule);
  color:var(--muted); font-size:11px; letter-spacing:calc(1.4px * var(--lt)); text-transform:uppercase;
  display:flex; flex-wrap:wrap; gap:8px 22px;
  ${g.footerStyle === 'stacked' ? 'flex-direction:column;'
    : g.footerStyle === 'colophon' ? 'flex-direction:column; align-items:center; text-align:center; border-top:0; padding-top:34px;' : ''}}
footer a{color:var(--accent)}

@media (max-width:900px){
  .shell{grid-template-columns:minmax(0,1fr); padding:10px}
  .rail{position:static; height:auto; padding:16px}
  .railfoot{margin-top:14px}
  .stage{padding:34px 22px 48px}
  /* The bleed only works when there is somewhere to bleed to. On a phone the
     carving drops behind the text as a faint ground instead of beside it. */
  .hero{min-height:auto; padding:20px 0 34px}
  .heroart{margin-right:-18%; opacity:.20}
  .herotext{max-width:100%; width:100%}
  .bustbox{font-size:calc(8px * ${g.bustScale})}
  .bustcap{display:none}
  .entry{grid-template-columns:minmax(0,1fr); gap:6px}
  .spec{grid-template-columns:minmax(0,1fr); gap:18px}
  .spec pre.motif{display:none}
  .facts li,.skills li{grid-template-columns:minmax(0,1fr); gap:2px}
  .jobhead .when{margin-left:0; width:100%}
  table.log{display:block; overflow-x:auto; white-space:nowrap}
}
/* When the genome changes the whole stylesheet is swapped, so declaring the
   transition here makes every live mutation a dissolve rather than a jump. */
@media (prefers-reduced-motion:no-preference){
  body,.rail,.stage,.plate,.panel,.entry,.spec,h1,h2,h3,p,a,.chip,.kicker,.num,
  pre.bust,pre.motif,footer,td,th,.pill,.btn,.railfoot,.bustcap,hr.hr{
    transition:color var(--t) ease, background-color var(--t) ease,
      border-color var(--t) ease, opacity calc(var(--t) * .6) ease,
      letter-spacing calc(var(--t) * .7) ease}
}
@media (prefers-reduced-motion:reduce){.pulse{animation:none}}

/* The one thing on an explainer that is not a diagram: a door to the real
   deployed application. It gets the weight to match. */
.livecta{display:grid; grid-template-columns:minmax(0,1fr) auto; gap:30px;
  align-items:center; margin:calc(40px * var(--d)) 0 0;
  border-top:2px solid var(--accent); border-bottom:1px solid var(--hairline);
  padding:calc(28px * var(--d)) 0}
.livecta h2{font-size:clamp(24px,3.2vw,42px)}
.btn.big{margin-top:0; font-size:11px; padding:15px 24px; white-space:nowrap;
  border-width:2px}
@media (max-width:900px){.livecta{grid-template-columns:minmax(0,1fr); gap:18px}}

/* ---------------------------------------------------------- explainer ---- */
.scene{margin:calc(52px * var(--d)) 0 0; padding-top:calc(34px * var(--d));
  border-top:1px solid var(--hairline)}
.scene:first-of-type{border-top:none}
.scenecap{font-size:14px; color:var(--muted); max-width:74ch; margin:14px 0 22px; line-height:1.7}
.scenecap em{color:var(--ink); font-style:italic}
.stagewrap{position:relative; border:1px solid var(--hairline); border-radius:var(--radius);
  background:var(--wash); overflow:hidden}
.stagewrap canvas{display:block; width:100%; height:auto}
.controls{display:flex; flex-wrap:wrap; gap:14px 26px; align-items:end; margin-top:20px}
.control{display:grid; gap:6px; font-size:9px; letter-spacing:2.2px; text-transform:uppercase;
  color:var(--accent); min-width:150px}
.control span{display:flex; gap:8px; justify-content:space-between}
.control b{color:var(--muted); font-weight:400; letter-spacing:1px}
.control input[type=range]{width:100%; accent-color:var(--accent); height:18px}
.control select{font:inherit; font-size:12px; letter-spacing:0; text-transform:none;
  color:var(--ink); background:var(--paper); border:1px solid var(--hairline);
  padding:6px 8px; border-radius:var(--radius)}
.control.check{display:flex; align-items:center; gap:9px; min-width:0}
.control.check input{accent-color:var(--accent); width:17px; height:17px}
.btn.ctl{margin-top:0; cursor:pointer; background:none; font-family:inherit}
.readouts{display:flex; flex-wrap:wrap; gap:10px 30px; margin-top:20px; min-height:1px}
.stat{display:grid; gap:3px}
.stat b{font-family:var(--display); font-size:clamp(20px,2.4vw,30px); color:var(--accent);
  font-weight:400; line-height:1}
.stat span{font-size:9px; letter-spacing:2.2px; text-transform:uppercase; color:var(--muted)}
.stat.bad b{color:var(--accent2)}

/* ------------------------------------------------------- interactive ---- */
.summon{display:flex; flex-wrap:wrap; gap:12px; align-items:center; margin-top:26px}
.summon .btn{margin-top:0}
.summon .btn[disabled]{opacity:.4; pointer-events:none}
.summonmsg{font-size:11px; letter-spacing:1.8px; text-transform:uppercase; color:var(--muted)}
.think{margin-top:22px; border-left:2px solid transparent; padding:0 0 0 16px;
  font-size:12.5px; color:var(--muted); line-height:1.65; max-height:0; overflow:hidden;
  white-space:pre-wrap; transition:max-height .5s ease, padding .5s ease}
.think.open{max-height:340px; overflow-y:auto; padding:4px 0 4px 16px;
  border-left-color:var(--hairline)}
.think .answer{color:var(--ink)}
.knobs{display:grid; grid-template-columns:repeat(auto-fit,minmax(226px,1fr));
  gap:14px 30px; margin-top:20px}
.knob{display:grid; gap:5px}
.knob label{font-size:9px; letter-spacing:2.4px; text-transform:uppercase; color:var(--accent);
  display:flex; justify-content:space-between; gap:10px}
.knob label b{color:var(--muted); font-weight:400; letter-spacing:1px}
.knob input[type=range]{width:100%; accent-color:var(--accent); height:18px}
.knob select,.knob input[type=checkbox]{accent-color:var(--accent); font:inherit;
  font-size:12px; color:var(--ink); background:var(--paper);
  border:1px solid var(--hairline); padding:5px 8px; border-radius:var(--radius)}
.knob input[type=checkbox]{width:18px; height:18px; padding:0; justify-self:start}
.preview{display:inline-block; margin-left:10px; font-size:9px; letter-spacing:2.4px;
  text-transform:uppercase; color:var(--accent2)}
${structure(g)}
${kickers(g)}
${hovers(g)}
${entrances(g)}
`.trim();
}

const NAV = [
  ['/', 'Gallery'],
  ['/works', 'Works'],
  ['/dossier', 'Dossier'],
  ['/lab', 'The Operation'],
  ['/blog', 'Blog'],
];

export const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};

function rail(state, path) {
  const { genome: g, alive, nextAt } = state;
  const mins = nextAt ? Math.max(0, Math.round((nextAt - Date.now()) / 60000)) : null;
  return `<aside class="rail">
  <div class="brand">
    <span class="mark">${esc(ME.name)}</span>
    <span class="sub">${esc(ME.role)}</span>
  </div>

  <div class="railgroup">
    <span class="chip">Explore</span>
    <ul class="nav">
      ${NAV.map(([href, label], i) => `<li><a href="${href}"${path === href ? ' class="on"' : ''}><span>${esc(label)}</span><span class="lead"></span><span class="num">[ ${i + 1} ]</span></a></li>`).join('\n      ')}
    </ul>
  </div>

  <div class="railgroup">
    <span class="chip">Resources</span>
    <ul class="nav">
      <li><a href="${esc(ME.github)}" rel="noopener"><span>GitHub</span><span class="lead"></span><span class="num">[ &#8599; ]</span></a></li>
      <li><a href="mailto:${esc(ME.email)}"><span>Email</span><span class="lead"></span><span class="num">[ &#8599; ]</span></a></li>
      <li><a href="/api/genome"><span>Genome JSON</span><span class="lead"></span><span class="num">[ &#8599; ]</span></a></li>
    </ul>
  </div>

  <div class="railfoot">
    <div class="row"><span><span class="pulse${alive ? '' : ' off'}" data-vital="pulse"></span>Spark</span><b data-vital="spark">${alive ? 'Reachable' : 'Down'}</b></div>
    <div class="row"><span>Revision</span><b data-vital="rev">${g.rev}</b></div>
    <div class="row"><span>Last op</span><b data-vital="last">${esc(ago(g.at))}</b></div>
    <div class="row"><span>Next in</span><b data-vital="next">${mins === null ? '&#8212;' : `${mins}m`}</b></div>
    <div class="row"><span>Surgeon</span><b data-vital="surgeon">${esc(g.by)}</b></div>
  </div>
</aside>`;
}

// A generated band. Rendered server-side so a page without JavaScript still
// has its ornament; the client then animates the field version of it.
export function friezeBar(g, cols = 190) {
  return `<div class="frieze" aria-hidden="true">${esc(frieze(cols, g.ornament, {
    density: g.ornamentDensity, seed: Math.round(g.ornamentSeed), ramp: g.ramp,
  }))}</div>`;
}

// The interactive piece: an animated, pointer-reactive ASCII field. The server
// paints frame zero so it is never blank, and hands the client the parameters
// rather than the pixels.
export function fieldBand(g, cols = 200) {
  if (!g.fieldOn) return '';
  const rows = Math.round(g.fieldRows);
  const art = ornament(g.ornament, cols, rows, {
    density: g.ornamentDensity, seed: Math.round(g.ornamentSeed), ramp: g.ramp, phase: 0,
  }).join('\n');
  return `<div class="fieldband" id="fieldband"
  data-kind="${esc(g.ornament)}" data-rows="${rows}" data-ramp="${esc(g.ramp)}"
  data-density="${g.ornamentDensity.toFixed(3)}" data-seed="${Math.round(g.ornamentSeed)}"
  data-speed="${g.restlessness.toFixed(3)}">
  <pre id="field" aria-hidden="true">${esc(art)}</pre>
  <span class="fieldcap">${esc(g.ornament)} &middot; generated &middot; follows the cursor</span>
</div>`;
}

// Canonical origin for absolute URLs (canonical, og:url, sitemap). Never taken from the Host header.
// This module also runs in the browser (the client re-renders with it), where
// there is no `process`; touching it at load time kills the whole client.
const ENV = (typeof process !== 'undefined' && process.env) || {};
export const SITE_ORIGIN = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(ENV.SITE_ORIGIN || '') ? ENV.SITE_ORIGIN : 'https://anotherdns.com';
const VERIFY = [['google-site-verification', ENV.GOOGLE_SITE_VERIFICATION], ['msvalidate.01', ENV.BING_SITE_VERIFICATION]]
  .filter(([, v]) => v && /^[A-Za-z0-9_-]{8,120}$/.test(v));
// JSON for a <script type="application/ld+json"> block: no way to close the script element.
export const ldJson = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;

// meta: { description, canonical, type, image, imageAlt, published, modified, head } -- head is trusted,
// server-built HTML (feed links, JSON-LD); everything else is escaped here.
export function page({ g, state, path, title, body, meta = {} }) {
  const url = SITE_ORIGIN + (meta.canonical || path);
  const desc = meta.description || `${ME.name} — ${ME.role}. Simulation, reinforcement learning and agentic systems. This site mutates itself every hour.`;
  const img = meta.image ? SITE_ORIGIN + meta.image : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(meta.ogTitle || title)}">
<meta property="og:description" content="${esc(meta.description || g.tagline)}">
<meta property="og:type" content="${meta.type === 'article' ? 'article' : 'website'}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:site_name" content="${esc(ME.name)}">
${img ? `<meta property="og:image" content="${esc(img)}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(meta.imageAlt || title)}">
<meta name="twitter:card" content="summary_large_image">` : '<meta name="twitter:card" content="summary">'}
<meta name="twitter:title" content="${esc(meta.ogTitle || title)}">
<meta name="twitter:description" content="${esc(meta.description || g.tagline)}">
${meta.published ? `<meta property="article:published_time" content="${esc(meta.published)}">` : ''}
${meta.modified ? `<meta property="article:modified_time" content="${esc(meta.modified)}">` : ''}
${VERIFY.map(([n, v]) => `<meta name="${n}" content="${esc(v)}">`).join('\n')}
${meta.head || ''}
<meta name="theme-color" content="${palette(effective(g)).accent}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>&#129513;</text></svg>">
<style id="genome-css">${stylesheet(g)}</style>
</head>
<body>
<div class="shell">
${rail(state, path)}
<main class="stage">
${body}
${friezeBar(g)}
<footer>
  <span>Rev ${g.rev} &middot; ${esc(g.by)}</span>
  <a href="mailto:${esc(ME.email)}">${esc(ME.email)}</a>
  <a href="${esc(ME.github)}">github.com/sakshamio</a>
  ${ME.showPhone ? `<span>${esc(ME.phone)}</span>` : ''}
  <span>Cast in Los Angeles &middot; reanimated hourly</span>
</footer>
</main>
</div>
<script type="module" src="/client.js"></script>
</body>
</html>`;
}

export function bustBlock(g) {
  const b = carving(g);
  const art = b.art.replace(/^\n/, '');
  const rows = art.split('\n').length;
  return `<div class="plate heroart">
  <div class="seam"></div>
  <div class="bustbox" style="height:${(rows * 1.34).toFixed(2)}em">
    <pre class="bust" id="bust" data-bust="${esc(b.key)}" aria-hidden="true">${esc(art)}</pre>
  </div>
  <div class="bustcap" id="bustcap">${esc(b.name)} &mdash; ${esc(b.caption)}</div>
</div>`;
}
