import type { Player } from '../sim/game';
import { LESSONS } from '../sim/lessons';
import type { InstructorView } from '../sim/training';
import { drawPlayerArt } from './art';
import { key, type Action } from './keybinds';
import type { View } from './render';

/**
 * The training range instructor: a drill instructor standing by the shoot house who teaches room
 * clearing. Walk up and press E for the next lesson; the lesson shows in a panel with a diagram.
 */

type Ctx = CanvasRenderingContext2D;

const TALK_RANGE = 80; // close enough to press E (matches the server)
const SHOW_RANGE = 230; // the lesson panel stays up while you're this close
const BLUE = '#4d8cff', BLUE2 = '#9cc0ff', RED = '#ff5a4a', AMBER = '#ffc04a', GREEN = '#3cff8a', WALL = '#d7c7a6';

/** The instructor in the world, turning to face you, with a name tag over him. */
export function drawInstructor(ctx: Ctx, ins: InstructorView, viewer: Player, now: number): void {
  const d = Math.hypot(viewer.x - ins.x, viewer.y - ins.y);
  const aim = d < 400 ? Math.atan2(viewer.y - ins.y, viewer.x - ins.x) : Math.PI / 2;
  const body: Player = {
    ...viewer, id: -900, x: ins.x, y: ins.y, aim, recoil: 0, alive: true, bot: undefined, team: 0,
    crouch: false, shots: 0, reloadLeft: 0, equipLeft: 0, name: 'Instructor',
  } as Player;
  drawPlayerArt(ctx, body, 'pistol', now);
  // A drill instructor's campaign hat: wide brim, pinched crown.
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.arc(ins.x + 2, ins.y + 2, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7a6440';
  ctx.beginPath(); ctx.arc(ins.x, ins.y, 9, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#4e3f26';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#8d7650';
  ctx.beginPath(); ctx.arc(ins.x, ins.y, 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(40,30,15,0.6)';
  ctx.beginPath();
  ctx.moveTo(ins.x - 4, ins.y); ctx.lineTo(ins.x + 4, ins.y);
  ctx.moveTo(ins.x, ins.y - 4); ctx.lineTo(ins.x, ins.y + 4);
  ctx.stroke();
  // Name tag.
  const near = d <= TALK_RANGE;
  ctx.font = '700 13px system-ui, sans-serif';
  const title = 'Instructor';
  const sub = near ? `Press ${key('interact')}` : ins.lesson < 0 ? 'room clearing lessons' : `lesson ${ins.lesson + 1} of ${LESSONS.length}`;
  const w = Math.max(ctx.measureText(title).width, 120) + 20;
  const x = ins.x - w / 2, y = ins.y - 62;
  ctx.fillStyle = near ? 'rgba(60,45,15,0.92)' : 'rgba(10,12,14,0.78)';
  ctx.beginPath(); ctx.roundRect(x, y, w, 38, 6); ctx.fill();
  ctx.strokeStyle = near ? AMBER : 'rgba(255,192,74,0.4)';
  ctx.lineWidth = near ? 2 : 1;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff';
  ctx.fillText(title, ins.x, y + 13);
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillStyle = AMBER;
  ctx.fillText(sub, ins.x, y + 28);
  ctx.restore();
}

/** Swaps {action} in lesson text for the player's key, e.g. {crouch} -> C. */
function withKeys(text: string): string {
  return text.replace(/\{(\w+)\}/g, (_, a: string) => key(a as Action));
}

function wrap(ctx: Ctx, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** The lesson card on the right of the screen while you stand with the instructor. */
export function drawLessonPanel(ctx: Ctx, ins: InstructorView, viewer: Player, v: View): void {
  if (ins.lesson < 0 || Math.hypot(viewer.x - ins.x, viewer.y - ins.y) > SHOW_RANGE) return;
  const lesson = LESSONS[ins.lesson];
  const s = Math.min(1, Math.max(0.6, (v.w - 300) / 700));
  const W = 360, pad = 16;
  ctx.save();
  ctx.font = '500 13.5px system-ui, sans-serif';
  const lines = wrap(ctx, withKeys(lesson.text), W - pad * 2);
  const diagramH = 150;
  const H = pad + 18 + 26 + diagramH + 10 + lines.length * 19 + 12 + 18 + pad;
  ctx.translate(v.x + v.w - W * s - 14, v.y + Math.max(90, (v.h - H * s) / 2 - 20));
  ctx.scale(s, s);
  ctx.fillStyle = 'rgba(12,14,18,0.88)';
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(255,192,74,0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = AMBER;
  ctx.font = '700 11px system-ui, sans-serif';
  ctx.fillText(`INSTRUCTOR  ·  LESSON ${ins.lesson + 1} OF ${LESSONS.length}`, pad, pad);
  ctx.fillStyle = '#fff';
  ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillText(lesson.title, pad, pad + 18);
  // Diagram on a dark board.
  const dy = pad + 18 + 30;
  ctx.fillStyle = '#1d2228';
  ctx.beginPath(); ctx.roundRect(pad, dy, W - pad * 2, diagramH, 6); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.rect(pad, dy, W - pad * 2, diagramH); ctx.clip();
  // Diagrams are drawn on a 220 x 130 board.
  const ds = Math.min((W - pad * 2) / 220, diagramH / 130);
  ctx.translate(pad + (W - pad * 2 - 220 * ds) / 2, dy + (diagramH - 130 * ds) / 2);
  ctx.scale(ds, ds);
  DIAGRAMS[lesson.id]?.(ctx);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = '500 13.5px system-ui, sans-serif';
  lines.forEach((l, i) => ctx.fillText(l, pad, dy + diagramH + 10 + i * 19));
  ctx.fillStyle = AMBER;
  ctx.font = '700 12px system-ui, sans-serif';
  const next = ins.lesson + 1 < LESSONS.length ? 'next lesson' : 'start over';
  const near = Math.hypot(viewer.x - ins.x, viewer.y - ins.y) <= TALK_RANGE;
  ctx.fillText(near ? `${key('interact')}: ${next}` : `Walk up to the instructor and press ${key('interact')}: ${next}`, pad, H - pad - 14);
  ctx.restore();
}

// ---------------------------------------------------------------- diagrams

type Pt = [number, number];
type Gap = [Pt, Pt];

/** A room outline with gaps (doors) in it. gaps are pairs of points on the outline. */
function room(ctx: Ctx, x: number, y: number, w: number, h: number, gaps: Gap[] = []): void {
  ctx.save();
  ctx.strokeStyle = WALL;
  ctx.lineWidth = 3;
  ctx.lineCap = 'square';
  ctx.strokeRect(x, y, w, h);
  // Cut the doors out by painting the board colour over them.
  ctx.strokeStyle = '#1d2228';
  ctx.lineWidth = 5;
  ctx.lineCap = 'butt';
  for (const [a, b] of gaps) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  ctx.restore();
}

function wallLine(ctx: Ctx, pts: Pt[]): void {
  ctx.save();
  ctx.strokeStyle = WALL;
  ctx.lineWidth = 3;
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.restore();
}

/** A person: a dot with a short line the way they're aiming. */
function dot(ctx: Ctx, x: number, y: number, color: string, aim?: number, label?: string): void {
  ctx.save();
  if (aim !== undefined) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(aim) * 11, y + Math.sin(aim) * 11); ctx.stroke();
  }
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (label) text(ctx, x, y + 12, label, color, 8);
  ctx.restore();
}

function arrow(ctx: Ctx, pts: Pt[], color: string, dashed = false): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.lineJoin = 'round';
  if (dashed) ctx.setLineDash([4, 3]);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.setLineDash([]);
  const [x1, y1] = pts[pts.length - 1], [x0, y0] = pts[pts.length - 2];
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.beginPath();
  ctx.moveTo(x1 + Math.cos(a) * 2, y1 + Math.sin(a) * 2);
  ctx.lineTo(x1 - Math.cos(a - 0.5) * 7, y1 - Math.sin(a - 0.5) * 7);
  ctx.lineTo(x1 - Math.cos(a + 0.5) * 7, y1 - Math.sin(a + 0.5) * 7);
  ctx.fill();
  ctx.restore();
}

/** A vision or fire cone from (x, y) between two angles. */
function cone(ctx: Ctx, x: number, y: number, a0: number, a1: number, r: number, color: string): void {
  ctx.save();
  ctx.fillStyle = color;
  // Always the short way round between the two angles.
  let d = a1 - a0;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r, a0, a0 + d, d < 0); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** The cone a person at p sees through a doorway between a and b. */
function throughDoor(ctx: Ctx, p: Pt, a: Pt, b: Pt, color: string): void {
  const aa = Math.atan2(a[1] - p[1], a[0] - p[0]), ab = Math.atan2(b[1] - p[1], b[0] - p[0]);
  cone(ctx, p[0], p[1], Math.min(aa, ab), Math.max(aa, ab), 220, color);
}

function text(ctx: Ctx, x: number, y: number, t: string, color = 'rgba(255,255,255,0.8)', size = 9): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `700 ${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t, x, y);
  ctx.restore();
}

function cross(ctx: Ctx, x: number, y: number, color = RED): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
  ctx.restore();
}

function tick(ctx: Ctx, x: number, y: number, color = GREEN): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x - 2, y + 5); ctx.lineTo(x + 7, y - 6); ctx.stroke();
  ctx.restore();
}

function corner(ctx: Ctx, x: number, y: number): void {
  ctx.save();
  ctx.strokeStyle = AMBER;
  ctx.fillStyle = 'rgba(255,192,74,0.18)';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.restore();
}

// The standard room most diagrams use: 160 x 80, door in the middle of the bottom wall.
const R = { x: 30, y: 10, w: 160, h: 80 };
const DOOR: Gap = [[96, 90], [124, 90]];
const stdRoom = (ctx: Ctx) => room(ctx, R.x, R.y, R.w, R.h, [DOOR]);

const DIAGRAMS: Record<string, (ctx: Ctx) => void> = {
  stack(ctx) {
    stdRoom(ctx);
    dot(ctx, 84, 102, BLUE, -0.4, 'you');
    dot(ctx, 56, 104, BLUE2, -0.3, 'partner');
    dot(ctx, 110, 112, 'rgba(255,90,74,0.4)');
    cross(ctx, 110, 112);
    text(ctx, 150, 112, 'not in front', RED);
    text(ctx, 110, 50, 'ROOM', 'rgba(255,255,255,0.3)', 12);
  },
  pie(ctx) {
    stdRoom(ctx);
    const steps: Pt[] = [[70, 116], [95, 124], [125, 124], [150, 116]];
    steps.forEach((p, i) => throughDoor(ctx, p, DOOR[0][0] < p[0] ? DOOR[0] : DOOR[1], DOOR[0][0] < p[0] ? DOOR[1] : DOOR[0], `rgba(77,140,255,${0.12 + i * 0.04})`));
    steps.forEach((p, i) => dot(ctx, p[0], p[1], i === steps.length - 1 ? BLUE : 'rgba(77,140,255,0.45)', Math.atan2(90 - p[1], 110 - p[0])));
    arrow(ctx, [[66, 122], [100, 130], [140, 128], [158, 120]], BLUE2, true);
    text(ctx, 42, 112, 'step by step', BLUE2, 8);
  },
  funnel(ctx) {
    stdRoom(ctx);
    for (const [x, y] of [[50, 30], [110, 22], [170, 34]] as Pt[]) {
      cone(ctx, x, y, Math.atan2(90 - y, 104 - x), Math.atan2(90 - y, 116 - x), 220, 'rgba(255,90,74,0.16)');
      dot(ctx, x, y, RED, Math.atan2(90 - y, 110 - x));
    }
    ctx.fillStyle = 'rgba(255,90,74,0.35)';
    ctx.fillRect(96, 84, 28, 12);
    arrow(ctx, [[86, 120], [108, 98], [116, 80], [160, 76]], BLUE);
    text(ctx, 110, 120, "don't stop here", RED, 8);
  },
  corners(ctx) {
    stdRoom(ctx);
    throughDoor(ctx, [110, 124], DOOR[1], DOOR[0], 'rgba(77,140,255,0.15)');
    dot(ctx, 110, 124, BLUE, -Math.PI / 2);
    corner(ctx, 42, 78); corner(ctx, 178, 78);
    text(ctx, 42, 60, 'hard', AMBER); text(ctx, 178, 60, 'hard', AMBER);
    text(ctx, 110, 40, 'seen from outside', BLUE2, 8);
  },
  entries(ctx) {
    room(ctx, 8, 14, 96, 76, [[[42, 90], [70, 90]]]);
    arrow(ctx, [[48, 112], [58, 90], [90, 70]], BLUE);
    arrow(ctx, [[64, 112], [54, 90], [22, 70]], BLUE2);
    text(ctx, 56, 122, 'crisscross', '#fff', 8);
    room(ctx, 116, 14, 96, 76, [[[176, 90], [204, 90]]]);
    arrow(ctx, [[176, 110], [178, 96], [190, 82], [200, 74], [196, 50]], BLUE);
    dot(ctx, 162, 108, BLUE2);
    text(ctx, 164, 122, 'buttonhook', '#fff', 8);
    text(ctx, 56, 8, 'center-fed', 'rgba(255,255,255,0.5)', 8);
    text(ctx, 164, 8, 'corner-fed', 'rgba(255,255,255,0.5)', 8);
  },
  pod(ctx) {
    stdRoom(ctx);
    arrow(ctx, [[104, 112], [106, 82], [70, 80], [52, 70]], BLUE);
    arrow(ctx, [[116, 116], [114, 82], [150, 80], [168, 70]], BLUE2);
    dot(ctx, 52, 70, BLUE, -0.4); dot(ctx, 168, 70, BLUE2, Math.PI + 0.4);
    text(ctx, 52, 56, '1st', BLUE); text(ctx, 168, 56, '2nd', BLUE2);
    text(ctx, 110, 30, 'keep moving to your spot', 'rgba(255,255,255,0.6)', 8);
  },
  sectors(ctx) {
    ctx.save(); ctx.beginPath(); ctx.rect(R.x, R.y, R.w, R.h); ctx.clip();
    cone(ctx, 46, 76, -Math.PI / 2 - 0.1, -0.35, 140, 'rgba(77,140,255,0.2)');
    cone(ctx, 174, 76, Math.PI + 0.35, Math.PI * 1.5 + 0.1, 140, 'rgba(156,192,255,0.2)');
    ctx.restore();
    stdRoom(ctx);
    dot(ctx, 46, 76, BLUE, -0.9); dot(ctx, 174, 76, BLUE2, Math.PI + 0.9);
    ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(110, 12); ctx.lineTo(110, 88); ctx.stroke(); ctx.restore();
    text(ctx, 70, 24, 'yours', BLUE); text(ctx, 150, 24, 'theirs', BLUE2);
  },
  standoff(ctx) {
    // The same corner twice: hugging it (they see your gun first) and standing back (you see them first).
    for (const [ox, good] of [[0, false], [110, true]] as [number, boolean][]) {
      const cx = ox + 62, cy = 40; // the corner's edge
      wallLine(ctx, [[cx, cy], [cx, 118]]);
      const enemy: Pt = [ox + 86, 10];
      const p: Pt = good ? [ox + 26, 84] : [ox + 54, 50];
      // What you can see past the corner: everything to the right of the line from you over the edge.
      const edge = Math.atan2(cy - p[1], cx - p[0]);
      cone(ctx, p[0], p[1], edge - 0.5, edge, good ? 130 : 60, 'rgba(77,140,255,0.2)');
      if (!good) {
        ctx.save(); ctx.strokeStyle = RED; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(enemy[0], enemy[1]); ctx.lineTo(p[0] + 8, p[1] - 6); ctx.stroke(); ctx.restore();
      }
      dot(ctx, enemy[0], enemy[1], RED, Math.atan2(p[1] - enemy[1], p[0] - enemy[0]));
      dot(ctx, p[0], p[1], BLUE, edge - 0.3);
      if (good) tick(ctx, ox + 92, 92); else cross(ctx, ox + 92, 92);
      text(ctx, ox + 40, 124, good ? 'stand back: you see them first' : 'hugging: they see you first', good ? GREEN : RED, 7);
    }
  },
  utility(ctx) {
    stdRoom(ctx);
    ctx.save();
    ctx.strokeStyle = AMBER;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(80, 108); ctx.quadraticCurveTo(100, 40, 130, 46); ctx.stroke();
    ctx.restore();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      arrow(ctx, [[130 + Math.cos(a) * 6, 46 + Math.sin(a) * 6], [130 + Math.cos(a) * 14, 46 + Math.sin(a) * 14]], AMBER);
    }
    text(ctx, 130, 46, '!', '#fff', 10);
    dot(ctx, 80, 108, BLUE, -1.2, 'throw, then go');
    dot(ctx, 64, 108, BLUE2, -0.5);
    dot(ctx, 60, 40, 'rgba(255,90,74,0.6)'); dot(ctx, 170, 30, 'rgba(255,90,74,0.6)');
  },
  flow(ctx) {
    // A hallway with rooms off it: one holds the hallway, the other clears.
    wallLine(ctx, [[10, 60], [40, 60]]); wallLine(ctx, [[64, 60], [120, 60]]); wallLine(ctx, [[144, 60], [210, 60]]);
    wallLine(ctx, [[10, 96], [210, 96]]);
    wallLine(ctx, [[10, 10], [10, 60]]); wallLine(ctx, [[90, 10], [90, 60]]); wallLine(ctx, [[210, 10], [210, 60]]);
    tick(ctx, 50, 32);
    cone(ctx, 40, 80, -0.18, 0.18, 180, 'rgba(156,192,255,0.18)');
    dot(ctx, 40, 80, BLUE2, 0, 'holds hall');
    arrow(ctx, [[110, 84], [132, 70], [150, 40]], BLUE);
    dot(ctx, 104, 86, BLUE);
    text(ctx, 50, 20, 'cleared', GREEN, 8);
    text(ctx, 168, 20, 'next', 'rgba(255,255,255,0.6)', 8);
  },
  smooth(ctx) {
    ctx.fillStyle = '#8a6238';
    ctx.fillRect(70, 56, 16, 40);
    ctx.save(); ctx.strokeStyle = BLUE; ctx.setLineDash([3, 2]); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(58, 76, 9, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    cone(ctx, 58, 76, -0.08, 0.08, 150, 'rgba(77,140,255,0.25)');
    dot(ctx, 58, 76, BLUE, 0);
    text(ctx, 58, 104, 'crouched, steady', BLUE2, 8);
    text(ctx, 78, 46, 'low cover', 'rgba(255,255,255,0.6)', 8);
    dot(ctx, 190, 70, RED, Math.PI);
  },
  practice(ctx) {
    // The shoot house plan, with a target in each room's hard corner.
    const s = 0.2, ox = 16, oy = 7;
    const P = (x: number, y: number): Pt => [ox + x * s, oy + y * s];
    const L = (pts: [number, number][]) => wallLine(ctx, pts.map(([x, y]) => P(x, y)));
    L([[0, 0], [800, 0], [800, 260]]); L([[800, 340], [800, 580], [0, 580], [0, 0]]);
    L([[0, 240], [110, 240]]); L([[190, 240], [462, 240]]); L([[542, 240], [640, 240]]); L([[720, 240], [800, 240]]);
    L([[0, 360], [20, 360]]); L([[100, 360], [560, 360]]); L([[640, 360], [800, 360]]);
    L([[300, 0], [300, 240]]); L([[560, 0], [560, 240]]); L([[400, 360], [400, 580]]);
    for (const [x, y] of [[34, 206], [334, 206], [766, 206], [366, 394], [434, 394]]) { const [px, py] = P(x, y); dot(ctx, px, py, AMBER); }
    const [ex, ey] = P(800, 300);
    arrow(ctx, [[ex + 20, ey], [ex + 4, ey]], BLUE);
    text(ctx, ex + 12, ey - 10, 'you', BLUE, 8);
  },
};
