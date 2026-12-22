import assert from 'node:assert/strict';
import {compareRuns,workspace,inference,simulate,policies,rank} from '../src/studio.js';
const q=workspace(inference,true);
const [fifo,sjf,edf]=policies.map(p=>simulate(q,p));
assert.deepEqual([fifo.span,fifo.late,sjf.span,sjf.late,edf.late],[103,3,108,0,0]);
for(const {jobs} of [fifo,sjf,edf]) {
  for(const j of jobs) {
    assert(j.start>=j.arrival);
    assert(!jobs.some(k=>j.id!==k.id && j.worker===k.worker && j.start<k.end && k.start<j.end));
  }
}
assert.throws(()=>workspace({...q,workers:1.1}));
assert.throws(()=>workspace({...q,workers:8},true));
const m={kind:'matrix',criteria:['Speed','Cost','Accuracy'].map(name=>({name,weight:1})),
  rows:[{name:'A',scores:[2,2,10]},{name:'B',scores:[9,7,0]}]};
assert.equal(rank(workspace(m))[0].name,'B');
m.criteria[2].weight=10;
assert.equal(rank(workspace(m))[0].name,'A');
assert.throws(()=>workspace({...m,rows:[m.rows[0],m.rows[0]]}));
assert.throws(()=>workspace({...m,criteria:m.criteria.map(c=>({...c,weight:0}))}));
assert.throws(()=>workspace({...m,rows:[...m.rows,{name:'<b>',scores:[1,2,3]}]}));
assert.equal(compareRuns([fifo,sjf,edf],[0,1,0])[0].name,'Arrival order');
assert.equal(compareRuns([fifo,sjf,edf],[1,0,0])[0].name,'Shortest first');
console.log('studio checks passed');
