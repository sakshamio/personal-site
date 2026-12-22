import {workspace, simulate, policies, rank, compareRuns} from './studio.js';
import {esc} from './render.js';

const root = document.querySelector('[data-studio]');
const defaults = JSON.parse(root.dataset.studio);
const key = 'studio:1:'+defaults.slug;
const queue = defaults.kind==='queue';
const fmt = n => Number(n.toFixed(2)).toLocaleString('en-US');
const $ = s => root.querySelector(s);
const note = msg => { $('#notice').textContent=msg; };
let state = workspace(defaults), policy=policies[0], saved=null, previous=null;
const copy = obj => structuredClone(obj);
const buttons = (cmd,text,extra='')=>`<button type="button" data-action="${cmd}" ${extra}>${text}</button>`;
const number = (name,v,field,attr='min="0" step="any"') =>
  `<input type="number" aria-label="${esc(name)}" data-field="${field}" value="${v}" ${attr} required>`;
const defaultPriorities=()=>[35,15,50];
let priorities=defaultPriorities();
const caption = queue ? 'Workload' : 'Alternatives';
root.innerHTML=`
  <div class="tools">${buttons('save','Pin baseline')}${buttons('saveLocal','Save on device')}${buttons('load','Load')}${buttons('export','Export JSON')}${buttons('import','Import')}${buttons('undo','Undo')}${buttons('reset','Reset')}</div>
  <input type="file" accept=".json" hidden>
  <div id="notice" role="status"></div>
  <div id="controls"></div><div id="results" aria-live="polite"></div>
  ${queue?`<div class="subhead">Which policy fits?</div>
    <div class="weights">${['Shorter waits','Earlier finish','Fewer late jobs'].map((label,i)=>
      `<label>${label} <b>${priorities[i]}</b><input type="range" min="0" max="100" value="${priorities[i]}" data-priority="${i}"></label>`).join('')}</div>
    <div id="recommend" aria-live="polite"></div>
    <p class="small">Each priority scores the best policy 10 and the worst 0, with ties for all three scoring 10. The combined score uses your relative weights.</p>`:''}
  <div class="subhead">${caption}</div>
  <p class="small">${queue?'All times in '+state.unit+' from the start. Each job occupies one worker until it finishes.':'Score each criterion from 0 to 10. Higher is better. Weights are normalized automatically.'}</p>
  <div id="editor"></div>
  <div class="tools">${buttons('add',queue?'+ Job':'+ Alternative')}
    ${defaults.slug==='inference-stopwatch'?buttons('estimate','+ From stopwatch','disabled'):''}</div>
  <p class="small">Save stores a copy in this browser. Export a JSON file to continue on another device.</p>`;

