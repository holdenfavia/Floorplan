import { PREDICTED_SOUNDS, type SoundEvent, type SoundKind } from '../sim/sound';
import { onSettingsChange, settings } from './settings';
import { SAMPLES, WEAPON_SOUNDS, type SampleName } from './sounds';

/**
 * Game audio, built on the browser's Web Audio API.
 *
 * Every sound plays through: [sample] -> [low-pass filter] -> [volume] -> [left/right pan] -> effects or UI bus -> master.
 * - Volume and pan come from where the sound is compared to you (closer = louder, to your left = left speaker).
 * - The low-pass filter dulls far sounds a little (air soaks up the high end) and sounds behind a wall or a
 *   shut door a lot, so you can tell "next room" from "in the room with me".
 * - Gunshots and explosions also go through a short echo when you're indoors.
 * Recorded sounds (public/sfx, all CC0 from Freesound, see public/sfx/CREDITS.md) are used when they've loaded; until then, or
 * if one fails, a small synthesized stand-in plays instead, so the game is never silent.
 */

/** What the audio needs to know about the map. main.ts fills these in. */
export interface AudioWorld {
  /** True if a wall or shut door is between you and this point. */
  occluded(x: number, y: number): boolean;
  /** The floor at this point, for footsteps. */
  surface(x: number, y: number): Surface;
  /** True if this point is inside the house (gunshots echo). */
  indoors(x: number, y: number): boolean;
}
export type Surface = 'wood' | 'tile' | 'concrete' | 'grass' | 'gravel';

/** How each kind of sound carries. ref: distance where it's at half volume. far: past this it's silent. */
const CARRY: Record<SoundKind, { ref: number; far: number; gain: number }> = {
  shot: { ref: 380, far: Infinity, gain: 0.9 },
  frag: { ref: 500, far: Infinity, gain: 1 }, bomb: { ref: 700, far: Infinity, gain: 1 },
  breach: { ref: 450, far: Infinity, gain: 0.95 }, flash: { ref: 450, far: Infinity, gain: 0.85 },
  dry: { ref: 80, far: 260, gain: 0.6 }, reload: { ref: 120, far: 420, gain: 0.55 }, magin: { ref: 120, far: 420, gain: 0.6 },
  shell: { ref: 110, far: 380, gain: 0.5 }, pump: { ref: 150, far: 520, gain: 0.65 }, swap: { ref: 90, far: 320, gain: 0.45 },
  step: { ref: 130, far: 560, gain: 0.8 }, knife: { ref: 90, far: 320, gain: 0.6 },
  dooropen: { ref: 180, far: 650, gain: 0.55 }, doorclose: { ref: 180, far: 650, gain: 0.5 }, doorshut: { ref: 220, far: 750, gain: 0.6 }, kick: { ref: 420, far: 1600, gain: 1 },
  barricade: { ref: 250, far: 800, gain: 0.7 }, plant: { ref: 140, far: 500, gain: 0.6 },
  throw: { ref: 110, far: 420, gain: 0.45 }, bounce: { ref: 200, far: 650, gain: 0.55 },
  smoke: { ref: 220, far: 700, gain: 0.5 }, fire: { ref: 260, far: 900, gain: 0.8 },
  stinger: { ref: 400, far: 1400, gain: 0.8 }, emp: { ref: 260, far: 900, gain: 0.8 }, gadget: { ref: 90, far: 300, gain: 0.4 }, alarm: { ref: 400, far: 1200, gain: 0.6 },
  impact: { ref: 220, far: 900, gain: 0.4 }, splinter: { ref: 260, far: 900, gain: 0.6 }, glass: { ref: 260, far: 900, gain: 0.7 }, plasma: { ref: 200, far: 700, gain: 0.6 }, hit: { ref: 250, far: 900, gain: 0.7 }, death: { ref: 250, far: 900, gain: 0.7 },
};

const MAX_VOICES = 40;

