const p = JSON.parse(require('fs').readFileSync(process.argv[2]));
const dt = p.timeDeltas, cnt = {}; p.samples.forEach((s, i) => cnt[s] = (cnt[s] || 0) + (dt[i] || 0));
const self = {}; let tot = 0;
for (const n of p.nodes) { const k = n.callFrame.functionName + ' ' + n.callFrame.url.split('/').pop().slice(0,20) + ':' + n.callFrame.lineNumber; self[k] = (self[k] || 0) + (cnt[n.id] || 0); tot += cnt[n.id] || 0; }
Object.entries(self).sort((a, b) => b[1] - a[1]).slice(0, Number(process.argv[3] || 20)).forEach(([k, v]) => console.log((v / tot * 100).toFixed(1) + '%', k));
