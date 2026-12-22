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
import { carving, plateUrl, bustById, PIECES } from './carving.js';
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
${f ? `.entry[data-id="${f}"],.spec[data-id="${f}"],.project-jumps a[data-id="${f}"]{order:-1}` : ''}
${f && g.spotlight ? `.entry[data-id="${f}"]{grid-column:1 / -1; border-top:2px solid var(--accent)}
.entry[data-id="${f}"] h3{font-size:clamp(30px,4.6vw,62px)}
.entry[data-id="${f}"] .num{opacity:.75}
.entry[data-id="${f}"] p{font-size:15px; color:var(--ink)}
.spec[data-id="${f}"]{border-top:2px solid var(--accent)}
.spec[data-id="${f}"] h3{font-size:clamp(30px,4.6vw,62px)}` : ''}
${g.indexStyle === 'cards' ? `.index{gap:18px; margin-top:22px}
.entry{border:${FRAMES[g.border] || FRAMES.hairline}; border-radius:var(--radius); padding:22px;
  grid-template-columns:minmax(0,1fr); gap:10px}` : ''}
${g.worksLayout === 'ledger' ? '.spec{grid-template-columns:minmax(0,1fr); gap:10px; padding:36px 0}\n@media(min-width:901px){.spec .cutplate.motif{position:absolute; right:0; bottom:36px; width:auto; height:190px; aspect-ratio:1; -webkit-mask-position:right bottom; mask-position:right bottom}}' : ''}`;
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

// Only bounded numbers enter the engraving. A mask lets it inherit the live ink.
function engraving(g) {
  if (g.engraving === 'plain') return 'none';
  const count = Math.max(6, Math.min(42, Math.round(g.impressions || 28)));
  const curves = Array.from({length:count}, (_, i) => {
    const t = i / count;
    const ellipse = (x, rx, ry, angle) =>
      `<ellipse cx="${x}" cy="0" rx="${rx}" ry="${ry}" transform="rotate(${angle})"/>`;
    if (g.engraving === 'eclipse') return ellipse(34*t, 98-34*t, 98-34*t, -32);
    if (g.engraving === 'meridian') return ellipse(0, 98, 98*(1-t), i%2 ? 72 : -18);
    return ellipse(0, 98, 68, t*180);
  });
  const art = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-100 -100 200 200" fill="none" stroke="black" stroke-width=".24">${curves.join('')}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(art)}")`;
}

