/** DOF cost A/B: shipped half-res source vs full-res vs no DOF, in one session.
 *
 * Start Vite on 127.0.0.1:5173 (plain http is a secure context) and an isolated Chrome with
 * `--remote-debugging-port=9223 --enable-unsafe-webgpu --user-data-dir=<temp>` first.
 *
 * node scripts/dof-cost-probe.mjs [Vite origin] [debugging origin]
 *
 * Two passes per variant, because they answer different questions:
 *  - `burst`: frozen scene, 60 steps submitted back to back and awaited once at the end, so the
 *    queue depth hides CPU submission and the wall time per frame is the GPU-bound cost.
 *  - `live`: the real animation loop for 12 s; rAF deltas are what the player feels.
 * Timestamp queries are reported too but are NOT trusted for totals: enabling them after the
 * pipelines were built only covers the passes that already carry queries.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
const origin = process.argv[2] ?? 'http://127.0.0.1:5173';
const cdp = process.argv[3] ?? 'http://127.0.0.1:9223';
const root = 'artifacts/dof-cost-' + new Date().toISOString().replace(/[:.]/g, '-');
mkdirSync(root, { recursive: true });
const target = await (await fetch(cdp + '/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
let serial = 0;
const pending = new Map(), errors = [];
ws.onmessage = ({ data }) => {
  const m = JSON.parse(data);
  if (m.id) {
    const p = pending.get(m.id);
    if (!p) return;
    clearTimeout(p.timer); pending.delete(m.id);
    m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result);
  } else if (m.method === 'Runtime.exceptionThrown' ||
      (m.method === 'Log.entryAdded' && m.params.entry.level === 'error' &&
        !m.params.entry.url?.endsWith('/favicon.ico')) ||
      (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error')) errors.push(m);
};
function send(method, params = {}) {
  const id = ++serial;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timeout: ${method}`)); }, 180000);
    pending.set(id, { resolve, reject, timer }); ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function openScene(query) {
  await send('Page.navigate', { url: origin + '/?' + query });
  for (let i = 0; i < 120; i++) {
    await sleep(500);
    if (await evaluate('Boolean(window.__porco?.qa)').catch(() => false)) return;
    const status = await evaluate("document.querySelector('#boot-status')?.textContent").catch(() => '');
    if (status?.includes('unavailable')) throw new Error(status);
  }
  throw new Error('Scene boot timeout');
}
function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (q) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * q) - 1))];
  return {
    count: sorted.length,
    mean: +(sorted.reduce((s, x) => s + x, 0) / sorted.length).toFixed(2),
    p50: +pick(0.5).toFixed(2), p95: +pick(0.95).toFixed(2), p99: +pick(0.99).toFixed(2),
    max: +sorted.at(-1).toFixed(2),
    over50: sorted.filter((x) => x > 50).length,
  };
}

const reports = [];
function save() { writeFileSync(root + '/report.json', JSON.stringify({ origin, reports, errors }, null, 2)); }

// One fixed scene for every variant: archipelago, baked trees, still sun, fixed camera.
const frozen = 'land=archipelago&treelook=baked&tod=12&todspeed=0&qa=frozen&pos=40,120,120';
const live = 'land=archipelago&treelook=baked&tod=12&todspeed=0';
const variants = [
  { name: 'no-dof',       flags: 'dof=0' },
  { name: 'half-res 0.5', flags: 'dof=1' },
  { name: 'full-res 1.0', flags: 'dof=1&dofscale=1' },
];

try {
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 570, height: 800, deviceScaleFactor: 1.5, mobile: false });

  for (const variant of variants) {
    // ---- burst: GPU-bound cost per submitted frame ----
    await openScene(frozen + '&' + variant.flags);
    await sleep(3500);
    const burst = await evaluate(`(async () => {
      const a = __porco, backend = a.renderer.backend;
      backend.trackTimestamp = backend.device.features.has('timestamp-query');
      const canvas = a.renderer.domElement;
      for (let i = 0; i < 12; i++) a.qa.step(1, 1 / 60);
      await backend.device.queue.onSubmittedWorkDone();
      const t0 = performance.now();
      for (let i = 0; i < 60; i++) a.qa.step(1, 1 / 60);
      await backend.device.queue.onSubmittedWorkDone();
      const ms = (performance.now() - t0) / 60;
      const pass = await a.renderer.resolveTimestampsAsync('render');
      return { msPerFrame: ms, passMs: pass, dof: a.post?.fx?.dof ?? null,
        size: [canvas.width, canvas.height],
        gpu: [backend.device.adapterInfo?.vendor, backend.device.adapterInfo?.architecture] };
    })()`);
    reports.push({ name: variant.name, mode: 'burst', flags: variant.flags, ...burst });
    save();
    console.log('burst', variant.name.padEnd(14), 'ms/frame', burst.msPerFrame.toFixed(2),
      'renderPass', burst.passMs?.toFixed?.(2) ?? 'n/a', 'dof', burst.dof, 'size', burst.size.join('x'));

    // ---- live: the animation loop the player actually sees ----
    await openScene(live + '&' + variant.flags);
    await sleep(3500);
    const frame = await evaluate(`(async () => {
      const a = __porco;
      const t0 = performance.now();
      let last = t0;
      const dts = new Array(900).fill(0);
      let n = 0;
      await new Promise((done) => {
        const tick = () => {
          const now = performance.now();
          if (n < dts.length) dts[n++] = now - last;
          last = now;
          if (now - t0 < 12000) requestAnimationFrame(tick); else done();
        };
        requestAnimationFrame(tick);
      });
      const stats = a.qa.frameStats?.();
      return { dts: dts.slice(1, n), frameStats: stats, dof: a.post?.fx?.dof ?? null };
    })()`);
    const dt = summarize(frame.dts);
    reports.push({ name: variant.name, mode: 'live', flags: variant.flags,
      fps: +(1000 / dt.mean).toFixed(1), dt, frameStats: frame.frameStats, dof: frame.dof });
    save();
    console.log('live ', variant.name.padEnd(14), 'fps', (1000 / dt.mean).toFixed(1),
      'dtP95', dt.p95, 'p99', dt.p99, '>50ms', dt.over50,
      'engine', frame.frameStats ? JSON.stringify(frame.frameStats) : 'n/a');
  }
} finally {
  save();
  ws.close();
  await fetch(cdp + '/json/close/' + target.id).catch(() => {});
}
