import { workspace } from './studio.js';
// A tiny arithmetic language shared by the publisher and the browser.
// A generated tool is data only. No generated JS, HTML, network calls or eval.
const ops = new Map([
  ['+', (a,b) => a+b], ['-', (a,b) => a-b], ['*', (a,b) => a*b],
  ['/', (a,b) => a/b], ['min', Math.min], ['max', Math.max],
]);
export function calculate(tokens, values) {
  const stack = [];
  for (const token of tokens) {
    if (Number.isFinite(token)) stack.push(token);
    else if (typeof token === 'string' && /^[a-f]$/.test(token)) stack.push(values[token.charCodeAt(0)-97]);
    else if (ops.has(token) && stack.length >= 2) {
      const b = stack.pop();
      stack.push(ops.get(token)(stack.pop(), b));
    } else throw Error('Invalid operation');
    if (!Number.isFinite(stack.at(-1))) throw Error('Check input range or division by zero');
  }
  if (stack.length !== 1) throw Error('Incomplete formula');
  return stack[0];
}

export function validateTool(raw) {
  const text = (v, max=80) => {
    if (typeof v !== 'string' || !v.trim() || v.length>max || /[<>\x00-\x1f]/.test(v)) throw Error('Invalid label');
    return v.trim();
  };
  const slug = v => {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(text(v))) throw Error('Invalid slug');
    return v;
  };
  const list = (v,min,max) => {
    if (!Array.isArray(v) || v.length<min || v.length>max) throw Error('Invalid list size');
    return v;
  };
  if (raw.kind) {
    return {slug:slug(raw.slug),source:slug(raw.source),title:text(raw.title),summary:text(raw.summary,240),
      assumptions:text(raw.assumptions,500),...workspace(raw,true)};
  }
  const inputs = list(raw.inputs,2,6).map(({label,value,min,max})=>{
    if (![min,max,value].every(Number.isFinite) || min>=max || value<min || value>max) throw Error('Input outside bounds');
    return {label:text(label,48),value,min,max};
  });
  const outputs = list(raw.outputs,1,5).map(({label,formula,unit,expected})=>{
    list(formula,1,50);
    const result = calculate(formula,inputs.map(i=>i.value));
    if (!Number.isFinite(expected) || Math.abs(result-expected)>Math.max(0.00001,Math.abs(result)*0.001)) throw Error('Example disagrees with formula');
    for (let bits=0;bits<2**inputs.length;bits++) calculate(formula,inputs.map((i,j)=>bits & (1<<j) ? i.max : i.min));
    return {label:text(label,48),unit:text(unit,22),formula,expected};
  });
  inputs.forEach((_,i)=>{
    if (!outputs.some(o=>o.formula.includes('abcdef'[i]))) throw Error('Unused input');
  });
  return {slug:slug(raw.slug),source:slug(raw.source),title:text(raw.title),summary:text(raw.summary,240),
    assumptions:text(raw.assumptions,500),inputs,outputs};
}

if (typeof document !== 'undefined') {
  const root = document.querySelector('[data-tool]');
  const tool = JSON.parse(root.dataset.tool);
  const fields = [...root.querySelectorAll('input')];
  const fmt = v => new Intl.NumberFormat('en-US',{maximumSignificantDigits:6}).format(v);
  let saved;
  function update() {
    const ok = fields.every(f=>f.validity.valid);
    const values = fields.map(f=>f.valueAsNumber);
    let results;
    if (ok) try { results=tool.outputs.map(o=>calculate(o.formula,values)); } catch {}
    root.querySelector('[role=status]').textContent = results ? '' : 'Check the input ranges. Division by zero is undefined.';
    root.querySelectorAll('output').forEach((out,i)=>{
      out.textContent = results ? fmt(results[i]) : '—';
      out.parentElement.querySelector('small').textContent = saved && results ? 'Saved '+fmt(saved[i])+' · Δ '+fmt(results[i]-saved[i]) : '';
    });
    root.querySelector('[data-save]').disabled=!results;
    root.dispatchEvent(new CustomEvent('estimate',{detail:results?.at(-1)}));
    return results;
  }
  root.addEventListener('input',update);
  root.querySelector('[data-save]').onclick=()=>{ saved=update();update(); };
  root.querySelector('[data-reset]').onclick=()=>{saved=null;fields.forEach(f=>f.value=f.defaultValue);update();};
  update();
}