function editionRules(g) {
  return `
@font-face{font-family:Press;src:url(/fonts/fell-roman.woff2) format("woff2");font-display:swap}
.hero .heroart:before{border:0;background:var(--etch);opacity:.48;mask:${engraving(g)} center/contain no-repeat;display:${g.engraving === 'plain'?'none':'block'}}
.hero .seam{display:none}
.hero .herotext{min-width:0}
#playground .preview{color:var(--etch)}
#playground .knob{min-width:0}
#playground .knob label{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;letter-spacing:.08em}
#playground .knob b{overflow-wrap:anywhere}
#playground select{max-width:100%}
.edition-picker{display:flex;align-items:center;flex-wrap:wrap;gap:0 22px;border-top:1px solid var(--rule-ink);padding:10px 0}
.edition-picker span{font:11px/1.5 ${MONO};letter-spacing:.1em;text-transform:uppercase;color:var(--etch)}
.edition-picker a{padding:8px 0;font:20px/1.2 var(--book);color:var(--ink);text-decoration:none;text-transform:capitalize}
.edition-picker a:hover,.edition-picker a[aria-current]{text-decoration:underline;text-underline-offset:5px;text-decoration-thickness:1px}
#study-status{margin-left:auto}
#playground{margin:54px 0;scroll-margin:22px}
#playground h2:not(.nameplate){font:400 clamp(38px,5vw,68px)/1.1 var(--book);text-transform:none;letter-spacing:-.04em;color:var(--etch);margin-bottom:14px}
.proof-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:18px}
.proof-tools select,.knob input{max-width:100%;min-width:0}
.proof-tools .knob label{color:var(--etch)}
#playground .hero{border-block:1px solid var(--rule-ink);margin-top:22px}
@media(max-width:700px){.edition-picker{gap:0 16px}.edition-picker span:first-child{display:none}.edition-picker a{font-size:18px}#study-status{font-size:9px;flex-basis:100%;margin:2px 0 4px}}
${g.edition === 'atlas' ? `
.hero .herotext .nameplate{font-size:18.6cqw;line-height:1;letter-spacing:-.025em;text-transform:uppercase;margin:.28em 0 .36em -.035em}
.hero .nameplate em{font-style:normal;padding-left:.02em;letter-spacing:.15em;font-size:1.04em}
.hero .heroart:after{content:"";position:absolute;inset:0 0 36px;pointer-events:none;
 background:linear-gradient(var(--rule-ink),var(--rule-ink)) center/1px 100% no-repeat,
 linear-gradient(var(--rule-ink),var(--rule-ink)) center/100% 1px no-repeat;
 border:1px solid var(--rule-ink);opacity:.68}
.hero .heroart:before{width:81%;top:2%}
.hero .bustbox{width:calc(76% * clamp(.9,${g.bustScale},1.06));margin-top:3%}
.hero .bustcap{letter-spacing:.09em;margin-top:24px}
.hero .herotext p{font-style:italic;font-size:clamp(24px,2.45vw,42px)}
` : g.edition === 'broadside' ? `
.hero .herotext .nameplate{font:400 23cqw/.94 Press,var(--book);letter-spacing:-.035em;margin:.3em 0 .35em}
.hero .nameplate em{font-style:normal;padding:0;letter-spacing:-.03em}
.hero .heroart{--ground:var(--etch);background:var(--etch);color:var(--folio);padding:5% 0 4%}
.hero .heroart:before{background:var(--folio);top:5%}
.hero .bust,.hero .bustcap{color:var(--folio)}
.hero .bustcap{max-width:92%}
.hero .folio-label{font-weight:600}
@media(min-width:701px){.hero .herotext{width:94%;justify-self:center}}
` : ''}
`;
}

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
.hero{display:grid;align-items:center}
.herotext{container-type:inline-size}
.heroart{pointer-events:none;user-select:none}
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
.herotext .nameplate{mix-blend-mode:${g.invert ? 'screen' : 'multiply'}}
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

/* The marble is linework in the page's own ink: each plate is a mask, so a
   mutation recolours it without redrawing. .paper is the same stone filled with
   the ground colour, which stops the ornament behind showing between the lines. */
.bustbox{width:78%; aspect-ratio:5/6;
  transform:rotate(${(g.bustTilt ?? 0).toFixed(2)}deg)${g.bustFlip ? ' scaleX(-1)' : ''}}
.bust{position:relative; width:100%; height:100%; color:var(--etch)}
.bust span,.bust canvas{position:absolute; inset:0; width:100%; height:100%}
.bust span,.cutplate{background:currentColor; -webkit-mask:var(--cut) center bottom/contain no-repeat; mask:var(--cut) center bottom/contain no-repeat}
.bust .paper{background:var(--ground,var(--folio))}
.bust.lit .ink{visibility:hidden}
.cutplate{color:var(--etch)}
.cutplate.motif{width:clamp(110px,13vw,190px); aspect-ratio:4/5; -webkit-mask-position:center top; mask-position:center top}
.cutplate.reliefband{width:100%; aspect-ratio:1226/340}
.blk-relief{margin:clamp(22px,3vw,44px) 0 0}
@media (max-width:700px){.cutplate.reliefband{aspect-ratio:2/1; -webkit-mask-size:cover; mask-size:cover; -webkit-mask-position:center; mask-position:center}}
.reliefcap{margin:10px 0 0; font:11px/1.6 ${MONO}; letter-spacing:.08em; color:var(--etch)}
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
.spec .tag{display:block; font-size:9px; letter-spacing:calc(3.2px * var(--lt)); text-transform:uppercase;
  color:var(--accent2); margin:12px 0 20px}