class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private fxTone!: BiquadFilterNode; // dulls everything while you're flashed
  private ui!: GainNode;
  private echo!: GainNode; // send into the room echo
  private buffers = new Map<string, AudioBuffer[]>(); // recorded sounds, by sample name
  private synths = new Map<string, AudioBuffer>(); // stand-ins
  private voices: { end: number; src: AudioBufferSourceNode }[] = [];
  private lastPlayed = new Map<string, number>();
  private seen = -1; // highest sound event id already played
  private last = new Map<SampleName, number>(); // last variant played, so the same clip doesn't play twice in a row
  listener = { x: 0, y: 0 };
  world: AudioWorld | null = null;

  constructor() {
    if (typeof window === 'undefined') return;
    // Browsers only allow sound after the player clicks or presses a key.
    const unlock = () => { this.start(); if (this.ctx?.state === 'running') for (const e of ['pointerdown', 'keydown', 'touchend']) window.removeEventListener(e, unlock, true); };
    for (const e of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(e, unlock, true);
    onSettingsChange(() => this.applyVolumes());
    // Menu clicks.
    document.addEventListener('click', (e) => {
      const t = (e.target as HTMLElement | null)?.closest('button, summary, label.setting, a');
      if (t && !(t as HTMLButtonElement).disabled) { const toggle = t.matches('.segmented button, label.setting'); this.play(toggle ? 'ui-toggle' : 'ui-click', { bus: 'ui', gain: 0.8, rate: toggle ? 1.2 : 1 }); }
    }, true);
  }

  private start(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = this.ctx = new Ctx();
      const limiter = ctx.createDynamicsCompressor(); // keeps several gunshots at once from clipping
      limiter.threshold.value = -10; limiter.knee.value = 6; limiter.ratio.value = 8; limiter.attack.value = 0.002; limiter.release.value = 0.2;
      this.master = ctx.createGain();
      this.master.connect(limiter).connect(ctx.destination);
      this.fxTone = ctx.createBiquadFilter();
      this.fxTone.type = 'lowpass'; this.fxTone.frequency.value = 20000;
      this.fx = ctx.createGain();
      this.fx.connect(this.fxTone).connect(this.master);
      this.ui = ctx.createGain();
      this.ui.connect(this.master);
      const room = ctx.createConvolver();
      room.buffer = roomEcho(ctx);
      this.echo = ctx.createGain();
      this.echo.gain.value = 0.18;
      this.echo.connect(room).connect(this.fxTone);
      this.applyVolumes();
      for (const [name, make] of Object.entries(SYNTHS)) this.synths.set(name, make(ctx.sampleRate));
      void this.load();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
  }

  /** Fetches the recorded sounds. Each one that loads replaces its stand-in. */
  private async load(): Promise<void> {
    const ctx = this.ctx!;
    await Promise.all(Object.entries(SAMPLES).map(async ([name, files]) => {
      const loaded = await Promise.all(files.map(async (f) => {
        try {
          const res = await fetch(`sfx/${f}`);
          if (!res.ok) return null;
          return await ctx.decodeAudioData(await res.arrayBuffer());
        } catch { return null; }
      }));
      const ok = loaded.filter((b): b is AudioBuffer => !!b);
      if (ok.length) this.buffers.set(name, ok);
    }));
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const v = (n: number) => Math.pow(Math.min(100, Math.max(0, n)) / 100, 2); // sliders feel even this way
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v(settings.masterVolume), t, 0.02);
    this.fx.gain.setTargetAtTime(v(settings.effectsVolume), t, 0.02);
    this.ui.gain.setTargetAtTime(v(settings.uiVolume) * 0.6, t, 0.02);
  }

  get running(): boolean { return this.ctx?.state === 'running'; }

  /** A new match: start counting sound events again. */
  reset(): void { this.seen = -1; }

  /** Plays the server's sound events that are new. Your own gun and feet are skipped (already played from prediction). */
  events(list: SoundEvent[], myId: number, now: number): void {
    for (const e of list) {
      if (e.id <= this.seen) continue;
      this.seen = e.id;
      if (!this.running || now - e.time > 0.4) continue; // stale (e.g. just joined)
      if (e.src === myId && PREDICTED_SOUNDS.has(e.k)) continue;
      this.event(e, myId);
    }
  }

  /** Killcam: sounds from the replay, heard as your killer heard them. Call resetReplay when a replay starts. */
  replay(list: SoundEvent[], killer: number, now: number): void {
    for (const e of list) {
      if (e.id <= this.replaySeen) continue;
      this.replaySeen = e.id;
      if (this.running && now - e.time <= 0.25) this.event(e, killer);
    }
  }
  resetReplay(): void { this.replaySeen = -1; }
  private replaySeen = -1;

  /** Sounds your own predicted player just made. */
  predicted(list: SoundEvent[], myId: number): void {
    if (this.running) for (const e of list) this.event(e, myId);
    list.length = 0;
  }

  /** Your bullets landing, straight from your browser's guess: a crisp tick per hit, a heavier double
   *  tone when the hit takes them down. Not placed in the world: it's feedback just for you. */
  confirm(kind: 'hit' | 'kill'): void {
    if (!this.running) return;
    if (kind === 'kill') this.play('killconfirm', { bus: 'fx', gain: 0.9, dry: true });
    else this.play('hitmarker', { bus: 'fx', gain: 0.7, dry: true });
  }

  /** Flashbang ringing: dulls everything else and rings for a while. */
  /** A teammate's ping or callout (louder for an enemy mark). */
  ping(urgent: boolean): void {
    this.play('ping', { bus: 'ui', gain: urgent ? 0.9 : 0.6, rate: urgent ? 1.12 : 1 });
  }

  flashed(seconds: number): void {
    if (!this.running || seconds <= 0.3) return;
    const t = this.ctx!.currentTime;
    const f = this.fxTone.frequency;
    f.cancelScheduledValues(t);
    f.setValueAtTime(380, t);
    f.setTargetAtTime(20000, t + seconds * 0.5, seconds * 0.35);
    this.play('ring', { gain: Math.min(1, seconds / 3) * 0.35, bus: 'fx', dry: true });
  }

  private event(e: SoundEvent, myId: number): void {
    const mine = e.src === myId;
    switch (e.k) {
      case 'shot': {
        const g = WEAPON_SOUNDS[e.w ?? ''] ?? WEAPON_SOUNDS.rifle;
        // Suppressed: a short, much quieter, higher-pitched cough with no echo down the halls.
        // Crossbow or knife: just the swish of it leaving your hand.
        if (e.sil) { this.at(e, g.sample, { gain: g.gain, rate: g.rate, near: mine }); return; }
        if (e.sup) this.at(e, g.sample, { gain: g.gain * 0.3, rate: g.rate * 1.45, near: mine });
        else this.at(e, g.sample, { gain: g.gain * (e.q ? 1.25 : 1), rate: g.rate, echo: true, near: mine });
        if (g.pumpAfter) this.at(e, 'pump', { delay: g.pumpAfter, gain: 0.55, near: mine, kind: 'pump' });
        if (g.boltAfter) this.at(e, 'bolt', { delay: g.boltAfter, gain: 0.45, near: mine, kind: 'pump' });
        return;
      }
      case 'step': {
        const surface = this.world?.surface(e.x, e.y) ?? 'wood';
        // Your own steps are quieter than an enemy's, so they don't drown out what you're listening for.
        this.at(e, `step-${surface}` as SampleName, { gain: (0.35 + 0.65 * (e.q ?? 1)) * (mine ? 0.45 : 1), rate: 0.95 + Math.random() * 0.1 });
        return;
      }
      case 'hit':
        this.at(e, mine ? 'hurt' : 'hit', { gain: mine ? 1 : undefined, near: mine });
        return;
      case 'reload': this.at(e, isShells(e.w) ? 'shell-ready' : 'mag-out', { near: mine }); return;
      case 'magin': this.at(e, 'mag-in', { near: mine }); return;
      case 'shell': this.at(e, 'shell', { near: mine, rate: 0.95 + Math.random() * 0.1 }); return;
      case 'bomb': this.at(e, 'frag', { echo: true, rate: 0.8, gain: 1.2 }); return;
      case 'breach': // a small charge going off and the door splintering
        this.at(e, 'frag', { echo: true, rate: 1.15, gain: 0.6 });
        this.at(e, 'breach', { gain: 0.9 });
        return;
      case 'splinter': this.at(e, 'breach', { rate: 1.15 + Math.random() * 0.1 }); return; // a table or crate breaking: wood cracking apart
      case 'frag': case 'flash': this.at(e, e.k, { echo: true }); return;
      case 'stinger': // a sharp pop, then pellets rattling off the walls
        this.at(e, 'flash', { echo: true, rate: 1.35, gain: 0.7 });
        this.at(e, 'bounce', { rate: 1.6, gain: 0.7, delay: 0.05 });
        this.at(e, 'bounce', { rate: 1.9, gain: 0.5, delay: 0.12 });
        return;
      case 'emp': this.at(e, 'zap'); return;
      case 'fire': // the bottle smashing, then the fuel going up with a whoosh and crackle
        this.at(e, 'glass', { gain: 0.8 });
        this.at(e, 'fire', { delay: 0.04 });
        return;
      case 'death': this.at(e, 'death', { near: mine, rate: 0.8 }); return;
      case 'doorclose': this.at(e, 'doorclose', { near: mine, rate: 0.92 }); return;
      case 'kick': // a heavy boot, the frame cracking, then the door slamming down
        this.at(e, 'doorshut', { near: mine, rate: 0.7, gain: 1.6 });
        this.at(e, 'barricade', { near: mine, rate: 0.85, gain: 1.2 });
        this.at(e, 'impact', { near: mine, rate: 0.6, gain: 1.2, delay: 0.12 });
        return;
      default: this.at(e, e.k as SampleName, { near: mine });
    }
  }

  /** Plays a sound at a place in the world, as heard from where you are. */
  private at(e: SoundEvent, name: SampleName, o: { gain?: number; rate?: number; echo?: boolean; near?: boolean; delay?: number; kind?: SoundKind } = {}): void {
    const c = CARRY[o.kind ?? e.k];
    const dx = e.x - this.listener.x, dy = e.y - this.listener.y;
    const d = o.near ? 0 : Math.hypot(dx, dy);
    if (d > c.far) return;
    let gain = c.gain * (o.gain ?? 1) * c.ref / (c.ref + d);
    if (Number.isFinite(c.far)) gain *= Math.min(1, (c.far - d) / (c.far * 0.3)); // fade out at the edge, no sudden cut-off
    let cutoff = 18000 * Math.exp(-d / 1100); // air dulls far sounds
    const blocked = !o.near && d > 20 && (this.world?.occluded(e.x, e.y) ?? false);
    if (blocked) { cutoff = Math.min(cutoff, 900); gain *= 0.55; }
    const pan = o.near ? 0 : Math.max(-1, Math.min(1, dx / 520)) * 0.8;
    const echo = o.echo && this.world ? (this.world.indoors(this.listener.x, this.listener.y) || this.world.indoors(e.x, e.y) ? 1 : 0.35) : 0;
    this.play(name, { gain, rate: o.rate, cutoff: Math.max(300, cutoff), pan, echo, delay: o.delay, bus: 'fx' });
  }

  private play(name: SampleName, o: { gain?: number; rate?: number; cutoff?: number; pan?: number; echo?: number; delay?: number; bus: 'fx' | 'ui'; dry?: boolean }): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const gain = o.gain ?? 1;
    if (gain < 0.01) return;
    // Don't stack the exact same sound on itself in the same instant (e.g. 8 shotgun pellets).
    const now = ctx.currentTime;
    const key = `${name}:${Math.round((o.pan ?? 0) * 4)}`;
    if ((this.lastPlayed.get(key) ?? -1) > now - 0.012) return;
    this.lastPlayed.set(key, now);
    this.voices = this.voices.filter((v) => v.end > now);
    if (this.voices.length >= MAX_VOICES) { this.voices[0].src.stop(); this.voices.shift(); }

    const recorded = this.buffers.get(name);
    let buffer: AudioBuffer | undefined;
    if (recorded?.length) {
      let i = Math.floor(Math.random() * recorded.length);
      if (recorded.length > 1 && i === this.last.get(name)) i = (i + 1) % recorded.length;
      this.last.set(name, i);
      buffer = recorded[i];
    } else buffer = this.synths.get(name);
    if (!buffer) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = (o.rate ?? 1) * (0.97 + Math.random() * 0.06); // a little variety
    let node: AudioNode = src;
    if (o.cutoff && o.cutoff < 17000) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = o.cutoff;
      node = node.connect(f);
    }
    const g = ctx.createGain();
    g.gain.value = gain;
    node = node.connect(g);
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      node = node.connect(p);
    }
    node.connect(o.bus === 'ui' ? this.ui : this.fx);
    if (o.echo) {
      const send = ctx.createGain();
      send.gain.value = o.echo;
      node.connect(send).connect(this.echo);
    }
    const at = now + (o.delay ?? 0);
    src.start(at);
    this.voices.push({ end: at + buffer.duration / src.playbackRate.value + 0.05, src });
  }
}

