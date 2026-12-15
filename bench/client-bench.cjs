// node bench/client-bench.cjs <code> <seconds> <outPrefix>
const { chromium } = require('playwright');
(async () => {
  const [code, secs, out] = [process.argv[2], Number(process.argv[3] || 12), process.argv[4] || '/tmp/c'];
  const browser = await chromium.launch({ args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 }); page.on('console', (m) => { if (m.text().startsWith('PERF')) console.log(m.text()); });
  await page.goto('http://localhost:3000/');
  await page.fill('#name', 'Tester');
  await page.fill('#code-input', code);
  const early = process.env.EARLY ? await page.context().newCDPSession(page) : null;
  if (early) { await early.send('Profiler.enable'); await early.send('Profiler.start'); }
  await page.click('#join');
  await page.waitForTimeout(14000);
  await page.waitForTimeout(3000);
  if (early) { const { profile } = await early.send('Profiler.stop'); require('fs').writeFileSync(out + '-early.cpuprofile', JSON.stringify(profile)); }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.start');
  const r = await page.evaluate((secs) => new Promise((res) => {
    const times = []; let last = performance.now(); const end = last + secs * 1000;
    let msgs = 0, bytes = 0;
    const loop = () => { const now = performance.now(); times.push(now - last); last = now; if (now < end) requestAnimationFrame(loop); else res(times); };
    requestAnimationFrame(loop);
  }), secs);
  const { profile } = await cdp.send('Profiler.stop');
  require('fs').writeFileSync(out + '.cpuprofile', JSON.stringify(profile));
  await page.screenshot({ path: out + '.png' });
  r.sort((a, b) => a - b);
  const avg = r.reduce((a, b) => a + b, 0) / r.length;
  console.log(`frames ${r.length} in ${secs}s = ${(r.length / secs).toFixed(0)} fps, avg ${avg.toFixed(1)} ms, median ${r[r.length >> 1].toFixed(1)}, p95 ${r[Math.floor(r.length * 0.95)].toFixed(1)}, worst ${r[r.length - 1].toFixed(1)}`);
  await browser.close();
})();