.beliefs{list-style:none; margin:18px 0 0; padding:0; counter-reset:belief; display:grid; gap:0}
.beliefs li{counter-increment:belief; display:grid; grid-template-columns:2.4em minmax(0,1fr); column-gap:10px;
  padding:12px 0; border-top:1px solid var(--hairline)}
.beliefs li:last-child{border-bottom:1px solid var(--hairline)}
.beliefs li::before{content:counter(belief, decimal-leading-zero); grid-row:1 / span 2; color:var(--accent);
  font:400 12px/1.6 ${MONO}}
.beliefs p{margin:0; font-size:15px; line-height:1.5; max-width:72ch; overflow-wrap:anywhere}
.beliefs .since{margin-top:4px; font:400 11px/1.4 ${MONO}; color:var(--muted); text-transform:uppercase; letter-spacing:.06em}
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
footer a{color:var(--link)}

@media (max-width:900px){
  .shell{grid-template-columns:minmax(0,1fr); padding:10px}
  .rail{position:static; height:auto; padding:16px}
  .railfoot{margin-top:14px}
  .stage{padding:34px 22px 48px}
  .entry{grid-template-columns:minmax(0,1fr); gap:6px}
  .spec{grid-template-columns:minmax(0,1fr); gap:18px}
  .spec .cutplate.motif{width:96px}
  .facts li,.skills li{grid-template-columns:minmax(0,1fr); gap:2px}
  .jobhead .when{margin-left:0; width:100%}
  table.log{display:block; overflow-x:auto; white-space:nowrap}
}
/* When the genome changes the whole stylesheet is swapped, so declaring the
   transition here makes every live mutation a dissolve rather than a jump. */