function isShells(w?: string): boolean { return w === 'shotgun' || w === 'slug' || w === 'doublebarrel' || w === 'spas12'; }

/** A short, dark room echo, made from fading noise. */
function roomEcho(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.7);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ctx.sampleRate;
      lp += 0.25 * ((Math.random() * 2 - 1) - lp);
      d[i] = lp * Math.exp(-t * 7) * (t < 0.012 ? 0 : 1);
    }
  }
  return b;
}

// --- Stand-ins ------------------------------------------------------------------------------
// Tiny synthesized sounds, used until (or instead of) the recorded ones.

type Synth = (rate: number) => AudioBuffer;
function buf(rate: number, seconds: number, fn: (t: number, rnd: number) => number): AudioBuffer {
  const len = Math.max(1, Math.floor(rate * seconds));
  const b = new AudioBuffer({ length: len, sampleRate: rate, numberOfChannels: 1 });
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = fn(i / rate, Math.random() * 2 - 1);
  return b;
}
/** Filtered noise burst with a thump: the basis of every gunshot and bang. */
function bang(o: { crack: number; body: number; tone: number; thump: number; len: number; gain?: number }): Synth {
  return (rate) => {
    let lp = 0;
    const a = 1 - Math.exp(-2 * Math.PI * o.tone / rate);
    return buf(rate, o.len, (t, r) => {
      lp += a * (r - lp);
      const v = r * Math.exp(-t / o.crack) * 0.6 + lp * 3 * Math.exp(-t / o.body) + Math.sin(2 * Math.PI * o.thump * t) * Math.exp(-t / 0.06) * 0.7;
      return Math.tanh(v * 1.6) * (o.gain ?? 0.8);
    });
  };
}
function clicks(times: number[], freq: number, gain = 0.5): Synth {
  return (rate) => buf(rate, times[times.length - 1] + 0.06, (t, r) => {
    let v = 0;
    for (const s of times) if (t >= s) { const u = t - s; v += (r * 0.6 + Math.sin(2 * Math.PI * freq * u)) * Math.exp(-u / 0.008); }
    return v * gain;
  });
}
function thud(freq: number, len: number, gain: number): Synth {
  return (rate) => buf(rate, len, (t, r) => (Math.sin(2 * Math.PI * freq * t * (1 - t)) + r * 0.3) * Math.exp(-t / (len / 4)) * gain);
}
function soft(len: number, tone: number, gain: number): Synth {
  return (rate) => { let lp = 0; const a = 1 - Math.exp(-2 * Math.PI * tone / rate); return buf(rate, len, (t, r) => { lp += a * (r - lp); return lp * 4 * Math.exp(-t / (len / 4)) * gain; }); };
}
function beep(freq: number, len: number, count: number, gain = 0.25): Synth {
  return (rate) => buf(rate, len * count * 2, (t) => (Math.floor(t / len) % 2 === 0 ? Math.sin(2 * Math.PI * freq * t) * gain : 0));
}

