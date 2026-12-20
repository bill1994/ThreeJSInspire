// Only the optional flight-frame probe remains here: every art-direction
// comparison nav (tree look, tree LOD, grass look, single-island passes) retired
// when the latest visuals became the sole shipped scene.

export function mountFlightFrameProbe(frame: HTMLElement) {
  const panel = document.createElement('details');
  panel.style.cssText = 'position:absolute;top:8px;left:8px;max-width:85%;z-index:11;background:#253033ed;color:#fff6dc;border-radius:6px;padding:6px 9px;font:13px/1.5 system-ui';
  const summary = document.createElement('summary');
  summary.textContent = '首分钟采样中';
  const log = document.createElement('div');
  log.style.cssText = 'max-height:24vh;overflow:auto;white-space:pre-line;font-variant-numeric:tabular-nums';
  panel.append(summary,log);
  frame.append(panel);
  const events: string[] = [];
  let previous = NaN, previousZ = 0, elapsed = 0, worst = 0, nextLabel = 0;
  function refreshLog() {
    log.textContent = events.length ? events.join('\n') : '尚无超过 50 ms 的帧';
  }
  panel.addEventListener('toggle', () => { if (panel.open) refreshLog(); });
  document.addEventListener('visibilitychange', () => { previous = NaN; });
  return (now: number, z: number) => {
    if (document.hidden || elapsed >= 60000) return;
    if (Number.isFinite(previous)) {
      const dt = now - previous;
      if (Math.round(dt * 10) > 500) {
        events.push(`${(elapsed / 1000).toFixed(1)} 秒 · z ${Math.round(previousZ)} 米 · ${dt.toFixed(1)} ms`);
        if (panel.open) refreshLog();
      }
      worst = Math.max(worst,dt);
      elapsed += dt;
    }
    previous = now;
    previousZ = z;
    if (elapsed >= nextLabel || elapsed >= 60000) {
      summary.textContent = `${Math.min(60,Math.floor(elapsed/1000))}/60 秒 · 长帧 ${events.length} · 最长 ${Math.round(worst)} ms`;
      nextLabel = elapsed + 1000;
    }
  };
}
