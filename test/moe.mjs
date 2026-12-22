// The browser's step model must agree with the simulator it claims to show.
// Reference rows: conductor, 144 GPUs, dp 72, pp 2, 16 microbatches, FP8.
import { moeStep, GENERATIONS } from '../src/moe-model.js';

const REF = [
  ['gb300', 8, 8, 5.5702, 0.1430, 169.0], ['gb300', 8, 24, 5.5702, 3.6295, 109.9],
  ['gb300', 8, 72, 5.5702, 4.1351, 90.2], ['gb300', 72, 24, 5.5702, 0.2137, 109.9],
  ['gb300', 72, 72, 5.5702, 0.2671, 90.2], ['rubin', 8, 72, 2.8711, 2.0873, 90.2],
  ['rubin', 72, 72, 2.8711, 0.1533, 90.2],
];
let bad = 0;
const near = (what, a, b, tol) => {
  if (Math.abs(a / b - 1) > tol) { bad++; console.log(`  FAIL ${what}: ${a} vs ${b}`); }
};
for (const [chip, domain, ep, compute, expert, mem] of REF) {
  const s = moeStep({ chip, domain, ep });
  const id = `${chip}/${domain}/${ep}`;
  near(`${id} compute`, s.compute, compute, 0.005);
  near(`${id} expert`, s.expert, expert, 0.02);
  near(`${id} memory`, s.mem, mem, 0.01);
}
const [, b, r] = GENERATIONS;
near('Rubin over GB300', r.delivered / b.delivered, 1.927, 0.01);
console.log(bad ? `moe: ${bad} FAILED` : 'moe: all checks passed');
process.exit(bad ? 1 : 0);