/** Breaking glass: a bright crash, then shards tinkling down (bursts of high ringing at random moments). */
/** A molotov catching: a low rushing whoosh that swells and settles, with pops and crackles on top. */
function whoosh(): Synth {
  return (rate) => {
    const pops = Array.from({ length: 40 }, () => ({ at: 0.1 + Math.random() * 2.6, g: 0.1 + Math.random() * 0.35 }));
    let lp = 0;
    return buf(rate, 3, (t, r) => {
      lp += (r - lp) * 0.06; // low-passed noise: the roar
      const env = Math.min(1, t / 0.12) * Math.exp(-Math.max(0, t - 0.2) / 1.1);
      let v = lp * 3.2 * env;
      for (const p of pops) { const u = t - p.at; if (u >= 0 && u < 0.012) v += r * p.g * (1 - u / 0.012); }
      return Math.tanh(v) * 0.75;
    });
  };
}
/** An EMP: a sharp electric crack, then a buzzing hum that drops in pitch and dies away. */
function zap(): Synth {
  return (rate) => buf(rate, 1.4, (t, r) => {
    const f = 120 * Math.exp(-t * 1.2) + 40;
    const buzz = Math.sign(Math.sin(2 * Math.PI * f * t)) * 0.35 + Math.sin(2 * Math.PI * f * 3 * t) * 0.15;
    const crack = r * Math.exp(-t / 0.025) * 0.9;
    const crackle = Math.random() < 0.004 * Math.exp(-t * 2) ? r * 0.8 : 0;
    return Math.tanh((buzz * Math.exp(-t / 0.5) + crack + crackle) * 1.3) * 0.6;
  });
}
/** A plasma cutter: an electric arc striking, then a harsh hiss with a buzzing hum under it and sparks
 *  spitting, for as long as the cut takes (2s), fading at the end. */