@media (prefers-reduced-motion:no-preference){
  body,.rail,.stage,.plate,.panel,.entry,.spec,h1,h2,h3,p,a,.chip,.kicker,.num,
  .bust span,.cutplate,footer,td,th,.pill,.btn,.railfoot,.bustcap,hr.hr{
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
.readouts .thread-study{flex:1 1 100%; margin-top:6px}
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
/* A stable editorial layer around the changing carving and gallery. */
@font-face{font-family:Archive;src:url(/fonts/ebg-roman.woff2) format("woff2");font-weight:400 800;font-display:swap}
@font-face{font-family:Archive;src:url(/fonts/ebg-italic.woff2) format("woff2");font-style:italic;font-weight:400 800;font-display:swap}
:root{--book:Archive,Georgia,serif;--folio:color-mix(in srgb,var(--paper) 28%,${g.invert?'#151614':'#f8f5ec'});
 --etch:color-mix(in srgb,var(--ink) 67%,var(--accent));--rule-ink:color-mix(in srgb,var(--ink) 24%,transparent)}
body{background:var(--folio)}
.shell{display:block;max-width:1510px;margin:auto;padding:0 clamp(22px,6vw,104px)}
.shell:before,.shell:after{display:none}
.shell .stage{background-color:transparent;padding:clamp(38px,5vw,80px) 0;overflow:clip}
.shell .stage.home{padding-top:0}
.mast{display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:1px solid var(--ink);padding:25px 0}
.mast a,.folio-link,.edition a{color:var(--ink);text-decoration:none}
.signature{display:flex;gap:13px;align-items:center;font:500 25px/1 var(--book);letter-spacing:-.04em}
.signature svg{width:30px;height:34px;color:var(--etch)}
.mast .nav{flex-direction:row;gap:clamp(14px,2.2vw,40px)}
.mast .nav a,.mast .contact{display:block;padding:8px 0;opacity:1;letter-spacing:0;font:500 19px/1.2 var(--book);text-transform:none;color:var(--ink)}
.mast a:hover,.mast .nav .on,.folio-link:hover,.edition a:hover{text-decoration:underline;text-underline-offset:6px;text-decoration-thickness:1px}
.mast .contact{font-style:italic}
.stage .hero{grid-template-columns:53% 47%;padding:clamp(36px,4vw,72px) 0;align-items:center}
.hero .herotext{grid-area:1/1;width:100%;text-align:left;justify-self:start}
.hero .heroart{grid-area:1/2;justify-self:center;max-width:none;width:100%;margin:0;opacity:1;container-type:inline-size;display:grid;justify-items:center}
.hero .heroart:before{content:"";position:absolute;top:2%;width:84%;aspect-ratio:1;border-radius:50%;border:1px solid var(--rule-ink);
 background:radial-gradient(circle, color-mix(in srgb,var(--accent) 13%,transparent),transparent 71%)}
.hero .seam{inset:0 0 8%}
.hero .bustbox{width:calc(78% * clamp(.8,${g.bustScale},1.1))}
.hero .bustcap{display:block;color:var(--etch);font-size:10px;letter-spacing:.12em;text-align:center;margin:14px 0 0;text-wrap:balance}
.folio-label,.edition,.folio-link{font:500 11px/1.6 ${MONO};text-transform:uppercase;letter-spacing:.13em}
.folio-label{display:flex;align-items:center;gap:14px;color:var(--etch)}
.folio-label:before{content:"";height:1px;width:42px;background:currentColor}
.hero .herotext .nameplate{font:400 26cqw/.81 var(--book);color:var(--ink);letter-spacing:-.065em;text-transform:none;mix-blend-mode:normal;text-shadow:none;margin: .21em 0 .34em -.035em}
.herotext .nameplate em{display:block;font-weight:400;letter-spacing:-.065em;color:var(--etch);padding-left:.47em}
.hero .herotext p{font:400 clamp(21px,2vw,32px)/1.23 var(--book);letter-spacing:-.015em;max-width:30ch;text-align:left;text-wrap:balance;margin:0 0 30px}
.folio-actions{display:flex;align-items:center;flex-wrap:wrap;gap:26px}
.folio-link{padding:13px 0;letter-spacing:.08em}
.folio-link:first-child{background:var(--ink);color:var(--folio);padding:14px 20px}
.folio-link:first-child:hover{background:var(--etch);text-decoration:none}
.edition{display:flex;align-items:center;justify-content:space-between;gap:16px;border-block:1px solid var(--rule-ink);padding:18px 0;letter-spacing:.08em;flex-wrap:wrap}
.edition a{font:italic 21px/1.3 var(--book);letter-spacing:0;text-transform:none}
.edition .pulse{background:var(--etch);margin-right:9px}
.flow{padding-top:42px}
.stage :is(.placard,.entry,.spec,.scene) p.lede,.stage .entry p{font:400 clamp(19px,1.55vw,24px)/1.45 var(--book);text-align:left}
.stage>section:not(.hero) h1,.flow h2,.stage .entry h3,.stage .spec h2{font-family:var(--book);color:var(--etch);font-weight:400;text-shadow:none;text-transform:none;letter-spacing:-.04em;line-height:1;text-wrap:balance;overflow-wrap:anywhere}
.stage>section:not(.hero) h1{font-size:clamp(48px,7vw,112px)}
.stage .entry h3,.stage .spec h3{font:400 clamp(32px,3.4vw,54px)/1.05 var(--book);color:var(--etch);text-transform:none;letter-spacing:-.035em}
.stage .spec .tag,.stage .facts b,footer a{color:var(--etch)}
.stage .spec .tag{letter-spacing:.14em;font-size:11px}
.stage .spec p,.stage .lede,.stage .facts li{font:400 20px/1.45 var(--book);text-align:left}
.stage .facts li{font-size:18px}
.stage .note{font-size:16px}
.stage .spec .num{color:var(--etch);opacity:.75}
.stage .btn{color:var(--etch);border-color:var(--etch)}
.stage .btn:hover{background:var(--etch);color:var(--folio)}
.stage .entry:hover{background:var(--wash)}
.lab-intro{display:grid;gap:4vw;grid-template-columns:minmax(0,1fr) ${g.railWidth}px}
.lab-intro .rail{height:auto;position:static;order:${g.railSide==='right'?1:-1}}
.lab-intro .rail a{color:inherit}
.lab-intro .railfoot{letter-spacing:.05em}
@media(min-width:901px){
 ${g.railSide==='left' ? `.lab-intro{grid-template-columns:${g.railWidth}px minmax(0,1fr)}` : ''}
 ${g.heroArt==='left' ? '.stage .hero{grid-template-columns:47% 53%}.hero .heroart{grid-column:1}.hero .herotext{grid-column:2}' : ''}
 ${g.heroArt==='behind' ? '.hero .heroart:before{background-color:color-mix(in srgb,var(--accent) 4%,transparent)}' : ''}
 .spec>div{display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);column-gap:5vw;align-content:start}
 .spec>div>*{grid-column:1}
 .spec>div>.facts{grid-area:2/2/7/3;align-content:start;gap:16px}
 .spec .facts li{grid-template-columns:minmax(90px,32%) 1fr;overflow-wrap:anywhere}
}
@media(max-width:900px){.lab-intro{display:block}.lab-intro .rail{margin-top:22px}}
@media(max-width:700px){.flow .index{grid-template-columns:minmax(0,1fr)}}
.stage .kicker{font-size:11px;letter-spacing:.15em;color:var(--etch)}
.stage .btn{font-size:11px;letter-spacing:.08em;white-space:normal}
.stage .entry:hover h3,.stage .entry:hover p{opacity:1}
:focus-visible{outline:2px solid currentColor;outline-offset:4px}
@media(max-width:900px){
 .mast{flex-wrap:wrap;gap:10px;padding:18px 0 8px}
 .mast nav{order:3;width:100%}
 .mast .nav{justify-content:space-between;gap:5px;flex-wrap:wrap}
 .mast .nav a{font-size:clamp(14px,4.1vw,17px)}
 .signature{font-size:22px}.signature svg{width:24px}
 .edition{font-size:10px}
}
@media(max-width:700px){
 .stage .hero{grid-template-columns:100%;gap:20px;padding:32px 0}
 .hero .heroart{grid-area:2/1;width:min(82%,340px)}
 .hero .herotext .nameplate{font-size:min(25cqw,112px);margin:.26em 0 .32em}
 .hero .herotext p{margin-bottom:20px}
 .folio-label,.folio-link{font-size:10px;letter-spacing:.075em}
 .folio-actions{gap:18px}.folio-link:first-child{padding:13px}
 .edition{gap:10px}.edition a{width:100%;font-size:19px}
 .hero .bustcap{font-size:9px}
 .stage .entry{gap:12px}
}

.project-jumps{display:flex;flex-wrap:wrap;gap:8px 28px;margin:32px 0 0}
.project-jumps a{font:20px/1.4 var(--book);text-decoration:none;color:var(--ink);padding:5px 0}
.project-jumps a:hover{text-decoration:underline;text-underline-offset:4px}
.project-jumps .jn{font:12px monospace;color:var(--etch);margin-right:4px}
.spec{scroll-margin-top:18px}
.study{margin:32px 0;padding:clamp(16px,4vw,56px);background:var(--folio);border:1px solid var(--rule-ink);color:var(--ink);font:clamp(19px,1.6vw,24px)/1.42 var(--book)}
.study h2{font:400 clamp(34px,4vw,62px)/1 var(--book);text-transform:none;letter-spacing:-.035em;margin:20px 0;color:var(--etch)}
.stage .study p{text-align:left;margin:18px 0}
.study-controls{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:28px 0}
.study-controls button{font:14px/1.4 monospace;padding:10px 15px;cursor:pointer;color:var(--ink);border:1px solid var(--rule-ink);background:transparent}
.study-controls button[aria-pressed=true],.record-grid .original{background:var(--etch);color:var(--folio)}
.study-controls input{accent-color:var(--etch);width:17px;height:17px}
.study-controls label{display:flex;align-items:center;gap:7px;cursor:pointer}
.study-output{border-top:1px solid var(--rule-ink);padding-top:24px}
.record-grid{display:grid;grid-template-columns:repeat(6,1fr);gap:8px}
.record-tile{padding:14px;text-align:center;border:1px solid var(--rule-ink);font-size:22px}
.record-tile span,.thread-study span{display:block;font:12px/1.5 monospace;letter-spacing:.09em;text-transform:uppercase}
.thread-study{list-style:none;padding:0;margin:0}
.thread-study li{position:relative;padding:0 0 24px 30px;border-left:1px solid var(--rule-ink)}
.thread-study li:last-child{border:0;padding-bottom:0}
.thread-study li:before{content:'';position:absolute;top:3px;left:-6px;background:var(--etch);width:11px;height:11px;border-radius:50%}
.thread-study span{color:var(--etch);margin-bottom:5px}
.proof-chart strong{float:right;font-variant-numeric:tabular-nums}
.proof-track{height:14px;background:var(--rule-ink);margin:5px 0 20px}
.proof-track div{height:100%;background:var(--etch)}
@media(max-width:800px){.record-grid{grid-template-columns:repeat(3,minmax(0,1fr))}.record-tile{padding:10px 0;font-size:17px}.study-controls button{font-size:12px;padding:9px}.study .folio-label{font-size:10px}}
${editionRules(g)}
`.trim();
}

const NAV = [
  ['/', 'Gallery'],
  ['/works', 'Projects'],
  ['/dossier', 'Résumé'],
  ['/lab', 'Lab'],
  ['/blog', 'Blog'],
  ['/spark', 'Spark'],
];

export const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
};

function masthead(path) {
  return `<header class="mast">
  <a class="signature" href="/"><svg viewBox="0 0 32 36" fill="currentColor" aria-hidden="true">
    <path d="M1 8 16 0l15 8H1Zm1 2h28v2H2zm2 4h4v16H4zm10 0h4v16h-4zm10 0h4v16h-4zM1 32h30v3H1z"/>
  </svg>${esc(ME.name)}</a>
  <nav aria-label="Main"><ul class="nav">
    ${NAV.map(([href,label]) => `<li><a href="${href}"${path === href || path.startsWith(href + '/') ? ' class="on" aria-current="page"' : ''}>${esc(label)}</a></li>`).join('')}
  </ul></nav>
  <a class="contact" href="mailto:${esc(ME.email)}">Contact ↗</a>
</header>`;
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
  // Every page gets a share card: blog pages pass their own, the rest use the site card (tools/og-site.mjs).
  const img = SITE_ORIGIN + (meta.image || '/og/site.png');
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
<meta property="og:image:alt" content="${esc(meta.imageAlt || (meta.image ? title : `${ME.name}, ${ME.role}, beside a carved marble bust`))}">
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
${masthead(path)}
<main class="stage${path === '/' ? ' home' : ''}">
${body}
${friezeBar(g)}
<footer>
  <a href="/api/genome">Genome JSON</a>
  <span>Rev <span data-vital="rev">${g.rev}</span> &middot; <span data-vital="surgeon">${esc(g.by)}</span> &middot; updated <span data-vital="last">${esc(ago(g.at))}</span></span>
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
  return `<div class="plate heroart">
  <div class="seam"></div>
  <div class="bustbox">
    <div class="bust" id="bust" data-bust="${esc(b.key)}" role="img" aria-label="${esc(b.label)}">
      <span class="paper" style="--cut:url('${esc(b.silhouette)}')"></span><span class="ink" style="--cut:url('${esc(b.key)}')"></span>
    </div>
  </div>
  <div class="bustcap" id="bustcap">${esc(b.name)} &mdash; ${esc(b.caption)}</div>
</div>`;
}

// Any other plate, as an ink-coloured picture. `cls` sizes it.
export function plateBlock(name, cls, lines = 90, g = {}) {
  const src = plateUrl({ b: name, k: 'contour', n: lines, r: g.invert ? 1 : 0 });
  const title = PIECES[name]?.title || bustById(name).caption;
  return `<div class="cutplate ${cls}" role="img" aria-label="Engraving: ${esc(title)}" style="--cut:url('${esc(src)}')"></div>`;
}
