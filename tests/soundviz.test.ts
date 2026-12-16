// Sound on screen (client/soundviz.ts): shows only sounds you could hear, never yours or a teammate's.
import assert from 'node:assert/strict';
import { soundViz } from '../src/client/soundviz';
import type { SoundEvent } from '../src/sim/sound';

const ears = { x: 0, y: 0 };
const clear = () => false;
let id = 0;
const ev = (k: SoundEvent['k'], x: number, y: number, src: number, extra: Partial<SoundEvent> = {}): SoundEvent => ({ id: ++id, k, x, y, time: 0, src, ...extra });
const mates = new Set([1, 2]);

soundViz.reset();
soundViz.ingest([ev('step', 100, 0, 1), ev('shot', 300, 0, 2)], ears, (s) => mates.has(s), clear);
assert.equal(soundViz.active().length, 0, 'your own and teammates\' sounds are not shown');

soundViz.ingest([ev('step', 200, 0, 5), ev('shot', -900, 0, 6)], ears, (s) => mates.has(s), clear);
assert.equal(soundViz.active().length, 2, 'enemy footsteps and gunfire show');

// The same old events again (the server resends recent ones) don't add markers.
id -= 2;
soundViz.ingest([ev('step', 200, 0, 5), ev('shot', -900, 0, 6)], ears, (s) => mates.has(s), clear);
assert.equal(soundViz.active().length, 2, 'repeats are ignored');

// A new footstep from the same enemy moves their marker instead of adding another.
id = 100;
soundViz.ingest([ev('step', 220, 40, 5)], ears, (s) => mates.has(s), () => true);
const steps = soundViz.active().filter((h) => h.group === 'step');
assert.equal(steps.length, 1);
assert.equal(steps[0].x, 220);
assert.equal(steps[0].muffled, true, 'behind a wall is marked');

// Closer sounds are louder.
soundViz.reset();
soundViz.ingest([ev('step', 50, 0, 7), ev('step', 500, 0, 8)], ears, () => false, clear);
const [near, far] = soundViz.active();
assert.ok(near.loud > far.loud);

console.log('soundviz tests passed');