function plasma(): Synth {
  return (rate) => {
    let hp = 0, prev = 0;
    return buf(rate, 2.1, (t, r) => {
      hp = 0.7 * (hp + r - prev); prev = r; // bright hiss
      const env = Math.min(1, t / 0.05) * (t > 1.85 ? Math.max(0, (2.1 - t) / 0.25) : 1);
      const hum = Math.sign(Math.sin(2 * Math.PI * 120 * t)) * 0.12 + Math.sin(2 * Math.PI * 240 * t) * 0.08;
      const spark = Math.random() < 0.003 ? r * 0.7 : 0;
      const strike = r * Math.exp(-t / 0.02) * 0.8;
      return Math.tanh((hp * 0.55 * (0.8 + 0.2 * Math.sin(t * 37)) + hum + spark) * env * 1.4 + strike) * 0.55;
    });
  };
}
function shatter(): Synth {
  return (rate) => {
    const bits = Array.from({ length: 26 }, (_, i) => ({ at: i < 6 ? Math.random() * 0.03 : 0.02 + Math.pow(Math.random(), 1.7) * 0.6, f: 2600 + Math.random() * 5200, g: 0.15 + Math.random() * 0.3 }));
    let hp = 0, prev = 0;
    return buf(rate, 0.8, (t, r) => {
      hp = 0.85 * (hp + r - prev); prev = r; // high-passed noise: hiss with no thump
      let v = hp * Math.exp(-t / 0.05) * 0.9;
      for (const b of bits) if (t >= b.at) { const u = t - b.at; v += Math.sin(2 * Math.PI * b.f * u) * Math.exp(-u / 0.03) * b.g; }
      return Math.tanh(v * 1.4) * 0.7;
    });
  };
}

