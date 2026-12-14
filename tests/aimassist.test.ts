/** Quick checks for aim assist lock-on, run with: npm test */
import { findAssist } from '../src/sim/aimassist';
import { WEAPONS, WEAPON_LIST } from '../src/sim/weapons';
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const me = { x: 0, y: 0 };
const deg = (d: number) => (d * Math.PI) / 180;
const at = (angleDeg: number, dist: number) => ({ id: 7, x: Math.cos(deg(angleDeg)) * dist, y: Math.sin(deg(angleDeg)) * dist });

{
  const r = findAssist(0, me, [at(3, 500)], WEAPONS.carbine);
  ok(r.targetId === 7 && r.angle > 0 && r.angle <= deg(3), 'carbine pulls toward an enemy 3 degrees off');
  ok(Math.abs(r.distance - 500) < 1e-6, 'reports distance to the target');
}
ok(findAssist(0, me, [at(20, 500)], WEAPONS.carbine).targetId === -1, 'no lock on an enemy 20 degrees off');
ok(findAssist(0, me, [at(3, 500)], WEAPONS.carbine, 'off').targetId === -1, 'setting Off turns it off');
ok(findAssist(0, me, [at(3, 1500)], WEAPONS.carbine).targetId === -1, 'no lock past the max range');
ok(findAssist(0, me, [at(8, 500)], WEAPONS.marksman).targetId === -1 && findAssist(0, me, [at(8, 500)], WEAPONS.shotgun).targetId === 7,
  'marksman cone is narrow, shotgun cone is wide');
{
  const m = findAssist(0, me, [at(1, 500)], WEAPONS.marksman), s = findAssist(0, me, [at(1, 500)], WEAPONS.shotgun);
  ok(m.pull > s.pull, 'marksman locks harder than shotgun');
}
{
  const r = findAssist(0, me, [{ id: 1, x: 500, y: 60 }, { id: 2, x: 500, y: 10 }], WEAPONS.smg);
  ok(r.targetId === 2, 'picks the enemy closest to the crosshair');
}
{
  // Near the cone edge the pull fades to almost nothing, so the aim never jumps.
  const w = WEAPONS.carbine, edge = w.assistConeDeg + (Math.atan2(14, 500) * 180) / Math.PI - 0.05;
  ok(findAssist(0, me, [at(edge, 500)], w).pull < 0.05, 'pull fades out at the edge of the cone');
}
ok(new Set(WEAPON_LIST.map((w) => `${w.assistConeDeg}/${w.assistStrength}`)).size >= 10, 'guns have different lock values');
