// inclusive time of functions + which top-level paths lead to a target fn
const p = JSON.parse(require('fs').readFileSync(process.argv[2])); const target = process.argv[3];
const dt = p.timeDeltas, cnt = {}; p.samples.forEach((s, i) => cnt[s] = (cnt[s] || 0) + (dt[i] || 0));
const byId = {}; p.nodes.forEach(n => byId[n.id] = n); const parent = {};
p.nodes.forEach(n => (n.children || []).forEach(c => parent[c] = n.id));
let tot = 0; const paths = {}; const incl = {};
for (const n of p.nodes) { const c = cnt[n.id] || 0; tot += c; if (!c) continue;
  const chain = []; let id = n.id; while (id !== undefined) { chain.push(byId[id].callFrame.functionName || '?'); id = parent[id]; }
  new Set(chain).forEach(f => incl[f] = (incl[f] || 0) + c);
  const i = chain.indexOf(target); if (i >= 0) { const key = chain.slice(i, i + 6).join(' < '); paths[key] = (paths[key] || 0) + c; } }
console.log('inclusive:'); Object.entries(incl).sort((a,b)=>b[1]-a[1]).slice(0,30).forEach(([k,v])=>console.log('  '+(v/tot*100).toFixed(1)+'% '+k));
console.log('paths via '+target+':'); Object.entries(paths).sort((a,b)=>b[1]-a[1]).slice(0,10).forEach(([k,v])=>console.log('  '+(v/tot*100).toFixed(1)+'% '+k));
