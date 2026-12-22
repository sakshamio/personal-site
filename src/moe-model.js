// One training step of a DeepSeek-V3-class model on 144 GPUs, two pipeline
// stages. A port of the HPC simulator's analytic step model (conductor
// llm/stepgen.py); test/moe.mjs checks it against numbers from the Python.

export const CHIPS = {
  gb300: { name: 'GB300', fp8: 5000, eff: 1, hbm: 8, mem: 288, link: 14400, nic: 800 },
  rubin: { name: 'Vera Rubin', fp8: 17500, eff: 0.55, hbm: 22, mem: 288, link: 28800, nic: 1600 },
};

const M = {
  params: 671e9, active: 37e9, expert: 58 * 256 * 3 * 7168 * 2048,
  layers: 61, moePerStage: 29, hidden: 7168, topK: 8, seq: 4096,
};
const PP = 2, DP = 72, MICRO = 16, EFF = 0.3125, GPUS = PP * DP;
const HOP = 0.3e-6;      // seconds per ring hop

export function moeStep({ chip = 'gb300', domain = 72, ep = 72 } = {}) {
  const c = CHIPS[chip] || CHIPS.gb300;
  const tokens = DP * MICRO * M.seq;
  const flops = 6 * (M.active + 2 * M.layers * M.seq * M.hidden) * tokens;
  const heads = M.hidden / 128;
  const traffic = M.layers * tokens * (12 * M.hidden + 2 * heads * M.seq);
  const compute = (flops / (GPUS * c.fp8 * 1e12 * EFF * c.eff)
    + traffic / (GPUS * c.hbm * 1e12)) * (1 + (PP - 1) / MICRO);

  // Each token goes to eight experts, but only once per GPU that holds any.
  const act = M.seq * M.hidden;
  const copies = ep * (1 - (1 - 1 / ep) ** M.topK);
  const inside = ep <= domain;
  const bits = (inside ? c.link : c.nic) * 1e9;
  const calls = 4 * M.moePerStage * MICRO;
  const expert = calls * ((ep - 1) * (act * copies / ep) * 8 / bits + HOP * (ep - 1));

  const shard = ((M.params - M.expert) + M.expert / ep) / PP;
  const mem = (2 * shard + 12 * shard / DP + 31 * 34 * act * PP) / 1e9;
  return { compute, expert, total: compute + expert, mem, budget: c.mem, inside };
}

// Three generations on the same model. `delivered` is measured: GB200 to
// GB300 is NVIDIA's own DeepSeek-V3 tokens/s/GPU (4,896 and 6,432); GB300 to
// Rubin is the mean of MLPerf Training v6.1 at 512 and 1,024 GPUs.
const RUBIN_GAIN = (15.6 / 8.2 + 8.0 / 4.1) / 2;
export const GENERATIONS = [
  { name: 'GB200', fp8: 5, hbm: 8, watts: 1200, delivered: 1 },
  { name: 'GB300', fp8: 5, hbm: 8, watts: 1400, delivered: 6432 / 4896 },
  { name: 'Vera Rubin', fp8: 17.5, hbm: 22, watts: 2300, delivered: (6432 / 4896) * RUBIN_GAIN },
];