const SYNTHS: Record<SampleName, Synth> = {
  'shot-pistol': bang({ crack: 0.012, body: 0.06, tone: 2200, thump: 110, len: 0.35 }),
  'shot-revolver': bang({ crack: 0.016, body: 0.1, tone: 1600, thump: 85, len: 0.5, gain: 0.9 }),
  'shot-smg': bang({ crack: 0.01, body: 0.05, tone: 2400, thump: 120, len: 0.25 }),
  'shot-rifle': bang({ crack: 0.012, body: 0.08, tone: 1800, thump: 90, len: 0.45 }),
  'shot-carbine': bang({ crack: 0.012, body: 0.075, tone: 2000, thump: 95, len: 0.4 }),
  'shot-lmg': bang({ crack: 0.014, body: 0.09, tone: 1400, thump: 75, len: 0.45, gain: 0.9 }),
  'shot-sniper': bang({ crack: 0.018, body: 0.16, tone: 1300, thump: 65, len: 0.8, gain: 0.95 }),
  'shot-shotgun': bang({ crack: 0.02, body: 0.14, tone: 900, thump: 55, len: 0.7, gain: 1 }),
  frag: bang({ crack: 0.05, body: 0.45, tone: 380, thump: 40, len: 1.8, gain: 1 }),
  breach: bang({ crack: 0.04, body: 0.3, tone: 600, thump: 50, len: 1.2, gain: 1 }),
  flash: bang({ crack: 0.03, body: 0.12, tone: 3000, thump: 70, len: 0.8, gain: 1 }),
  glass: shatter(),
  plasma: plasma(),
  fire: whoosh(),
  zap: zap(),
  ring: (rate) => buf(rate, 3, (t) => Math.sin(2 * Math.PI * 3800 * t) * Math.exp(-t / 1.1) * 0.25),
  dry: clicks([0], 2600, 0.4),
  'mag-out': clicks([0, 0.09], 1500),
  'mag-in': clicks([0, 0.05, 0.22], 1800),
  'shell-ready': clicks([0, 0.12], 1200, 0.35),
  shell: clicks([0, 0.04], 1300, 0.45),
  pump: clicks([0, 0.16], 900, 0.6),
  bolt: clicks([0, 0.14, 0.3], 1400, 0.45),
  swap: soft(0.25, 1500, 0.4),
  knife: soft(0.2, 3000, 0.5),
  'step-wood': soft(0.09, 500, 0.6), 'step-tile': soft(0.07, 1600, 0.45), 'step-concrete': soft(0.07, 1100, 0.5),
  'step-grass': soft(0.12, 2500, 0.35), 'step-gravel': soft(0.12, 3000, 0.45),
  dooropen: (rate) => buf(rate, 0.6, (t, r) => (Math.sin(2 * Math.PI * (160 + 40 * Math.sin(t * 23)) * t) * 0.3 + r * 0.05) * Math.sin(Math.PI * t / 0.6) * 0.5),
  doorclose: (rate) => buf(rate, 0.5, (t, r) => (Math.sin(2 * Math.PI * (140 + 30 * Math.sin(t * 19)) * t) * 0.3 + r * 0.05) * Math.sin(Math.PI * t / 0.5) * 0.45),
  doorshut: thud(120, 0.25, 0.8),
  barricade: thud(150, 0.5, 0.7),
  plant: clicks([0, 0.1], 700, 0.5),
  throw: soft(0.2, 1800, 0.35),
  bounce: clicks([0], 800, 0.5),
  smoke: (rate) => buf(rate, 2.5, (t, r) => r * 0.25 * Math.min(1, t * 8) * Math.exp(-t / 1.5)),
  gadget: beep(1400, 0.06, 2),
  alarm: beep(1000, 0.12, 4, 0.35),
  // A soft two-note chime for pings: high then a little higher, quick decay.
  ping: (rate) => buf(rate, 0.45, (t) => (Math.sin(2 * Math.PI * (t < 0.09 ? 1320 : 1760) * t) * Math.exp(-(t < 0.09 ? t : t - 0.09) / 0.09)) * 0.3),
  impact: clicks([0], 2000, 0.5),
  hit: thud(90, 0.15, 0.9),
  hurt: thud(70, 0.3, 1),
  death: thud(60, 0.5, 0.9),
  'ui-click': (rate) => buf(rate, 0.03, (t) => Math.sin(2 * Math.PI * 1500 * t) * Math.exp(-t / 0.008) * 0.4),
  'ui-toggle': (rate) => buf(rate, 0.04, (t) => Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t / 0.01) * 0.4),
  // A short, bright metallic tick: high partials, very fast decay.
  hitmarker: (rate) => buf(rate, 0.06, (t, r) =>
    (Math.sin(2 * Math.PI * 3100 * t) * 0.6 + Math.sin(2 * Math.PI * 4700 * t) * 0.3 + r * 0.25 * Math.exp(-t / 0.002)) * Math.exp(-t / 0.014) * 0.55),
  // Kill: a low punch under the tick, then a second, higher tick.
  killconfirm: (rate) => buf(rate, 0.32, (t, r) => {
    const tick = (u: number, f: number) => (u < 0 ? 0 : (Math.sin(2 * Math.PI * f * u) * 0.6 + r * 0.2 * Math.exp(-u / 0.002)) * Math.exp(-u / 0.02));
    const thump = Math.sin(2 * Math.PI * (70 + 60 * Math.exp(-t / 0.03)) * t) * Math.exp(-t / 0.09);
    return Math.tanh((tick(t, 2600) + tick(t - 0.07, 3600) + thump * 0.9) * 1.2) * 0.6;
  }),
};

export const audio = new GameAudio();
