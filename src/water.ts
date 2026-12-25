// The water. One loop draws every surface on screen: the tide on a page, the pools that hold the
// results, the creatures floating on them, and the wave that carries you from page to page.
//
// Each page is laid out twice, once dry and once underwater, with the colours swapped. Water is
// simply the shape through which the underwater copy shows, so type changes colour at the waterline.
import { creatureColour, shapeOf } from './Icon';
import { clock } from './room';

/** How high the water stands on a page. */
export type Tide =
  | { share: number }                  // a share of the screen's height
  | { from: number; to: number }       // the question timer: empty at `from`, full at `to`
  | 'dock';                            // just enough to cover the dock at the bottom

export interface PageLayers {
  scroller: HTMLElement;
  dry: HTMLElement;
  wet: HTMLElement;
  swell: HTMLElement;
  spray: HTMLElement;
  dock: HTMLElement | null;
  tide: Tide;
}
export interface WaveLayers { root: HTMLElement; foam: HTMLElement; film: HTMLElement; body: HTMLElement; card: HTMLElement }

interface Wave extends WaveLayers {
  stage: 'rise' | 'hold' | 'fall';
  progress: number;
  /** True when the colours don't change, so the water already on the page can swell up by itself. */
  surge: boolean;
  start: number[];
  riseMs: number;
  fallMs: number;
  /** How long to stay under, and the server time to be falling by, for pages that open at an agreed moment. */
  hold: number;
  until: number;
  direction: 1 | -1;
  covered: () => void;
  done: () => void;
}
export type WaveOptions = Pick<Wave, 'surge' | 'riseMs' | 'fallMs' | 'hold' | 'until' | 'covered' | 'done'>;

interface Box { left: number; top: number; width: number; height: number }
interface Pool { fill: number; speed: number; stir: number }
interface Floater { x: number; y: number; vx: number; vy: number; angle: number; wet: boolean }
interface Leaper { el: SVGSVGElement; x: number; y: number; vx: number; vy: number; size: number; out: boolean }
interface Drop { x: number; y: number; vx: number; vy: number; r: number }

const TAU = Math.PI * 2;
const GRAVITY = 1700;       // px/s²
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
// Lower frame rate on phone-sized touch devices: generating SVG clip paths is expensive on many
// mid-range Android GPUs, especially while the full-screen wave is moving.
const phoneScreen = window.matchMedia('(pointer: coarse) and (max-width: 800px)');

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const gather = (t: number) => t * t * (1.7 - 0.7 * t);             // slow, then all at once
const drain = (t: number) => 1 - (1 - t) * (1 - t) * (1 + 0.5 * t);  // all at once, then slow
/** Pointed crests and long flat troughs, like real water. Averages out at zero. */
const crest = (a: number) => (Math.exp(Math.cos(a)) - 1.266) / 1.452;

export class Water {
  private page: PageLayers | null = null;
  private wave: Wave | null = null;
  private width = 1;
  private height = 1;
  private step = 12;               // px between points along a surface
  private frameId = 0;
  private last = 0;
  private phase = Math.random() * 100;

  private level = 0;
  private levelSpeed = 0;
  private storm = 0;               // 0 is calm, 1 is rough
  private ripple = new Float32Array(0);
  private rippleSpeed = new Float32Array(0);
  private drops: Drop[] = [];

  private pools = new WeakMap<Element, Pool>();
  private floaters = new Map<string, Floater>();
  private leapers: Leaper[] = [];

