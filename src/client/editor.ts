import {
  blankMap, buildMap, cloneMap, decodeMap, DOOR_CELLS, doorRect, encodeMap, FLOORS, mapProblem, onBorder, OUTDOORS, Paint,
  paintBorder, PROPS, propCells, propRect, SIZES, STYLES, type CustomMap, type CustomProp,
} from '../sim/custommap';
import { newDoor } from '../sim/game';
import { allReachable } from '../sim/genkit';
import { objectiveRooms, type MapDef, type RoomType } from '../sim/map';
import type { Rect } from '../sim/types';
import { drawDoorArt, drawMapArt } from './art';

/**
 * The map editor: draw your own building on a grid, then share it as a code or play it in a lobby.
 *
 * Everything is drawn in grid cells (16 px, one wall thick). Left drag draws with the picked tool, right drag
 * erases, the mouse wheel zooms, and Space + drag (or the middle button, or two fingers) moves around.
 * Maps are saved in this browser (localStorage "floorplan-maps"), and the map you're working on is kept
 * between visits ("floorplan-editor-draft").
 */

type Tool = 'wall' | 'thin' | 'window' | 'room' | 'floor' | 'door' | 'low' | 'tall' | 'prop' | 'blue' | 'orange' | 'erase';

const TOOLS: { id: Tool; name: string; key: string; tip: string }[] = [
  { id: 'room', name: 'Room', key: '1', tip: 'Drag a box: a floor with thin walls round it. The quickest way to lay out a building.' },
  { id: 'wall', name: 'Wall', key: '2', tip: 'Drag a line. Outside wall: stops people, bullets and sight. Only a shaped charge blows through it.' },
  { id: 'thin', name: 'Thin wall', key: '3', tip: 'Drag a line. An inside wall: a breaching charge can blow a hole through it.' },
  { id: 'window', name: 'Window', key: '4', tip: 'Drag a line over a wall. You can see and shoot through glass, but not walk through it.' },
  { id: 'door', name: 'Door', key: '5', tip: 'Click on a wall to put a door in it. Click a door to switch it between starting open and shut. R turns it.' },
  { id: 'low', name: 'Low cover', key: '6', tip: 'Drag a box. Waist high: crouch behind it, see and shoot over it.' },
  { id: 'tall', name: 'Tall cover', key: '7', tip: 'Drag a box. Head-high wooden crates: stop bullets and sight until they\'re shot apart.' },
  { id: 'prop', name: 'Furniture', key: '8', tip: 'Pick a piece on the right, then click to place it. R turns it.' },
  { id: 'floor', name: 'Floor', key: '9', tip: 'Drag a box to paint a floor without walls (a hallway, a rug, a yard).' },
  { id: 'blue', name: 'Blue spawn', key: 'B', tip: 'Click where Blue starts.' },
  { id: 'orange', name: 'Orange spawn', key: 'O', tip: 'Click where Orange starts.' },
  { id: 'erase', name: 'Eraser', key: 'E', tip: 'Drag over anything to remove it. Click inside a room to remove its floor. Right drag erases with any tool.' },
];

/** A map you've saved in this browser. */
export interface SavedMap { id: string; name: string; code: string; updated: number }
const SAVED_KEY = 'floorplan-maps';
const DRAFT_KEY = 'floorplan-editor-draft';

export function savedMaps(): SavedMap[] {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((m) => m && typeof m.code === 'string') : [];
  } catch { return []; }
}
function writeSaved(list: SavedMap[]): void {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch { /* private mode */ }
}
/** Adds a map someone shared (e.g. from a lobby) to your saved maps. */
export function saveSharedMap(name: string, code: string): void {
  const list = savedMaps();
  if (list.some((m) => m.code === code)) return;
  list.unshift({ id: `m${Date.now().toString(36)}`, name, code, updated: Date.now() });
  writeSaved(list);
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const button = (text: string, cls = 'quiet', title = ''): HTMLButtonElement => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  return b;
};

/** Soft colours for room floors in the editor, by floor type. */
const FLOOR_TINT: Partial<Record<RoomType, string>> = {
  living: '#c9a56b', bedroom: '#b98fb0', kitchen: '#8fb8b0', bathroom: '#86aed6', study: '#a89878', hallway: '#b0ab9e',
  lobby: '#d6c9a0', office: '#9aa7c4', meeting: '#7f9bd0', cubicles: '#8fa6b8', breakroom: '#a7c49a', vault: '#8c8f96',
  warehouse: '#9c9c94', concrete: '#a3a39b', stairwell: '#b8a890', catwalk: '#8a96a0', courtyard: '#d1b98a', storeroom: '#b39d7c', rug: '#c27d6a',
};
const FLOOR_NAME = Object.fromEntries(FLOORS.map((f) => [f.id, f.name])) as Record<RoomType, string>;

export class MapEditor {
  readonly root: HTMLElement;
  /** Called when you press Play: the share code of the map to play. */
  onPlay: (code: string, name: string) => void = () => {};
  onClose: () => void = () => {};

  private map: CustomMap;
  private savedId: string | null = null;
  private undoStack: CustomMap[] = [];
  private redoStack: CustomMap[] = [];
  private tool: Tool = 'room';
  private floor: RoomType = 'living';
  private prop = 0;
  private turned = false;
  private doorVertical = false;
  private doorOpen = false;
  private mirror = false;
  private preview = false;
  private previewMap: MapDef | null = null;

