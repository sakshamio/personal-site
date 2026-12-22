// Generated workspaces are bounded data. This module also runs under Node for
// publication checks, so an offline proof uses the exact same algorithms.
function check(ok, message) {
  if (!ok) throw new Error(message);
}
function label(s, n=40) {
  check(typeof s==='string' && s.trim() && s.length<=n && !/[<>\x00-\x1f]/.test(s),'Invalid name');
  return s.trim();
}
function number(n,min,max) {
  check(Number.isFinite(n) && n>=min && n<=max, 'Value outside bounds');
  return n;
}
function names(values) {
  check(new Set(values.map(s=>s.toLowerCase())).size===values.length,'Use distinct names');
}
export function workspace(raw, publication=false) {
  const {kind}=raw;
  check(['queue','matrix'].includes(kind),'Unknown workspace');
  const queue=kind==='queue';
  const state={kind};
  if (queue) {
    check(['seconds','minutes','hours'].includes(raw.unit),'Invalid time unit');
    state.unit=raw.unit;
    state.workers=number(raw.workers,1,8);
    check(Number.isInteger(state.workers),'Whole workers only');
  } else {
    check(Array.isArray(raw.criteria) && raw.criteria.length>=3 && raw.criteria.length<=6,'Use 3–6 criteria');
    state.criteria=raw.criteria.map(c=>({name:label(c.name,30),weight:number(c.weight,0,100)}));
    names(state.criteria.map(c=>c.name));
    check(state.criteria.some(c=>c.weight>0),'Increase at least one weight');
  }
  const minRows=publication?(queue?6:4):2;
  check(Array.isArray(raw.rows) && raw.rows.length>=minRows && raw.rows.length<=32,'Invalid row count');
  state.rows=raw.rows.map(row=>{
    const name=label(row.name);
    if(queue) {
      const arrival=number(row.arrival,0,1e8);
      const duration=number(row.duration,0.001,1e8);
      const deadline=number(row.deadline,arrival+0.001,1e9);
      return {name,arrival,duration,deadline};
    }
    check(Array.isArray(row.scores) && row.scores.length===state.criteria.length,'Score every criterion');
    return {name,scores:row.scores.map(n=>number(n,0,10))};
  });
  names(state.rows.map(r=>r.name));
  if(publication && queue) {
    const runs=policies.map(p=>simulate(state,p));
    check(runs.some(r=>r.wait>0) && runs.some(r=>r.jobs.some((j,i)=>j.start!==runs[0].jobs[i].start)), 'Provide a congested workload with different schedules');
  }
  if(publication && !queue) {
    check(state.criteria.some((_,i)=>state.rows.some(r=>r.scores[i]!==state.rows[0].scores[i])), 'Scores must vary');
    rank(state);
  }
  return state;
}

export const policies=['Arrival order','Shortest first','Earliest deadline'];
export function simulate({workers,rows},policy) {
  const free=Array(workers).fill(0);
  const todo=rows.map((r,id)=>({...r,id}));
  const jobs=[];
  while(todo.length) {
    const worker=free.indexOf(Math.min(...free));
    const start=Math.max(free[worker],Math.min(...todo.map(r=>r.arrival)));
    const key=['arrival','duration','deadline'][policies.indexOf(policy)];
    const j=todo.filter(r=>r.arrival<=start).sort((a,b)=>a[key]-b[key]||a.arrival-b.arrival||a.id-b.id)[0];
    todo.splice(todo.indexOf(j),1);
    const end=start+j.duration;
    free[worker]=end;
    jobs[j.id]={...j,worker,start,end,late:end>j.deadline+1e-8};
  }
  const span=Math.max(...free);
  const wait=jobs.reduce((s,j)=>s+j.start-j.arrival,0)/jobs.length;
  return {policy,jobs,span,wait,late:jobs.filter(j=>j.late).length,
    busy:100*jobs.reduce((s,j)=>s+j.duration,0)/(workers*span)};
}
export function rank({criteria,rows}) {
  const sum=criteria.reduce((s,c)=>s+c.weight,0);
  return rows.map(r=>{
    const parts=r.scores.map((s,i)=>s*criteria[i].weight/sum);
    return {...r,parts,score:parts.reduce((a,b)=>a+b,0)};
  }).sort((a,b)=>b.score-a.score);
}

export const inference={
  kind:'queue',unit:'seconds',workers:2,
  rows:[
    {name:'Research synthesis',arrival:0,duration:54,deadline:80},
    {name:'Index the archive',arrival:0,duration:36,deadline:65},
    {name:'Draft a dispatch',arrival:3,duration:48,deadline:150},
    {name:'Slack reply',arrival:5,duration:6,deadline:45},
    {name:'Summarize changes',arrival:7,duration:15,deadline:78},
    {name:'Tool selection',arrival:8,duration:3,deadline:50},
    {name:'Gallery revision',arrival:22,duration:25,deadline:100}
  ]
};

// A policy's relative cost is normalized to the best and worst result for
// each objective. Equal results give every policy full credit.
export function compareRuns(runs,weights) {
  const keys=['wait','span','late'];
  const criteria=keys.map((name,i)=>({name,weight:weights[i]}));
  const rows=runs.map(r=>({name:r.policy,scores:keys.map(k=>{
    const values=runs.map(x=>x[k]);
    const best=Math.min(...values),worst=Math.max(...values);
    return best===worst?10:10*(worst-r[k])/(worst-best);
  })}));
  return rank({rows,criteria});
}
