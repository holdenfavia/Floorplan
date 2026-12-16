import assert from 'node:assert/strict';
import { MAX_COMBINED, PATCHES, popupFor } from '../src/client/patchnotes';

const latest = PATCHES[0].id;
// ids are unique and newest first
assert.deepEqual(PATCHES.map((p) => p.id), [...PATCHES.map((p) => p.id)].sort((a, b) => b - a));
assert.equal(new Set(PATCHES.map((p) => p.id)).size, PATCHES.length);
// notes stay brief
for (const p of PATCHES) for (const n of p.notes) assert.ok(n.text.length <= 90, `too long: ${n.text}`);

// brand new player: nothing
assert.equal(popupFor(null, false).kind, 'none');
// up to date: nothing
assert.equal(popupFor(latest, true).kind, 'none');
// missed one patch: that patch, all its notes
const one = popupFor(latest - 1, true);
assert.equal(one.kind, 'one');
if (one.kind === 'one') assert.equal(one.patch.id, latest);
// away a while: ONE combined list of big changes, newest first, capped
const many = popupFor(0, true);
assert.equal(many.kind, 'combined');
if (many.kind === 'combined') {
  assert.equal(many.patches, PATCHES.length);
  assert.ok(many.notes.length <= MAX_COMBINED);
  assert.ok(many.notes.every((n) => n.big));
  assert.equal(many.notes[0], PATCHES[0].notes.find((n) => n.big));
  const total = PATCHES.reduce((s, p) => s + p.notes.length, 0);
  assert.equal(many.notes.length + many.more, total);
}
// combined list with no big notes falls back to every note
const small = [{ id: 2, date: '', title: '', notes: [{ text: 'a' }] }, { id: 1, date: '', title: '', notes: [{ text: 'b' }] }];
const c = popupFor(0, true, small);
assert.ok(c.kind === 'combined' && c.notes.length === 2);
console.log('patchnotes ok');