  // View: cell (0, 0) is drawn at (ox, oy) on the canvas; one cell is `zoom` CSS pixels.
  private zoom = 8;
  private ox = 0;
  private oy = 0;
  private hover: { x: number; y: number } | null = null; // in cells (fractional)
  private drag: { x: number; y: number; erase: boolean } | null = null; // where a drag started, in whole cells
  private pan: { sx: number; sy: number; ox: number; oy: number } | null = null;
  private spaceHeld = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; zoom: number; cx: number; cy: number; ox: number; oy: number } | null = null;
  private colors: Record<string, string> = {};

  private canvas = el('canvas', 'ed-canvas');
  private ctx = this.canvas.getContext('2d')!;
  private nameInput = el('input', 'ed-name');
  private toolButtons = new Map<Tool, HTMLButtonElement>();
  private options = el('div', 'ed-options');
  private checks = el('ul', 'ed-checks');
  private status = el('p', 'ed-status');
  private dialog = el('div', 'ed-dialog');
  private undoButton = button('Undo', 'quiet', 'Ctrl+Z');
  private redoButton = button('Redo', 'quiet', 'Ctrl+Shift+Z');
  private mirrorButton = button('Mirror: off', 'quiet', 'Everything you draw is copied to the opposite corner, so both teams get the same map.');
  private previewButton = button('Preview', 'quiet', 'See the map the way it looks in the game.');
  private raf = 0;
  private dirty = true;

  constructor() {
    this.root = el('div', 'screen ed');
    this.root.id = 'editor';
    this.root.hidden = true;
    this.map = this.loadDraft() ?? blankMap();
    this.buildUi();
    this.bindInput();
  }

  // --- Opening and closing ----------------------------------------------------------------

  open(): void {
    this.root.hidden = false;
    this.readColors();
    requestAnimationFrame(() => { this.resize(); this.fit(); this.refresh(); });
    window.addEventListener('resize', this.onResize);
    const loop = () => { if (this.dirty) { this.dirty = false; this.draw(); } this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
    this.canvas.focus({ preventScroll: true });
  }

  close(): void {
    this.root.hidden = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.saveDraft();
    this.onClose();
  }

  private onResize = () => { this.resize(); this.dirty = true; };

  private readColors(): void {
    const css = getComputedStyle(document.documentElement);
    for (const k of ['paper', 'ink', 'ink-soft', 'line', 'grid', 'grid-fine', 'pen', 'blue-team', 'orange-team', 'card']) this.colors[k] = css.getPropertyValue(`--${k}`).trim();
  }

  // --- Building the page -------------------------------------------------------------------

  private buildUi(): void {
    const top = el('header', 'ed-top');
    const title = el('h2', '', 'Map editor');
    this.nameInput.maxLength = 24;
    this.nameInput.placeholder = 'Map name';
    this.nameInput.setAttribute('aria-label', 'Map name');
    this.nameInput.addEventListener('input', () => { this.map.name = this.nameInput.value; this.changed(false); });
    const newB = button('New', 'quiet', 'Start a new, empty map');
    const openB = button('My maps', 'quiet', 'Open a map you saved, or paste a code');
    const saveB = button('Save', 'quiet', 'Save in this browser');
    const shareB = button('Share code', 'quiet', 'Get a code friends can paste to play or edit this map');
    const playB = button('Play it', '', 'Make a lobby on this map');
    const closeB = button('Close', 'quiet');
    this.undoButton.addEventListener('click', () => this.undo());
    this.redoButton.addEventListener('click', () => this.redo());
    this.mirrorButton.addEventListener('click', () => { this.mirror = !this.mirror; this.mirrorButton.textContent = `Mirror: ${this.mirror ? 'on' : 'off'}`; this.mirrorButton.classList.toggle('picked', this.mirror); this.dirty = true; });
    this.previewButton.addEventListener('click', () => { this.preview = !this.preview; this.previewButton.classList.toggle('picked', this.preview); this.previewButton.textContent = this.preview ? 'Back to plan' : 'Preview'; this.dirty = true; });
    newB.addEventListener('click', () => this.showNew());
    openB.addEventListener('click', () => this.showOpen());
    saveB.addEventListener('click', () => this.save());
    shareB.addEventListener('click', () => this.showShare());
    playB.addEventListener('click', () => this.play());
    closeB.addEventListener('click', () => this.close());
    const fileRow = el('div', 'ed-row');
    fileRow.append(newB, openB, saveB, shareB);
    const editRow = el('div', 'ed-row');
    editRow.append(this.undoButton, this.redoButton, this.mirrorButton, this.previewButton);
    const goRow = el('div', 'ed-row');
    goRow.append(playB, closeB);
    top.append(title, this.nameInput, fileRow, editRow, goRow);

    const tools = el('nav', 'ed-tools');
    tools.setAttribute('aria-label', 'Tools');
    for (const t of TOOLS) {
      const b = button('', 'ed-tool', `${t.name} (${t.key}): ${t.tip}`);
      b.append(el('span', 'ed-key', t.key), el('span', '', t.name));
      b.addEventListener('click', () => this.setTool(t.id));
      this.toolButtons.set(t.id, b);
      tools.append(b);
    }

    const side = el('aside', 'ed-side');
    side.append(this.options, el('h3', '', 'Map'), this.mapSettings(), el('h3', '', 'Check'), this.checks, this.status);

    const stage = el('div', 'ed-stage');
    this.canvas.tabIndex = 0;
    stage.append(this.canvas);
    this.dialog.hidden = true;
    this.root.append(top, tools, stage, side, this.dialog);
    this.setTool('room');
  }

  private mapSettings(): HTMLElement {
    const box = el('div', 'ed-settings');
    const select = (label: string, items: { id: string; name: string }[], get: () => string, set: (v: string) => void) => {
      const l = el('label', 'ed-field', label);
      const s = el('select');
      for (const i of items) { const o = el('option', '', i.name); o.value = i.id; s.append(o); }
      s.addEventListener('change', () => { this.snapshot(); set(s.value); this.changed(); });
      this.syncers.push(() => { s.value = get(); });
      l.append(s);
      return l;
    };
    box.append(
      select('Look (floors and walls)', STYLES, () => this.map.style, (v) => { this.map.style = v as CustomMap['style']; }),
      select('Outside ground', OUTDOORS, () => this.map.outdoor, (v) => { this.map.outdoor = v as CustomMap['outdoor']; }),
      select('Size', [...SIZES.map((s) => ({ id: s.id, name: `${s.name} (${s.cols * 16} x ${s.rows * 16})` })), { id: 'other', name: 'Other' }],
        () => SIZES.find((s) => s.cols === this.map.cols && s.rows === this.map.rows)?.id ?? 'other',
        (v) => { const s = SIZES.find((z) => z.id === v); if (s) this.resizeMap(s.cols, s.rows); }),
    );
    return box;
  }
  private syncers: (() => void)[] = [];

  private setTool(t: Tool): void {
    this.tool = t;
    for (const [id, b] of this.toolButtons) { b.classList.toggle('picked', id === t); b.setAttribute('aria-pressed', String(id === t)); }
    const info = TOOLS.find((x) => x.id === t)!;
    this.options.replaceChildren(el('h3', '', info.name), el('p', 'note', info.tip));
    if (t === 'room' || t === 'floor') {
      const grid = el('div', 'ed-picks');
      for (const f of FLOORS) {
        const b = button(f.name, 'ed-pick');
        b.style.setProperty('--swatch', FLOOR_TINT[f.id] ?? '#aaa');
        b.classList.toggle('picked', f.id === this.floor);
        b.addEventListener('click', () => { this.floor = f.id; this.setTool(t); });
        grid.append(b);
      }
      this.options.append(el('p', 'ed-label', 'Floor'), grid);
    } else if (t === 'door') {
      const l = el('label', 'ed-check');
      const c = el('input');
      c.type = 'checkbox';
      c.checked = this.doorOpen;
      c.addEventListener('change', () => { this.doorOpen = c.checked; });
      l.append(c, ' New doors start open');
      this.options.append(l);
    } else if (t === 'prop') {
      let group = '';
      let grid = el('div', 'ed-picks');
      for (const [i, p] of PROPS.entries()) {
        if (p.group !== group) {
          group = p.group;
          grid = el('div', 'ed-picks');
          this.options.append(el('p', 'ed-label', group), grid);
        }
        const b = button(p.name, 'ed-pick ed-prop', `${p.kind === 'low' ? 'Low: see and shoot over it' : 'Tall: stops bullets and sight'} · ${p.w} x ${p.h}`);
        b.classList.toggle('low', p.kind === 'low');
        b.classList.toggle('picked', i === this.prop);
        b.addEventListener('click', () => { this.prop = i; this.setTool('prop'); });
        grid.append(b);
      }
    }
    this.dirty = true;
  }

  // --- Mouse, touch and keys ---------------------------------------------------------------

  private bindInput(): void {
    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pointers.size === 2) {
        // Two fingers: stop drawing, pinch to zoom and move.
        this.drag = null;
        const [a, b] = [...this.pointers.values()];
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ox: this.ox, oy: this.oy };
        return;
      }
      if (e.button === 1 || (e.button === 0 && this.spaceHeld)) {
        this.pan = { sx: e.offsetX, sy: e.offsetY, ox: this.ox, oy: this.oy };
        return;
      }
      if (e.button !== 0 && e.button !== 2) return;
      const cell = this.cellAt(e.offsetX, e.offsetY);
      const erase = e.button === 2 || this.tool === 'erase';
      if (!erase && this.clickTool()) { this.click(cell.x, cell.y); return; }
      this.drag = { x: Math.floor(cell.x), y: Math.floor(cell.y), erase };
      this.dirty = true;
    });
    c.addEventListener('pointermove', (e) => {
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.pinch && this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
        const zoom = Math.min(40, Math.max(2, (this.pinch.zoom * d) / Math.max(1, this.pinch.d)));
        // Keep the cell under the fingers' midpoint under it.
        const wx = (this.pinch.cx - this.pinch.ox) / this.pinch.zoom, wy = (this.pinch.cy - this.pinch.oy) / this.pinch.zoom;
        this.zoom = zoom; this.ox = cx - wx * zoom; this.oy = cy - wy * zoom;
        this.dirty = true;
        return;
      }
      if (this.pan) {
        this.ox = this.pan.ox + e.offsetX - this.pan.sx;
        this.oy = this.pan.oy + e.offsetY - this.pan.sy;
        this.dirty = true;
        return;
      }
      this.hover = this.cellAt(e.offsetX, e.offsetY);
      this.dirty = true;
    });
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pan) { this.pan = null; return; }
      if (!this.drag) return;
      const end = this.cellAt(e.offsetX, e.offsetY);
      this.finishDrag(this.drag, Math.floor(end.x), Math.floor(end.y));
      this.drag = null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', (e) => { this.pointers.delete(e.pointerId); this.pinch = null; this.drag = null; this.pan = null; this.dirty = true; });
    c.addEventListener('pointerleave', () => { if (!this.drag) { this.hover = null; this.dirty = true; } });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const wx = (e.offsetX - this.ox) / this.zoom, wy = (e.offsetY - this.oy) / this.zoom;
      this.zoom = Math.min(40, Math.max(2, this.zoom * Math.exp(-e.deltaY * 0.0015)));
      this.ox = e.offsetX - wx * this.zoom; this.oy = e.offsetY - wy * this.zoom;
      this.dirty = true;
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (this.root.hidden) return;
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return;
      if (!this.dialog.hidden) { if (e.code === 'Escape') this.closeDialog(); return; }
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
      if (mod && e.code === 'KeyY') { e.preventDefault(); this.redo(); return; }
      if (mod && e.code === 'KeyS') { e.preventDefault(); this.save(); return; }
      if (mod) return;
      if (e.code === 'Space') { this.spaceHeld = true; e.preventDefault(); return; }
      if (e.code === 'KeyR') { this.turned = !this.turned; this.doorVertical = !this.doorVertical; this.dirty = true; return; }
      if (e.code === 'KeyF') { this.fit(); return; }
      const tool = TOOLS.find((x) => x.key === (e.code.startsWith('Digit') ? e.code.slice(5) : e.code.replace('Key', '')));
      if (tool) this.setTool(tool.id);
    });
    window.addEventListener('keyup', (e) => { if (e.code === 'Space') this.spaceHeld = false; });
  }

  private cellAt(sx: number, sy: number): { x: number; y: number } {
    return { x: (sx - this.ox) / this.zoom, y: (sy - this.oy) / this.zoom };
  }

  /** Tools that act on a click rather than a drag. */
  private clickTool(): boolean {
    return this.tool === 'door' || this.tool === 'prop' || this.tool === 'blue' || this.tool === 'orange';
  }

  // --- Editing -----------------------------------------------------------------------------

  private snapshot(): void {
    this.undoStack.push(cloneMap(this.map));
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }
  private undo(): void {
    const m = this.undoStack.pop();
    if (!m) return;
    this.redoStack.push(this.map);
    this.map = m;
    this.changed();
  }
  private redo(): void {
    const m = this.redoStack.pop();
    if (!m) return;
    this.undoStack.push(this.map);
    this.map = m;
    this.changed();
  }

  /** The same box on the other side of the map (Mirror turns the map half a turn round its middle). */
  private mirrored(r: Rect): Rect {
    return { x: this.map.cols - r.x - r.w, y: this.map.rows - r.y - r.h, w: r.w, h: r.h };
  }
  /** Runs an edit on r, and again on its mirror image when Mirror is on. */
  private both(r: Rect, f: (r: Rect, mirror: boolean) => void): void {
    f(r, false);
    if (this.mirror) {
      const m = this.mirrored(r);
      if (m.x !== r.x || m.y !== r.y) f(m, true);
    }
  }

  private paintCells(r: Rect, paint: number, onlyOver?: number[]): void {
    const m = this.map;
    for (let y = Math.max(0, r.y); y < Math.min(m.rows, r.y + r.h); y++) {
      for (let x = Math.max(0, r.x); x < Math.min(m.cols, r.x + r.w); x++) {
        if (onBorder(m, x, y)) continue;
        const i = y * m.cols + x;
        if (onlyOver && !onlyOver.includes(m.cells[i])) continue;
        m.cells[i] = paint;
      }
    }
  }

  /** The box a drag from a to b covers. Line tools keep to one row or column. */
  private dragRect(a: { x: number; y: number }, bx: number, by: number, line: boolean): Rect {
    if (line) {
      if (Math.abs(bx - a.x) >= Math.abs(by - a.y)) by = a.y; else bx = a.x;
    }
    const x0 = Math.max(0, Math.min(a.x, bx)), y0 = Math.max(0, Math.min(a.y, by));
    const x1 = Math.min(this.map.cols - 1, Math.max(a.x, bx)), y1 = Math.min(this.map.rows - 1, Math.max(a.y, by));
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  private finishDrag(d: { x: number; y: number; erase: boolean }, bx: number, by: number): void {
    const line = !d.erase && (this.tool === 'wall' || this.tool === 'thin' || this.tool === 'window');
    const r = this.dragRect(d, bx, by, line);
    this.snapshot();
    if (d.erase) { this.erase(r, r.w === 1 && r.h === 1 ? { x: d.x + 0.5, y: d.y + 0.5 } : null); this.changed(); return; }
    switch (this.tool) {
      case 'wall': this.both(r, (q) => this.paintCells(q, Paint.Wall)); break;
      case 'thin': this.both(r, (q) => this.paintCells(q, Paint.Thin)); break;
      case 'window': this.both(r, (q) => this.paintCells(q, Paint.Window)); break;
      case 'low': this.both(r, (q) => this.paintCells(q, Paint.Low)); break;
      case 'tall': this.both(r, (q) => this.paintCells(q, Paint.Tall)); break;
      case 'room':
      case 'floor': {
        if (r.w < 3 || r.h < 3) { this.undoStack.pop(); this.say('Drag a bigger box.'); return; }
        this.both(r, (q) => {
          this.map.rooms.push({ ...q, type: this.floor });
          if (this.tool === 'room') {
            // Thin walls round the edge, but never over a solid wall or a window that's already there.
            const keep = [Paint.Empty, Paint.Low, Paint.Tall];
            this.paintCells({ x: q.x, y: q.y, w: q.w, h: 1 }, Paint.Thin, keep);
            this.paintCells({ x: q.x, y: q.y + q.h - 1, w: q.w, h: 1 }, Paint.Thin, keep);
            this.paintCells({ x: q.x, y: q.y, w: 1, h: q.h }, Paint.Thin, keep);
            this.paintCells({ x: q.x + q.w - 1, y: q.y, w: 1, h: q.h }, Paint.Thin, keep);
          }
        });
        break;
      }
    }
    this.changed();
  }

  private erase(r: Rect, click: { x: number; y: number } | null): void {
    const m = this.map;
    const before = m.cells.slice(), doors = m.doors.length, props = m.props.length;
    const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    this.both(r, (q) => {
      this.paintCells(q, Paint.Empty);
      m.doors = m.doors.filter((d) => !hit(doorRect(d), q));
      m.props = m.props.filter((p) => !hit(propRect(p), q));
      // Rooms wholly inside the box go too.
      m.rooms = m.rooms.filter((room) => !(room.x >= q.x && room.y >= q.y && room.x + room.w <= q.x + q.w && room.y + room.h <= q.y + q.h));
    });
    const nothing = m.doors.length === doors && m.props.length === props && m.cells.every((c, i) => c === before[i]);
    if (click && nothing) {
      // A click on bare floor: remove the room floor on top there.
      const pts = [click];
      if (this.mirror) { const q = this.mirrored({ x: click.x, y: click.y, w: 0, h: 0 }); pts.push({ x: q.x, y: q.y }); }
      for (const p of pts) {
        for (let i = m.rooms.length - 1; i >= 0; i--) {
          const room = m.rooms[i];
          if (p.x >= room.x && p.y >= room.y && p.x <= room.x + room.w && p.y <= room.y + room.h) { m.rooms.splice(i, 1); break; }
        }
      }
    }
  }

  /** Where a new door would go with the mouse at (cx, cy): lined up with the wall under it. */
  private doorAt(cx: number, cy: number): { x: number; y: number; vertical: boolean } {
    const m = this.map;
    const x = Math.floor(cx), y = Math.floor(cy);
    const solid = (i: number, j: number) => i >= 0 && j >= 0 && i < m.cols && j < m.rows && [Paint.Wall, Paint.Thin, Paint.Window].includes(m.cells[j * m.cols + i] as 1);
    let vertical = this.doorVertical;
    const across = solid(x - 1, y) || solid(x + 1, y), down = solid(x, y - 1) || solid(x, y + 1);
    if (across && !down) vertical = false; else if (down && !across) vertical = true;
    const half = Math.floor(DOOR_CELLS / 2);
    const nx = vertical ? x : Math.min(m.cols - 1 - DOOR_CELLS, Math.max(1, x - half));
    const ny = vertical ? Math.min(m.rows - 1 - DOOR_CELLS, Math.max(1, y - half)) : y;
    return { x: Math.max(1, Math.min(m.cols - 2, nx)), y: Math.max(1, Math.min(m.rows - 2, ny)), vertical };
  }

  private propAt(cx: number, cy: number): CustomProp {
    const p: CustomProp = { prop: this.prop, x: 0, y: 0, turned: this.turned };
    const c = propCells(p);
    p.x = Math.max(1, Math.min(this.map.cols - 1 - c.w, Math.round(cx - c.w / 2)));
    p.y = Math.max(1, Math.min(this.map.rows - 1 - c.h, Math.round(cy - c.h / 2)));
    return p;
  }

  private click(cx: number, cy: number): void {
    const m = this.map;
    if (this.tool === 'door') {
      const existing = m.doors.find((d) => { const r = doorRect(d); return cx >= r.x && cy >= r.y && cx < r.x + r.w && cy < r.y + r.h; });
      this.snapshot();
      if (existing) {
        existing.open = !existing.open;
        this.say(existing.open ? 'That door starts open.' : 'That door starts shut.');
      } else {
        const d = this.doorAt(cx, cy);
        this.both(doorRect({ ...d, open: false }), (r) => {
          const vertical = r.h > r.w;
          if (!m.doors.some((o) => o.x === r.x && o.y === r.y)) m.doors.push({ x: r.x, y: r.y, vertical, open: this.doorOpen });
        });
      }
    } else if (this.tool === 'prop') {
      this.snapshot();
      const p = this.propAt(cx, cy);
      this.both(propRect(p), (r) => m.props.push({ ...p, x: r.x, y: r.y }));
    } else {
      this.snapshot();
      const team = this.tool === 'blue' ? 0 : 1;
      const s = { x: Math.floor(cx) + 0.5, y: Math.floor(cy) + 0.5 };
      m.spawns[team] = s;
      if (this.mirror) m.spawns[1 - team] = { x: m.cols - s.x, y: m.rows - s.y };
    }
    this.changed();
  }

  private resizeMap(cols: number, rows: number): void {
    const old = this.map;
    const m = { ...blankMap(cols, rows), name: old.name, style: old.style, outdoor: old.outdoor };
    for (let y = 1; y < Math.min(old.rows, rows) - 1; y++) for (let x = 1; x < Math.min(old.cols, cols) - 1; x++) m.cells[y * cols + x] = old.cells[y * old.cols + x];
    paintBorder(m);
    const fits = (r: Rect) => r.x + r.w <= cols - 1 && r.y + r.h <= rows - 1;
    m.rooms = old.rooms.filter(fits).map((r) => ({ ...r }));
    m.doors = old.doors.filter((d) => fits(doorRect(d))).map((d) => ({ ...d }));
    m.props = old.props.filter((p) => fits(propRect(p))).map((p) => ({ ...p }));
    m.spawns = [0, 1].map((i) => ({ x: Math.min(old.spawns[i].x, cols - 2.5), y: Math.min(old.spawns[i].y, rows - 2.5) })) as CustomMap['spawns'];
    this.map = m;
    this.fit();
  }

  /** Something changed: redraw, recheck, keep the draft. */
  private changed(sync = true): void {
    this.previewMap = null;
    this.dirty = true;
    if (sync) this.refresh();
    else this.saveDraftSoon();
  }

  private refresh(): void {
    this.nameInput.value = this.map.name;
    for (const s of this.syncers) s();
    this.undoButton.disabled = !this.undoStack.length;
    this.redoButton.disabled = !this.redoStack.length;
    this.runChecks();
    this.saveDraftSoon();
  }

  private runChecks(): void {
    const items: [boolean, string][] = [];
    const problem = mapProblem(this.map);
    const built = buildMap(this.map);
    items.push([!problem, problem || 'Both team spawns are on open floor.']);
    if (!problem) {
      const reach = allReachable(built, built.spawns);
      items.push([reach, reach ? 'The teams can walk to each other.' : 'The teams can\'t reach each other. Add a door or a gap.']);
    }
    const rooms = objectiveRooms(built).length;
    items.push([rooms >= 2, rooms >= 2 ? `${rooms} rooms for bomb sites and the hostage.` : 'Tip: draw 2+ rooms (not hallways, not where a team spawns) for Bomb Defuse and Hostage.']);
    const d = Math.hypot(built.spawns[0].x - built.spawns[1].x, built.spawns[0].y - built.spawns[1].y);
    items.push([d > 600, d > 600 ? 'The teams start well apart.' : 'Tip: the teams start very close together.']);
    this.checks.replaceChildren(...items.map(([good, text]) => { const li = el('li', good ? 'good' : 'bad', text); return li; }));
  }

  private say(text: string): void {
    this.status.textContent = text;
    clearTimeout(this.sayTimer);
    this.sayTimer = window.setTimeout(() => { this.status.textContent = ''; }, 4000);
  }
  private sayTimer = 0;

  // --- Saving, sharing, playing ---------------------------------------------------------------

  private draftTimer = 0;
  private saveDraftSoon(): void {
    clearTimeout(this.draftTimer);
    this.draftTimer = window.setTimeout(() => this.saveDraft(), 400);
  }
  private saveDraft(): void {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ code: encodeMap(this.map), id: this.savedId })); } catch { /* private mode */ }
  }
  private loadDraft(): CustomMap | null {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null');
      if (!d?.code) return null;
      const m = decodeMap(d.code);
      if (typeof m === 'string') return null;
      this.savedId = typeof d.id === 'string' ? d.id : null;
      return m;
    } catch { return null; }
  }

  private save(): void {
    const list = savedMaps();
    const code = encodeMap(this.map);
    const name = this.map.name.trim() || 'My map';
    const i = list.findIndex((m) => m.id === this.savedId);
    if (i >= 0) list[i] = { ...list[i], name, code, updated: Date.now() };
    else {
      this.savedId = `m${Date.now().toString(36)}`;
      list.unshift({ id: this.savedId, name, code, updated: Date.now() });
    }
    writeSaved(list);
    this.saveDraft();
    this.say(`Saved "${name}" in this browser.`);
  }

  /** Opens a map from a share code. */
  loadCode(code: string, id: string | null = null): string {
    const m = decodeMap(code);
    if (typeof m === 'string') return m;
    this.snapshot();
    this.map = m;
    this.savedId = id;
    this.fit();
    this.changed();
    return '';
  }

  private play(): void {
    const problem = mapProblem(this.map);
    if (problem) { this.say(problem); return; }
    this.saveDraft();
    const code = encodeMap(this.map);
    this.root.hidden = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.onPlay(code, this.map.name);
  }

  // --- Dialogs ---------------------------------------------------------------------------------

  private showDialog(title: string, ...body: HTMLElement[]): void {
    const close = button('Close', 'quiet');
    close.addEventListener('click', () => this.closeDialog());
    const card = el('div', 'ed-card');
    const head = el('div', 'ed-card-head');
    head.append(el('h3', '', title), close);
    card.append(head, ...body);
    this.dialog.replaceChildren(card);
    this.dialog.hidden = false;
  }
  private closeDialog(): void {
    this.dialog.hidden = true;
    this.canvas.focus({ preventScroll: true });
  }

  private showShare(): void {
    const code = encodeMap(this.map);
    const box = el('textarea', 'ed-code');
    box.readOnly = true;
    box.value = code;
    box.rows = 5;
    const copy = button('Copy code', '');
    const note = el('p', 'note', `Send this to a friend. They paste it in the lobby (Map > Custom) to play it, or in Map editor > My maps to change it. ${code.length} characters.`);
    copy.addEventListener('click', async () => {
      box.select();
      try { await navigator.clipboard.writeText(code); copy.textContent = 'Copied'; } catch { document.execCommand('copy'); copy.textContent = 'Copied'; }
    });
    this.showDialog('Share code', note, box, copy);
    box.focus(); box.select();
  }

  private showOpen(): void {
    const list = el('div', 'ed-maplist');
    const render = () => {
      const maps = savedMaps();
      list.replaceChildren(...(maps.length ? maps.map((s) => {
        const row = el('div', 'ed-maprow');
        const openB = button(s.name, 'ed-mapname');
        openB.addEventListener('click', () => { this.loadCode(s.code, s.id); this.closeDialog(); this.say(`Opened "${s.name}".`); });
        const del = button('Delete', 'quiet');
        let armed = false;
        del.addEventListener('click', () => {
          if (!armed) { armed = true; del.textContent = 'Sure?'; return; }
          writeSaved(savedMaps().filter((m) => m.id !== s.id));
          if (this.savedId === s.id) this.savedId = null;
          render();
        });
        row.append(openB, el('span', 'note', new Date(s.updated).toLocaleDateString()), del);
        return row;
      }) : [el('p', 'note', 'No saved maps yet. Press Save to keep the one you\'re drawing.')]));
    };
    render();
    const paste = el('textarea', 'ed-code');
    paste.rows = 3;
    paste.placeholder = 'Paste a map code (FP1-...)';
    const load = button('Open code', '');
    const err = el('p', 'status');
    load.addEventListener('click', () => {
      const problem = this.loadCode(paste.value);
      if (problem) { err.textContent = problem; return; }
      this.closeDialog();
      this.say(`Opened "${this.map.name}". Press Save to keep it.`);
    });
    this.showDialog('My maps', list, el('p', 'ed-label', 'Or open a code a friend sent'), paste, load, err);
  }

  private showNew(): void {
    const row = el('div', 'ed-row');
    for (const s of SIZES) {
      const b = button(`${s.name} · ${s.cols * 16} x ${s.rows * 16}`, 'quiet');
      b.addEventListener('click', () => {
        this.snapshot();
        this.map = blankMap(s.cols, s.rows);
        this.savedId = null;
        this.closeDialog();
        this.fit();
        this.changed();
      });
      row.append(b);
    }
    this.showDialog('New map', el('p', 'note', 'Pick a size. Your current map stays in My maps if you saved it (Undo brings it back too).'), row);
  }

  // --- Drawing ---------------------------------------------------------------------------------

  private resize(): void {
    const r = this.canvas.parentElement!.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.max(1, Math.floor(r.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(r.height * dpr));
    this.canvas.style.width = `${r.width}px`;
    this.canvas.style.height = `${r.height}px`;
  }

  /** Zoom so the whole map fits. */
  private fit(): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.zoom = Math.max(2, Math.min((w - 40) / this.map.cols, (h - 40) / this.map.rows));
    this.ox = (w - this.map.cols * this.zoom) / 2;
    this.oy = (h - this.map.rows * this.zoom) / 2;
    this.dirty = true;
  }

  private draw(): void {
    const ctx = this.ctx, c = this.colors, m = this.map;
    const dpr = window.devicePixelRatio || 1;
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = c.paper || '#f1efe8';
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(this.ox, this.oy);
    ctx.scale(this.zoom, this.zoom);
    if (this.preview) this.drawPreview(); else this.drawPlan();
    this.drawGhost();
    ctx.restore();
    if (this.mirror) {
      ctx.strokeStyle = c.pen; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
      const mx = this.ox + (m.cols / 2) * this.zoom, my = this.oy + (m.rows / 2) * this.zoom;
      ctx.beginPath(); ctx.moveTo(mx - 14, my); ctx.lineTo(mx + 14, my); ctx.moveTo(mx, my - 14); ctx.lineTo(mx, my + 14); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private drawPreview(): void {
    const ctx = this.ctx;
    if (!this.previewMap) this.previewMap = buildMap(this.map);
    const map = this.previewMap;
    ctx.save();
    ctx.scale(1 / 16, 1 / 16);
    drawMapArt(ctx, map);
    for (const d of map.doors) drawDoorArt(ctx, newDoor(d, map.blocks));
    ctx.restore();
    this.drawSpawns();
  }

  private drawPlan(): void {
    const ctx = this.ctx, c = this.colors, m = this.map, z = this.zoom;
    const px = 1 / z; // one screen pixel, in cells
    // The ground outside.
    ctx.fillStyle = c.card || '#faf8f2';
    ctx.fillRect(0, 0, m.cols, m.rows);
    // Room floors.
    for (const r of m.rooms) {
      ctx.globalAlpha = r.type === 'rug' ? 0.55 : 0.32;
      ctx.fillStyle = FLOOR_TINT[r.type] ?? '#bbb';
      ctx.fillRect(r.x, r.y, r.w, r.h);
    }
    ctx.globalAlpha = 1;
    // Grid.
    if (z >= 5) {
      ctx.strokeStyle = c['grid-fine']; ctx.lineWidth = px;
      ctx.beginPath();
      for (let x = 0; x <= m.cols; x++) { ctx.moveTo(x, 0); ctx.lineTo(x, m.rows); }
      for (let y = 0; y <= m.rows; y++) { ctx.moveTo(0, y); ctx.lineTo(m.cols, y); }
      ctx.stroke();
    }
    ctx.strokeStyle = c.grid; ctx.lineWidth = px;
    ctx.beginPath();
    for (let x = 0; x <= m.cols; x += 5) { ctx.moveTo(x, 0); ctx.lineTo(x, m.rows); }
    for (let y = 0; y <= m.rows; y += 5) { ctx.moveTo(0, y); ctx.lineTo(m.cols, y); }
    ctx.stroke();
    // Cells.
    const doorCells = new Set<number>();
    for (const d of m.doors) { const r = doorRect(d); for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) doorCells.add((r.y + j) * m.cols + r.x + i); }
    for (let y = 0; y < m.rows; y++) {
      for (let x = 0; x < m.cols; x++) {
        const i = y * m.cols + x, p = m.cells[i];
        if (!p || (doorCells.has(i) && !onBorder(m, x, y))) continue;
        if (p === Paint.Wall) { ctx.fillStyle = c.ink; ctx.fillRect(x, y, 1, 1); }
        else if (p === Paint.Thin) { ctx.fillStyle = c['ink-soft']; ctx.fillRect(x + 0.12, y + 0.12, 0.76, 0.76); ctx.fillRect(x, y, 1, 1); }
        else if (p === Paint.Window) { ctx.fillStyle = '#7fc4e8'; ctx.fillRect(x, y + 0.2, 1, 0.6); ctx.fillRect(x + 0.2, y, 0.6, 1); }
        else if (p === Paint.Low) { ctx.fillStyle = 'rgba(176,128,70,0.55)'; ctx.fillRect(x, y, 1, 1); }
        else if (p === Paint.Tall) { ctx.fillStyle = 'rgba(112,78,44,0.9)'; ctx.fillRect(x, y, 1, 1); }
      }
    }
    // Room labels.
    if (z >= 4) {
      ctx.fillStyle = c['ink-soft'];
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `600 ${11 / z}px "IBM Plex Mono", monospace`;
      for (const r of m.rooms) if (r.w * z > 60) ctx.fillText(FLOOR_NAME[r.type].toUpperCase(), r.x + r.w / 2, r.y + Math.min(2, r.h / 2));
    }
    // Furniture.
    for (const p of m.props) this.drawProp(p, false);
    // Doors: a leaf and its swing, like on a floor plan.
    for (const d of m.doors) this.drawDoor(d.x, d.y, d.vertical, d.open, false);
    this.drawSpawns();
  }

  private drawProp(p: CustomProp, ghost: boolean): void {
    const ctx = this.ctx, c = this.colors, z = this.zoom;
    const info = PROPS[p.prop];
    const cells = propCells(p);
    const w = (p.turned ? info.h : info.w) / 16, h = (p.turned ? info.w : info.h) / 16;
    const x = p.x + (cells.w - w) / 2, y = p.y + (cells.h - h) / 2;
    ctx.globalAlpha = ghost ? 0.6 : 1;
    ctx.fillStyle = info.kind === 'low' ? 'rgba(176,128,70,0.35)' : 'rgba(112,78,44,0.75)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = c.ink; ctx.lineWidth = 1.5 / z;
    ctx.strokeRect(x, y, w, h);
    if (z >= 6) {
      ctx.fillStyle = info.kind === 'low' ? c.ink : '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `${10 / z}px "IBM Plex Mono", monospace`;
      ctx.save();
      ctx.translate(x + w / 2, y + h / 2);
      if (h > w * 1.4) ctx.rotate(-Math.PI / 2);
      ctx.fillText(info.name, 0, 0);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawDoor(x: number, y: number, vertical: boolean, open: boolean, ghost: boolean): void {
    const ctx = this.ctx, c = this.colors, z = this.zoom;
    const L = DOOR_CELLS;
    ctx.globalAlpha = ghost ? 0.7 : 1;
    ctx.fillStyle = c.card;
    if (vertical) ctx.fillRect(x, y, 1, L); else ctx.fillRect(x, y, L, 1);
    ctx.strokeStyle = c.pen; ctx.lineWidth = 2 / z;
    ctx.beginPath();
    if (vertical) {
      // Hinge at the top, swinging toward +x.
      const hx = x + 0.5, hy = y;
      if (open) { ctx.moveTo(hx, hy); ctx.lineTo(hx + L, hy); } else { ctx.moveTo(hx, hy); ctx.lineTo(hx, hy + L); }
      ctx.stroke();
      ctx.lineWidth = 1 / z; ctx.setLineDash([3 / z, 3 / z]);
      ctx.beginPath(); ctx.arc(hx, hy, L, Math.PI / 2, 0, true); ctx.stroke();
    } else {
      const hx = x, hy = y + 0.5;
      if (open) { ctx.moveTo(hx, hy); ctx.lineTo(hx, hy + L); } else { ctx.moveTo(hx, hy); ctx.lineTo(hx + L, hy); }
      ctx.stroke();
      ctx.lineWidth = 1 / z; ctx.setLineDash([3 / z, 3 / z]);
      ctx.beginPath(); ctx.arc(hx, hy, L, 0, Math.PI / 2); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  private drawSpawns(): void {
    const ctx = this.ctx, c = this.colors, m = this.map, z = this.zoom;
    m.spawns.forEach((s, team) => {
      const color = team === 0 ? c['blue-team'] : c['orange-team'];
      const a = Math.atan2(m.rows / 2 - s.y, m.cols / 2 - s.x);
      ctx.fillStyle = color;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / z;
      ctx.beginPath(); ctx.arc(s.x, s.y, 1.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(s.x + Math.cos(a) * 3.2, s.y + Math.sin(a) * 3.2);
      ctx.lineTo(s.x + Math.cos(a + 2.5) * 1.6, s.y + Math.sin(a + 2.5) * 1.6);
      ctx.lineTo(s.x + Math.cos(a - 2.5) * 1.6, s.y + Math.sin(a - 2.5) * 1.6);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.max(1.4, 12 / z)}px "Barlow Condensed", sans-serif`;
      ctx.fillText(team === 0 ? 'B' : 'O', s.x, s.y + 0.1);
    });
  }

  /** What the picked tool would do: a box or line while dragging, a door or piece of furniture under the mouse. */
  private drawGhost(): void {
    const ctx = this.ctx, c = this.colors, z = this.zoom;
    const show = (r: Rect, color: string) => {
      ctx.fillStyle = color; ctx.globalAlpha = 0.25; ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 2 / z; ctx.strokeRect(r.x, r.y, r.w, r.h);
    };
    const each = (r: Rect, f: (r: Rect) => void) => { f(r); if (this.mirror) f(this.mirrored(r)); };
    if (this.drag && this.hover) {
      const line = !this.drag.erase && (this.tool === 'wall' || this.tool === 'thin' || this.tool === 'window');
      const r = this.dragRect(this.drag, Math.floor(this.hover.x), Math.floor(this.hover.y), line);
      each(r, (q) => show(q, this.drag!.erase ? c.pen : c.line));
      if (!this.drag.erase) {
        ctx.fillStyle = c.ink; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
        ctx.font = `600 ${12 / z}px "IBM Plex Mono", monospace`;
        ctx.fillText(line ? `${Math.max(r.w, r.h) * 16} px` : `${r.w * 16} x ${r.h * 16}`, r.x, r.y - 0.3);
      }
      return;
    }
    if (!this.hover || this.pan) return;
    const { x, y } = this.hover;
    if (this.tool === 'door') {
      const d = this.doorAt(x, y);
      each(doorRect({ ...d, open: false }), (r) => this.drawDoor(r.x, r.y, r.h > r.w, this.doorOpen, true));
    } else if (this.tool === 'prop') {
      const p = this.propAt(x, y);
      each(propRect(p), (r) => this.drawProp({ ...p, x: r.x, y: r.y }, true));
    } else if (this.tool === 'blue' || this.tool === 'orange') {
      ctx.strokeStyle = this.tool === 'blue' ? c['blue-team'] : c['orange-team'];
      ctx.lineWidth = 2 / z;
      ctx.beginPath(); ctx.arc(Math.floor(x) + 0.5, Math.floor(y) + 0.5, 1.6, 0, Math.PI * 2); ctx.stroke();
    } else {
      each({ x: Math.floor(x), y: Math.floor(y), w: 1, h: 1 }, (r) => show(r, this.tool === 'erase' ? c.pen : c.line));
    }
  }
}