  /** Starts drawing on the stage. Returns a way to stop. */
  mount(stage: HTMLElement) {
    const measure = () => {
      this.width = stage.clientWidth || 1;
      this.height = stage.clientHeight || 1;
      this.step = clamp(this.width / (phoneScreen.matches ? 32 : 44), 11, phoneScreen.matches ? 30 : 26);
      const points = Math.ceil(this.width / this.step) + 2;
      this.ripple = new Float32Array(points);
      this.rippleSpeed = new Float32Array(points);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    measure();
    this.last = performance.now();
    this.frameId = requestAnimationFrame(this.frame);
    return () => { cancelAnimationFrame(this.frameId); observer.disconnect(); };
  }

  // What the pages ask for -------------------------------------------------------------------

  show(page: PageLayers) {
    if (this.page?.dry !== page.dry) {
      this.floaters.clear();
      this.leapers = [];
      this.drops = [];
      if (this.wave) { this.level = 0; this.levelSpeed = 0; }
    }
    this.page = page;
  }

  travel(layers: WaveLayers, options: WaveOptions) {
    this.wave = {
      ...layers, ...options,
      stage: 'rise',
      progress: 0,
      start: Array.from(this.ripple, (_, i) => (options.surge ? this.surfaceAt(i * this.step) : this.height + 80)),
      direction: Math.random() < 0.5 ? 1 : -1,
    };
  }

  /** Disturbs the surface at x. 1 is a finger, 2 is an otter. */
  splash(x: number, force = 1, spray = 0) {
    if (calm.matches) return;
    for (let i = 0; i < this.ripple.length; i++) {
      const d = (i * this.step - x) / (this.step * 2);
      this.rippleSpeed[i] -= 150 * force * Math.exp(-d * d);
    }
    const y = this.surfaceAt(x);
    for (let i = 0; i < spray; i++) {
      this.drops.push({
        x: x + (Math.random() - 0.5) * 30, y,
        vx: (Math.random() - 0.5) * 300, vy: -(200 + Math.random() * 360), r: 1.6 + Math.random() * 3,
      });
    }
  }

  touch(x: number, y: number) {
    const depth = Math.abs(y - this.surfaceAt(x));
    if (depth < 260) this.splash(x, 1.8 * (1 - depth / 300), depth < 60 ? 5 : 0);
  }

  /** Someone's creature jumps clear of the water and dives back in. `place` is how far across, 0 to 1. */
  leap(creature: string, place: number, reach = 0.2) {
    if (!this.page || calm.matches || this.wave) return;
    const size = clamp(Math.min(this.height * 0.1, this.width * 0.2), 58, 120);
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('viewBox', '0 0 32 32');
    el.setAttribute('width', String(size));
    if (creatureColour(creature)) el.style.color = creatureColour(creature)!;
    el.innerHTML = shapeOf(creature);
    this.page.spray.append(el);
    const forwards = place < 0.5 ? 1 : -1;
    const x = clamp(this.width * place, size * 0.6, this.width - size * 0.6);
    const height = Math.max(this.height * reach, 130);
    this.leapers.push({
      el, size, x, y: this.surfaceAt(x) + size * 0.6,
      vx: forwards * this.width * 0.12, vy: -Math.sqrt(2 * GRAVITY * height), out: false,
    });
  }

  // The shape of the sea ---------------------------------------------------------------------

  /** Height of the swell at x, from about -1 to 1. Each `band` is a different sea. */
  private sea(x: number, band = 0) {
    const k = TAU / clamp(this.width * 0.62, 250, 720);
    return 0.62 * crest(k * x - this.phase + band * 1.7)
      + 0.27 * crest(k * 2.13 * x + this.phase * 0.73 + band * 4.1)
      + 0.11 * Math.sin(k * 4.7 * x - this.phase * 1.9 + band * 2.3);
  }

  /** The big wave has fewer, taller crests. */
  private breaker(x: number, band: number) {
    const k = TAU / clamp(this.width * 0.7, 330, 900);
    return 0.72 * crest(k * x - this.phase * 0.8 + band * 0.9)
      + 0.28 * crest(k * 2.37 * x + this.phase * 0.6 + band * 2.6);
  }

  private get swellSize() {
    return calm.matches ? 0 : clamp(this.width / 80, 6, 15) * (1 + this.storm * 1.3);
  }

  /** The waterline at x, in px from the top of the screen. */
  private surfaceAt(x: number) {
    const i = clamp(x / this.step, 0, this.ripple.length - 1.001);
    const a = Math.floor(i);
    const stirred = mix(this.ripple[a], this.ripple[a + 1], i - a);
    return this.height - this.level - this.sea(x) * this.swellSize - stirred;
  }

  // One frame ------------------------------------------------------------------------------

  private frame = (now: number) => {
    this.frameId = requestAnimationFrame(this.frame);
    // Calm water doesn't need 120 frames a second, and phones have to last the evening.
    // Keep touch-screen phones to 30 fps; clipping the animated SVG wave is costly on some GPUs.
    const frameInterval = phoneScreen.matches ? 1000 / 30 : 14;
    if (now - this.last < frameInterval) return;
    // The wave keeps to real time on a slow phone; the splashing about can afford to lag.
    const passed = clamp((now - this.last) / 1000, 0, 0.3);
    const dt = Math.min(passed, 0.05);
    this.last = now;
    if (!this.page) return;

    this.phase += dt * (1.5 + this.storm * 2.2 + (this.wave ? 1.4 : 0));
    this.moveWave(passed);
    this.moveTide(dt, this.page);
    this.moveRipples(dt);
    this.drawPage(dt, this.page);
    this.drawWave();
  };

  private moveTide(dt: number, { tide, dock }: PageLayers) {
    let target: number;
    let targetSpeed = 0;
    this.storm = Math.max(0, this.storm - dt);
    if (tide === 'dock') {
      target = dock?.offsetHeight ?? 0;
    } else if ('share' in tide) {
      target = this.height * tide.share;
    } else {
      const gone = clamp((clock.now() - tide.from) / (tide.to - tide.from));
      target = mix(this.height * 0.015, this.height * 1.02, gone);
      targetSpeed = gone > 0 && gone < 1 ? this.height * 1000 / (tide.to - tide.from) : 0;
      const left = (tide.to - clock.now()) / 1000;
      if (left < 5 && gone > 0) this.storm = clamp(1 - left / 5);
    }
    if (calm.matches) { this.level = target; return; }

    // While the big wave falls, the page's own water stays hidden under it, then takes over its speed.
    if (this.wave?.stage === 'rise' && this.wave.surge) return;
    if (this.wave?.stage === 'hold') { this.level = this.height * 1.1; this.levelSpeed = 0; return; }
    if (this.wave?.stage === 'fall') {
      const lowest = Math.min(...Array.from(this.ripple, (_, i) => this.height - this.waveline(i, 0)));
      if (lowest > target) {
        this.levelSpeed = clamp((lowest - this.level) / Math.max(dt, 0.001), -900, 0);
        this.level = lowest;
        return;
      }
    }
    this.levelSpeed += (52 * (target - this.level) + 8.5 * (targetSpeed - this.levelSpeed)) * dt;
    this.level += this.levelSpeed * dt;
  }

  private moveRipples(dt: number) {
    const { ripple, rippleSpeed } = this;
    const n = ripple.length;
    const steps = Math.max(1, Math.ceil(dt * 240));
    const h = dt / steps;
    const pull = (560 / this.step) ** 2;
    for (let s = 0; s < steps; s++) {
      for (let i = 0; i < n; i++) {
        const left = ripple[Math.max(0, i - 1)], right = ripple[Math.min(n - 1, i + 1)];
        rippleSpeed[i] += (pull * (left + right - 2 * ripple[i]) - 9 * ripple[i] - 1.7 * rippleSpeed[i]) * h;
      }
      for (let i = 0; i < n; i++) ripple[i] += rippleSpeed[i] * h;
    }
    for (const d of this.drops) { d.vy += GRAVITY * dt; d.x += d.vx * dt; d.y += d.vy * dt; }
    this.drops = this.drops.filter((d) => d.y < this.surfaceAt(d.x) + 12);
  }

  // The page -------------------------------------------------------------------------------

  private drawPage(dt: number, page: PageLayers) {
    // Measure everything before moving anything, so the browser only lays the page out once a frame.
    const { scroller, dry, wet, swell, dock } = page;
    const scrolled = scroller.scrollTop;
    const bottom = Math.max(dry.offsetHeight, scrolled + this.height) + 2;
    const origin = dry.getBoundingClientRect();
    const place = (el: Element | null): Box => {
      const box = el?.getBoundingClientRect() ?? origin;
      return { left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height };
    };
    const pools = Array.from(dry.getElementsByClassName('pool') as HTMLCollectionOf<HTMLElement>, (el) => ({ el, box: place(el) }));
    const floaters = Array.from(dry.getElementsByClassName('floater') as HTMLCollectionOf<HTMLElement>, (el) => {
      const host = pools.find((p) => p.el.contains(el));
      return { el, host, anchor: host?.box ?? { left: 0, top: 0 } };
    });

    const surging = this.wave?.surge && this.wave.stage === 'rise';
    const line = (i: number) => (surging ? this.waveline(i, 0) : this.surfaceAt(i * this.step));
    const offset = dock ? 0 : scrolled;
    const floor = dock ? this.height : bottom;
    const tide = this.level > -20 || surging ? this.below(line, offset, floor) : '';
    const behind = (i: number) => line(i) - this.swellSize * (1.1 + 0.9 * this.sea(i * this.step, 1));
    const spray = this.drops.map((d) => circle(d.x, d.y + offset, d.r)).join('');
    setClip(swell, tide && !calm.matches ? this.below(behind, offset, floor) + spray : '');
    if (dock) setClip(dock.parentElement!, tide);
    const inView = ({ top, height }: Box) => top < scrolled + this.height + 60 && top + height > scrolled - 60;
    setClip(wet, (dock ? '' : tide) + pools.map(({ el, box }) => {
      const shape = this.drawPool(dt, el, box);
      return inView(box) ? shape : '';
    }).join(''));

    if (floaters.length) this.moveFloaters(dt, floaters, wet);
    this.moveLeapers(dt, offset);
    this.placeGauge(page, offset);
  }

  /** Everything under a line, as a clip path. */
  private below(line: (i: number) => number, offset: number, bottom: number) {
    const n = this.ripple.length;
    return `${curve(n, (i) => i * this.step, (i) => line(i) + offset)}L${n * this.step} ${bottom}L0 ${bottom}Z`;
  }

  /** The strip between two lines. */
  private ribbon(top: (i: number) => number, base: (i: number) => number) {
    const n = this.ripple.length;
    const back = (i: number) => n - 1 - i;
    return `${curve(n, (i) => i * this.step, (i) => Math.min(top(i), base(i)))}${curve(n, (i) => back(i) * this.step, (i) => base(back(i))).replace('M', 'L')}Z`;
  }

  /** Pools are parts of the page that stay full when the tide goes out: the answer, the scores. */
  private drawPool(dt: number, el: HTMLElement, { left, top, width, height }: Box) {
    const target = Number(el.dataset.fill ?? 1);
    const pool = this.poolOf(el);
    const underwater = this.wave && this.wave.stage !== 'fall';
    if (!underwater) {
      pool.speed += (38 * (target - pool.fill) - 9 * pool.speed) * dt;
      pool.fill += pool.speed * dt;
      pool.stir = Math.max(0, pool.stir - dt * 0.55);
    }
    if (calm.matches) pool.fill = target;
    if (pool.fill <= 0.001) return '';

    const base = top + height;
    if (el.dataset.edge === 'right') {
      const wild = roughness(pool);
      const y = (i: number) => top + (height * i) / 8;
      const wobble = (i: number) => Math.sin(y(i) * 0.05 - this.phase * 1.6) * 3 + Math.sin(y(i) * 0.09 + this.phase * 2.1) * 1.6;
      // Bars overlap by a pixel, so there's no seam between neighbours.
      return `${curve(9, (i) => left + width * pool.fill + wobble(i) * wild, y)}V${(base + 1).toFixed(1)}H${left - 4}V${top.toFixed(1)}Z`;
    }
    const n = Math.max(6, Math.ceil(width / this.step));
    const x = (i: number) => left + (width * i) / n;
    return `${curve(n + 1, x, (i) => this.poolLine(x(i), top, base, pool))}L${(left + width).toFixed(1)} ${base.toFixed(1)}L${left.toFixed(1)} ${base.toFixed(1)}Z`;
  }

  private poolOf(el: HTMLElement) {
    let pool = this.pools.get(el);
    if (!pool) this.pools.set(el, pool = { fill: Number(el.dataset.from ?? el.dataset.fill ?? 1), speed: 0, stir: 1 });
    return pool;
  }

  private poolLine(x: number, top: number, base: number, pool: Pool) {
    const wild = roughness(pool);
    return base - (base - top) * pool.fill - this.sea(x + top, 2) * 5 * wild;
  }

  // The creatures ----------------------------------------------------------------------------

  /** Floating things fall, splash, bob and tilt with the waves. Both copies of the page move as one. */
  private moveFloaters(
    dt: number,
    all: { el: HTMLElement; host?: { el: HTMLElement; box: Box }; anchor: { left: number; top: number } }[],
    wet: HTMLElement,
  ) {
    const twins = wet.getElementsByClassName('floater') as HTMLCollectionOf<HTMLElement>;
    const seen = new Set<string>();
    all.forEach(({ el, host, anchor }, i) => {
      const id = el.dataset.id ?? String(i);
      const size = Number(el.dataset.size ?? 60);
      const depth = Number(el.dataset.depth ?? 0);
      const across = Number(el.dataset.x ?? 0.5);
      const x = host ? host.box.left + host.box.width * across : this.width * across;
      const water = (at: number) => (host
        ? this.poolLine(at, host.box.top, host.box.top + host.box.height, this.poolOf(host.el))
        : this.surfaceAt(at));
      seen.add(id);

      let f = this.floaters.get(id);
      if (!f) {
        const dropsIn = el.dataset.drop === 'true' && !calm.matches;
        this.floaters.set(id, f = { x, y: dropsIn ? -size : water(x) + depth, vx: 0, vy: 0, angle: 0, wet: !dropsIn });
      }
      const rest = water(f.x) + depth;
      if (calm.matches) {
        Object.assign(f, { x, y: rest, angle: 0 });
      } else {
        f.vx += (22 * (x - f.x) - 7 * f.vx) * dt;
        f.x += f.vx * dt;
        if (f.y > water(f.x) - size * 0.35) {
          if (!f.wet) { f.wet = true; f.vy *= 0.32; if (!host) this.splash(f.x, 2.4, 8); }
          f.vy += (58 * (rest - f.y) - 6 * f.vy) * dt;
        } else {
          f.vy += GRAVITY * 0.9 * dt;
        }
        f.y += f.vy * dt;
        // The ones below the surface sway by themselves.
        const slope = depth > size ? Math.sin(this.phase * 0.8 + i * 1.9) * 0.1 : (water(f.x + 16) - water(f.x - 16)) / 32;
        f.angle += (clamp(slope * 1.1, -0.5, 0.5) - f.angle) * Math.min(1, dt * 7);
      }
      const place = `translate(${(f.x - anchor.left).toFixed(1)}px, ${(f.y - anchor.top).toFixed(1)}px) translate(-50%, -50%)`;
      const tilt = `rotate(${f.angle.toFixed(3)}rad)`;
      // A copy that's completely hidden by the waterline doesn't need drawing.
      const line = host ? f.y : water(f.x);
      const shows = [f.y - size * 0.7 < line, f.y + size > line];
      [el, twins[i]].forEach((copy, c) => {
        if (!copy) return;
        const visibility = shows[c] ? 'visible' : 'hidden';
        if (copy.style.visibility !== visibility) copy.style.visibility = visibility;
        if (!shows[c]) return;
        copy.style.transform = place;
        (copy.firstElementChild as SVGElement).style.transform = tilt;
      });
    });
    for (const id of this.floaters.keys()) if (!seen.has(id)) this.floaters.delete(id);
  }

  private moveLeapers(dt: number, offset: number) {
    this.leapers = this.leapers.filter((l) => {
      l.vy += GRAVITY * dt;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      const under = l.y > this.surfaceAt(l.x) + l.size * 0.2;
      if (!l.out && !under) { l.out = true; this.splash(l.x, 1.4, 4); }
      if (l.out && under && l.vy > 0) { l.out = false; l.vx = 0; this.splash(l.x, 2.2, 7); }
      if (l.vy > 0 && l.y > this.surfaceAt(l.x) + l.size * 1.2) { l.el.remove(); return false; }
      const turn = clamp(Math.atan2(l.vy, Math.abs(l.vx) * 3), -1, 1) * (l.vx >= 0 ? 1 : -1);
      l.el.style.transform = `translate(${l.x - l.size / 2}px, ${l.y + offset - l.size / 2}px) rotate(${turn}rad) scaleX(${l.vx >= 0 ? -1 : 1})`;
      return true;
    });
  }

  /** The seconds left, riding the waterline on the right. */
  private placeGauge({ dry, wet, tide }: PageLayers, offset: number) {
    if (tide === 'dock' || 'share' in tide) return;
    const left = Math.ceil((tide.to - clock.now()) / 1000);
    const text = clock.now() < tide.from || left < 0 ? '' : String(left);
    for (const copy of [dry, wet]) {
      const gauge = copy.getElementsByClassName('gauge')[0] as HTMLElement | undefined;
      if (!gauge) continue;
      if (gauge.textContent !== text) gauge.textContent = text;
      const y = this.surfaceAt(this.width - 14) - 14;
      gauge.style.transform = `translateY(${(clamp(y, 74, this.height - 18) + offset).toFixed(1)}px) translateY(-50%)`;
    }
  }

  // The wave between pages ---------------------------------------------------------------------

  private moveWave(dt: number) {
    const w = this.wave;
    if (!w) return;
    if (w.stage === 'rise') {
      w.progress = Math.min(1, w.progress + (dt * 1000) / (calm.matches ? 260 : w.riseMs));
      if (w.progress === 1) { w.stage = 'hold'; w.covered(); }
    } else if (w.stage === 'hold') {
      w.hold -= dt * 1000;
      if (w.hold <= 0 && clock.now() >= w.until) {
        w.stage = 'fall';
        w.progress = 0;
        w.root.style.pointerEvents = 'none';
      }
    } else {
      w.progress = Math.min(1, w.progress + (dt * 1000) / (calm.matches ? 260 : w.fallMs));
      if (w.progress === 1) { this.wave = null; w.root.style.visibility = 'hidden'; w.done(); }
    }
  }

  /** Where the front of the wave is at point i. Bands 1 and 2 run ahead of it, further the faster it goes. */
  private waveline(i: number, band: number) {
    const w = this.wave!;
    const scale = clamp(this.height / 850, 0.7, 1.35);
    const lead = clamp((0.2 * this.width) / this.height, 0.07, 0.3);  // one end arrives before the other
    const across = clamp((i * this.step) / this.width);
    const local = clamp(w.progress * (1 + lead) - lead * (w.direction > 0 ? across : 1 - across));
    const speed = 4 * local * (1 - local);
    const beyond = 60 * scale;
    const start = w.stage === 'rise' ? w.start[i] ?? this.height + beyond : -beyond;
    const end = w.stage === 'rise' ? -beyond : this.height + beyond;
    const swell = this.breaker(i * this.step, band) * (44 + band * 7) * speed * scale;
    const ahead = [0, 52, 118][band] * speed * scale;
    return mix(start, end, w.stage === 'rise' ? gather(local) : drain(local)) - swell - ahead;
  }

  private drawWave() {
    const w = this.wave;
    if (!w) return;
    w.root.style.visibility = 'visible';
    if (calm.matches) {
      w.root.style.opacity = String(w.stage === 'rise' ? w.progress : w.stage === 'fall' ? 1 - w.progress : 1);
      return;
    }
    if (w.stage === 'hold') {
      w.body.style.clipPath = '';
      w.body.style.opacity = '1';
      return;
    }
    const rising = w.stage === 'rise';
    // In a surge the page's own text shows under the water at first, then sinks out of sight.
    w.body.style.opacity = rising && w.surge ? clamp(w.progress * 2.6 - 0.2).toFixed(2) : '1';
    setClip(w.body, this.below((i) => this.waveline(i, 0), 0, this.height + 2));
    // On its way down the crest melts into the page's own water.
    const base = (i: number) => Math.min(this.waveline(i, 0), rising ? Infinity : this.surfaceAt(i * this.step)) + 2;
    setClip(w.film, this.ribbon((i) => this.waveline(i, 1), base));
    setClip(w.foam, rising && !w.surge ? this.ribbon((i) => this.waveline(i, 2), (i) => this.waveline(i, 1) + 2) : '');
    const drift = rising ? 90 * (1 - gather(w.progress)) : 130 * drain(w.progress);
    w.card.style.transform = `translateY(${drift.toFixed(1)}px)`;
  }
}

/** A pool is choppy while it fills and for a moment after it's uncovered. */
const roughness = (pool: Pool) => (calm.matches ? 0 : 1 + pool.stir * 1.3 + Math.min(Math.abs(pool.speed) * 5, 2));

/** A smooth line through n points. */
function curve(n: number, x: (i: number) => number, y: (i: number) => number) {
  let px = x(0), py = y(0);
  let d = `M${px.toFixed(1)} ${py.toFixed(1)}`;
  for (let i = 1; i < n; i++) {
    const nx = x(i), ny = y(i);
    d += `Q${px.toFixed(1)} ${py.toFixed(1)} ${((px + nx) / 2).toFixed(1)} ${((py + ny) / 2).toFixed(1)}`;
    px = nx; py = ny;
  }
  return `${d}L${px.toFixed(1)} ${py.toFixed(1)}`;
}

const circle = (x: number, y: number, r: number) =>
  `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r.toFixed(1)} ${r.toFixed(1)} 0 1 1 ${(2 * r).toFixed(1)} 0a${r.toFixed(1)} ${r.toFixed(1)} 0 1 1 ${(-2 * r).toFixed(1)} 0Z`;

function setClip(el: HTMLElement, d: string) {
  el.style.visibility = d ? 'visible' : 'hidden';
  if (d) el.style.clipPath = `path("${d}")`;
}
