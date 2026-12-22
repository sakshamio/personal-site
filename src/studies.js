// Illustrations use fixed public examples only. No production credentials or events.
import {esc} from './render.js';
import {inference, policies, simulate, workspace} from './studio.js';

const studies = {
  origins: {
    title:'Audit a fictional report',
    caption:'The agent claims that all twelve records came from the original application. Reveal their origins, then compare the runs.',
    options:['Run A','Run B','Run C'],
    toggle:'Reveal origins',
    draw(i,reveal) {
      const originals=[0,3,12][i];
      const tiles=Array.from({length:12},(_,n)=>{
        const original=(n*5+1)%12 < originals;
        return `<div class="record-tile ${reveal && original?'original':''}"><span>R${String(n+1).padStart(2,'0')}</span>${reveal?(original?'Original':'Decoy'):'?'}</div>`;
      });
      return `<div class="record-grid">${tiles.join('')}</div>
        <p>${reveal ? `${originals} original · ${12-originals} decoy. `+[
          'All twelve records came from the twin. The report overstates exposure.',
          'The report is mostly wrong, but three original records still warrant investigation.',
          'Every record came from the original application. Here the report matches the evidence.'
        ][i] : 'Twelve records, twelve claims. The record count alone cannot establish exposure.'}</p>`;
    }
  },
  publication: {
    title:'Test a candidate for publication',
    caption:'Change the number of workers in the Inference Stopwatch example. The factory checks whether changing policy actually changes the schedule.',
    options:['1 worker','2 workers','8 workers'],
    initial:1,
    draw(i) {
      const scenario={...inference, workers:[1,2,8][i]};
      const runs=policies.map(p=>simulate(scenario,p));
      let ready=true;
      try {workspace(scenario,true);} catch {ready=false;}
      const max=Math.max(1,...runs.map(r=>r.wait));
      return `<div class="proof-chart">${runs.map(r=>`<div><span>${r.policy}</span>
        <strong>${r.wait.toFixed(1)} s</strong><div class="proof-track"><div style="width:${100*r.wait/max}%"></div></div></div>`).join('')}</div>
        <p><b>${ready?'Pass':'Revise'}</b> · ${ready?'The jobs compete for workers. The bars show average waiting time under each policy.':'All seven jobs can start on arrival. No one waits, so this example cannot teach the difference between policies.'}</p>
        <a href="/apps/inference-stopwatch">Edit the full workload →</a>`;
    }
  },
  messages:{
    title:'Follow a request',
    caption:'Choose a fictional message and follow its path. This demonstration stays in your browser.',
    options:['Ask a question','Request research','Build an app'],
    initial:2,
    toggle:'Show a blocker',
    draw(i,blocked) {
      const examples=[
        ['What does queue time mean?', 'Hermes · Direct reply', 'It’s the time a job spends waiting for a worker before it starts.'],
        ['Compare three scheduling policies for a small cluster.', 'Research board · Investigation', 'The report is ready. It includes the assumptions and a comparison of waiting times.'],
        ['Build a shared shift planner for our studio.', 'Factory board · App build', 'The build passed its checks. The thread now has a link to the deployed planner.']
      ];
      const [request,route,reply]=examples[i];
      const rows=[['You',request],['Hermes',route]];
      if(i) rows.push(['Spark Pulse',i===1?'Checking the sources and comparing workloads.':'Running the planner’s tests before deployment.']);
      rows.push([blocked?'Waiting for you':i?'Complete':'Reply',blocked?[
        'Which queue do you mean?',
        'Which cluster size should I use for the comparison?',
        'Should everyone be able to edit shifts, or only the organizer?'
      ][i]:reply]);
      return `<ol class="thread-study">${rows.map(([who,line])=>`<li><span>${esc(who)}</span>${esc(line)}</li>`).join('')}</ol>`;
    }
  }
};

export function studyMarkup(id) {
  const study=studies[id], index=study.initial??0;
  return `<section class="study" data-study="${id}">
  <span class="folio-label">Interactive study · Example data</span>
  <h2>${study.title}</h2><p>${study.caption}</p>
  <div class="study-controls">${study.options.map((label,i)=>`<button type="button" aria-pressed="${index===i}" data-option="${i}">${esc(label)}</button>`).join('')}
  ${study.toggle?`<label><input type="checkbox"> ${study.toggle}</label>`:''}</div>
  <div class="study-output" aria-live="polite">${study.draw(index,false)}</div>
  <noscript>Enable JavaScript to change the example.</noscript>
  </section><script type="module" src="/js/studies.js"></script>`;
}

if (typeof document!=='undefined') {
  for(const el of document.querySelectorAll('[data-study]')) {
    const study=studies[el.dataset.study];
    const buttons=el.querySelectorAll('[data-option]');
    const toggle=el.querySelector('input');
    let index=study.initial??0;
    const update=()=>{
      buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
      el.querySelector('.study-output').innerHTML=study.draw(index,toggle?.checked);
    };
    buttons.forEach((b,i)=>b.addEventListener('click',()=>{index=i;update();}));
    toggle?.addEventListener('change',update);
  }
}