function editor() {
  root.querySelectorAll('[data-priority]').forEach((el,i)=>{
    el.value=priorities[i]; el.parentElement.querySelector('b').textContent=el.value;
  });
  $('#controls').innerHTML=queue ?
    `<div class="tools"><label>Workers ${number('Workers',state.workers,'workers','min="1" max="8" step="1"')}</label>
      ${policies.map((p,i)=>buttons('policy',p,`data-i="${i}" aria-pressed="${policy===p}"`)).join('')}</div>`
    : `<div class="subhead">Priorities</div><div class="weights">${state.criteria.map((c,i)=>
       `<label>${esc(c.name)} <b>${c.weight}</b><input data-weight="${i}" type="range" min="0" max="100" step="1" value="${c.weight}"></label>`).join('')}</div>`;
  const fields=queue?['arrival','duration','deadline']:state.criteria.map(c=>c.name);
  $('#editor').innerHTML=state.rows.map((row,i)=>`
    <div class="record" data-row="${i}">
      <label>Name<input data-field="name" value="${esc(row.name)}" maxlength="40" required></label>
      ${fields.map((f,j)=>`<label>${esc(f)}${number(row.name+' '+f, queue?row[f]:row.scores[j],queue?f:j,queue?'min="0" step="any"':'min="0" max="10" step="any"')}</label>`).join('')}
      ${buttons('remove','×',`aria-label="Remove row ${i+1}"`)}
    </div>`).join('');
  render();
}
const metric=(title,value)=>`<div><span>${title}</span><strong>${value}</strong></div>`;
function schedule() {
  const runs=policies.map(p=>simulate(state,p));
  const r=runs.find(x=>x.policy===policy);
  const ranking=priorities.some(Boolean)?compareRuns(runs,priorities):[];
  $('#recommend').innerHTML=priorities.some(Boolean) ? ranking.map(x=>
    `<div class="rank">${x.name} · ${fmt(x.score)}/10<div class="track"><span style="width:${10*x.score}%"></span></div></div>`).join('') : 'Increase at least one priority.';
  const old=saved && simulate(saved.state,saved.policy);
  const horizon=Math.max(...runs.map(x=>x.span));
  return `<div class="metrics">${metric('Avg wait · '+state.unit,fmt(r.wait))}${metric('Last finish',fmt(r.span))}${metric('Missed deadlines',r.late+'/'+r.jobs.length)}${metric('Worker utilization',fmt(r.busy)+'%')}</div>
    ${old?`<p>Against pinned ${saved.policy} · average wait Δ ${fmt(r.wait-old.wait)} ${state.unit} · missed deadlines Δ ${r.late-old.late}</p>`:''}
    <div class="subhead">Execution timeline · ${state.unit}</div>
    <div class="axis"><span>0</span><span>${fmt(horizon/2)}</span><span>${fmt(horizon)}</span></div>
    ${Array.from({length:state.workers},(_,w)=>`<div class="lane"><span>W${w+1}</span><div class="track">${r.jobs.filter(j=>j.worker===w).map(j=>
      `<button class="block ${j.late?'late':''}" style="left:${100*j.start/horizon}%;width:${100*j.duration/horizon}%" data-action="inspect" data-i="${j.id}" aria-label="${esc(j.name)} from ${fmt(j.start)} to ${fmt(j.end)}${j.late?' late':''}">${esc(j.name)}</button>`).join('')}</div></div>`).join('')}
    <p class="small" id="detail">Select a job for timing details. Stripes indicate a missed deadline.</p>
    <div class="scoreboard"><b>Policy</b><b>Mean wait</b><b>Finish</b><b>Late</b>
    ${runs.map(x=>`<span>${x.policy===policy?'● ':''}${x.policy}</span><span>${fmt(x.wait)}</span><span>${fmt(x.span)}</span><span>${x.late}</span>`).join('')}</div>`;
}
function matrix() {
  const rows=rank(state);
  const old=saved && rank(saved.state);
  return `<div class="metrics">${metric('Highest score',fmt(rows[0].score)+'/10')}${metric('Lead',fmt(rows[0].score-rows[1].score))}</div>
    ${old?`<p>Pinned leader · ${esc(old[0].name)} (${fmt(old[0].score)})</p>`:''}
    ${rows.map(r=>`<div class="rank"><strong>${esc(r.name)}</strong> · ${fmt(r.score)}
      <div class="track">${r.parts.map((p,i)=>`<span style="width:${10*p}%;opacity:${1-i*.13}"></span>`).join('')}</div>
      <small>${r.parts.map((p,i)=>esc(state.criteria[i].name)+' +'+fmt(p)).join(' · ')}</small></div>`).join('')}`;
}
function render() {
  try {
    workspace(state);
    $('#results').innerHTML=queue?schedule():matrix();
    note('');
    return true;
  } catch (e) {
    if(queue) $('#recommend').textContent='';
    $('#results').textContent='Correct the data below to resume.';
    note(e.message);
    return false;
  }
}
root.addEventListener('input',e=>{
  const f=e.target;
  if (f.type==='file') return;
  const {field,weight,priority}=f.dataset;
  if(priority!==undefined){
    priorities[priority]=f.valueAsNumber;
    f.parentElement.querySelector('b').textContent=f.value;
    render();return;
  }
  previous=copy(state);
  if (field==='workers') state.workers=f.valueAsNumber;
  else if (weight!==undefined) {
    state.criteria[weight].weight=f.valueAsNumber;
    f.parentElement.querySelector('b').textContent=f.value;
  } else {
    const row=state.rows[f.closest('.record').dataset.row];
    if (field==='name') row.name=f.value;
    else if (queue) row[field]=f.valueAsNumber;
    else row.scores[field]=f.valueAsNumber;
  }
  render();
});
function pack() {
  return JSON.stringify({app:defaults.slug,state:workspace(state),policy,priorities:queue?priorities:undefined},null,2);
}
function load(text) {
  if (!text) throw Error('No saved workspace on this device.');
  const data=JSON.parse(text);
  const next=workspace(data.state);
  if (data.app!==defaults.slug || next.kind!==defaults.kind || next.unit!==defaults.unit ||
      !policies.includes(data.policy) || !queue && JSON.stringify(next.criteria.map(c=>c.name))!==JSON.stringify(defaults.criteria.map(c=>c.name))) throw Error('Different workspace');
  if(queue) {
    if(!Array.isArray(data.priorities) || data.priorities.length!==3 ||
      !data.priorities.every(v=>Number.isInteger(v)&&v>=0&&v<=100)) throw Error('Invalid priorities');
    priorities=data.priorities;
  }
  previous=state; state=next; policy=data.policy; editor();
}
const file=$('input[type=file]');
file.onchange=async()=>{
  const f=file.files[0];
  if (!f) return;
  try {
    if (f.size>50000) throw Error();
    load(await f.text());
    note('Imported workspace.');
  } catch {note('Invalid file. Choose an export from this app.');}
  file.value='';
};
let estimate;
document.querySelector('[data-tool]')?.addEventListener('estimate',e=>{
  estimate=e.detail;
  const button=$('[data-action=estimate]');
  if(button) button.disabled=!(estimate>=.001 && estimate<=1e8);
});
root.addEventListener('click',e=>{
  const {action,i}=e.target.dataset;
  if(!action) return;
  try {
    if(action==='saveLocal') { localStorage.setItem(key,pack());return note('Saved on this device.'); }
    if(action==='load') return load(localStorage.getItem(key));
    if(action==='import') return file.click();
    if(action==='export') {
      const link=document.createElement('a');
      link.href=URL.createObjectURL(new Blob([pack()],{type:'application/json'}));
      link.download=defaults.slug+'.json';link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);return;
    }
    if(action==='reset'){ previous=state;state=workspace(defaults);policy=policies[0];priorities=defaultPriorities();saved=null; }
    if(action==='undo'){ if(!previous)return note('No edit to undo.'); [state,previous]=[previous,state]; }
    if(action==='save'){ saved=JSON.parse(pack());return render(); }
    if(action==='policy') policy=policies[i];
    if(action==='inspect'){
      const j=simulate(state,policy).jobs[i];
      $('#detail').textContent=j.name+' · start '+fmt(j.start)+' · finish '+fmt(j.end)+' · wait '+fmt(j.start-j.arrival)+' · '+(j.late?'late by '+fmt(j.end-j.deadline):'on time');
      return;
    }
    if(action==='remove'){
      if(state.rows.length<=2)return note('Keep at least two rows.');
      previous=copy(state);state.rows.splice(Number(e.target.closest('.record').dataset.row),1);
    }
    if(action==='add'||action==='estimate'){
      if(state.rows.length>=32)return note('Limit reached (32 rows).');
      previous=copy(state);
      let n=1;
      const prefix=action==='estimate'?'Estimate ':queue?'Job ':'Option ';
      while(state.rows.some(r=>r.name===prefix+n))n++;
      const duration=action==='estimate'?estimate:10;
      state.rows.push(queue?{name:prefix+n,arrival:0,duration,deadline:duration*2}:
        {name:prefix+n,scores:state.criteria.map(()=>5)});
    }
    editor();
  } catch(err) {note(err.message);}
});
editor();
