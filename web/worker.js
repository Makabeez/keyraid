import { engine } from './solver.js';
let stop = false;
onmessage = async ({ data }) => {
  if (data === 'stop') { stop = true; return; }
  const run = await engine(data.wasm, data.lvl, data.Q, data.lockId); let steps = 0, last = performance.now(), pts = [];
  const loop = () => { // yields between bursts so "stop" is heard
    if (stop) return close();
    const end = performance.now() + 60; do { const r = run(); steps += r.steps; if (r.points.length) pts.push(r.points); } while (performance.now() < end);
    if (performance.now() - last > 120) { postMessage({ steps, points: pts }); steps = 0; pts = []; last = performance.now(); }
    setTimeout(loop, 0);
  }; loop();
};
