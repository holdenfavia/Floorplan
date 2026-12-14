// Fake players: node bench/bots.mjs <count> <mode> <map> <size> <time> ; prints the lobby code, host starts after START_AFTER ms
import WebSocket from 'ws';
const [n, mode, map, size, time, startAfter] = [Number(process.argv[2]), process.argv[3], process.argv[4], process.argv[5], process.argv[6], Number(process.argv[7] ?? 8000)];
const URL = 'ws://localhost:3000/ws';
let code = null; const socks = [];
function bot(i, host) {
  const ws = new WebSocket(URL); socks.push(ws);
  let seq = 0, mx = 0, my = 0, a = 0, playing = false;
  ws.on('open', () => {
    if (host) ws.send(JSON.stringify({ t: 'create', name: 'Bot' + i }));
    else ws.send(JSON.stringify({ t: 'join', name: 'Bot' + i, code }));
  });
  ws.on('message', (d) => {
    const m = JSON.parse(String(d));
    if (m.t === 'lobby' && host && !code) {
      code = m.code; console.log('CODE ' + code);
      ws.send(JSON.stringify({ t: 'size', unlimited: true }));
      ws.send(JSON.stringify({ t: 'mode', mode })); ws.send(JSON.stringify({ t: 'map', pick: map }));
      ws.send(JSON.stringify({ t: 'mapsize', size })); ws.send(JSON.stringify({ t: 'time', pick: time }));
      for (let k = 1; k < n; k++) setTimeout(() => bot(k, false), 100 * k);
      setTimeout(() => ws.send(JSON.stringify({ t: 'start' })), startAfter);
    }
    if (m.t === 'started') playing = true;
  });
  setInterval(() => {
    if (!playing || ws.readyState !== 1) return;
    if (seq % 30 === 0) { mx = Math.random() * 2 - 1; my = Math.random() * 2 - 1; a = Math.random() * 6.28; }
    ws.send(JSON.stringify({ t: 'input', input: { moveX: mx, moveY: my, aimAngle: a, aimDistance: 200, fireHeld: Math.random() < 0.3, firePressed: Math.random() < 0.05, steady: false, steadyPressed: false, reloadPressed: false, swapPressed: false, interactPressed: false, interactHeld: false, grenadePressed: false, gadgetPressed: false, gadget2Pressed: false, light: true, seq: ++seq } }));
  }, 1000 / 60);
}
bot(0, true);
