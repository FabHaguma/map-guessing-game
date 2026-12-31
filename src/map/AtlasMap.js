// The map itself: a canvas you can spin, pan and zoom, drawn from two levels of detail.
// It knows nothing about the rules. React hands it a scene (what is placed, what is asked)
// and it reports taps back through `onTap`.
import { geoDistance, geoInterpolate } from 'd3-geo';
import { feature } from 'topojson-client';
import borders from '../data/borders.js';
import { countryById } from '../data/countries.js';
import { regionById } from '../config/gameConfig.js';
import { GRATICULE, makeTracer, ringsOf } from './outlines.js';
import { clipAngleFor, makeProjection, radiusAt } from './projection.js';

const RAD = Math.PI / 180;
const MAX_SCALE = 14000;
const FONT = '"Bricolage Grotesque Variable", system-ui, sans-serif';

// Quick strokes while the map is moving, full detail once it settles. `detail` is the scale,
// in px per radian, beyond which the light outlines start to look crude.
const MOVING = { step: 1.6, join: 'bevel', detail: 1700 };
const SETTLED = { step: 0.45, join: 'round', detail: 620 };

const COLORS = {
  space: [13, 40, 50],
  sea: [30, 101, 115],
  seaLight: '#2f8492',
  seaDark: '#17505d',
  rim: 'rgba(150, 214, 218, 0.4)',
  graticule: 'rgba(214, 240, 238, 0.13)',
  shelf: '#3f94a0',
  land: '#f3e9d2',
  landHover: '#fffdf4',
  territory: '#a9c4bd',
  border: '#b7a47e',
  ink: '#17323b',
  paper: '#fbf5e6',
  wrong: '#d3392c',
  // Seven fills, handed out so that no two neighbours match.
  atlas: ['#ec7f5f', '#f2b84b', '#93bf78', '#d497b8', '#c0abdc', '#f3a79b', '#d1cb63'],
};

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const distance = (a, b) => geoDistance(a, b) / RAD;
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default class AtlasMap {
  constructor(canvas, { onTap }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    // The map without its moving parts, kept so that a pulse or a hover need not redraw it.
    this.base = document.createElement('canvas').getContext('2d');
    this.probe = document.createElement('canvas').getContext('2d'); // only ever asked what is inside a path
    this.onTap = onTap;
    this.camera = { lon: -30, lat: 10, scale: 200, flatness: 0 };
    this.insets = { top: 0, right: 0, bottom: 0, left: 0 };
    this.region = null;
    this.scene = { colored: new Set(), playable: new Set(), target: null };
    this.items = [];
    this.byId = new Map();
    this.detailed = false;
    this.effects = [];
    this.pointers = new Map();
    this.velocity = null;
    this.quality = SETTLED;
    this.movingDpr = 1; // rises on devices that keep up, see settle()
    this.frameTime = 16;
    this.movedAt = 0;
    this.hoverId = null;
    this.crosshair = false;
    this.abort = new AbortController();
    this.bind();
  }

  // ---------- data ----------

  setOutlines(topology) {
    const first = this.items.length === 0;
    const features = feature(topology, topology.objects.countries).features;
    if (first) {
      this.items = features.map((f) => {
        const { id, region, center, reach, size, color, territory, name } = f.properties;
        const country = countryById[id];
        return {
          id, region, center, reach, size, territory: Boolean(territory),
          island: !borders[id]?.length,
          name: country?.name ?? name, label: country?.short ?? name,
          fill: COLORS.atlas[color], low: ringsOf(f.geometry), high: null, show: 0,
        };
      });
      this.byId = new Map(this.items.map((item) => [item.id, item]));
      if (this.region) this.openRegion(this.region, { intro: true });
    } else {
      for (const f of features) this.byId.get(f.properties.id).high = ringsOf(f.geometry);
      this.detailed = true;
    }
    this.moved();
  }

  // ---------- what to show ----------

  setScene(scene) {
    this.scene = { ...this.scene, ...scene };
    this.baseStale = true;
    this.redraw();
  }

  openRegion(id, { intro = false } = {}) {
    this.region = id;
    if (!this.items.length || !this.width) return;
    this.home = this.homeCamera();
    const world = id === 'world';
    for (const item of this.items) item.wanted = world || item.region === id ? 1 : 0;
    if (intro && !reducedMotion()) {
      this.camera = { lon: this.home.lon - 110, lat: 5, scale: this.home.scale * 0.55, flatness: 0 };
    }
    this.flyTo(this.home, intro ? 1700 : 1300);
  }

  setInsets(insets) {
    const same = Object.keys(insets).every((side) => insets[side] === this.insets[side]);
    if (same) return;
    this.insets = insets;
    this.resize();
  }

  resize() {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = clientWidth;
    this.height = clientHeight;
    this.canvas.width = Math.round(clientWidth * this.dpr);
    this.canvas.height = Math.round(clientHeight * this.dpr);
    const { top, right, bottom, left } = this.insets;
    this.free = { width: Math.max(80, clientWidth - left - right), height: Math.max(80, clientHeight - top - bottom) };
    this.origin = [left + this.free.width / 2, top + this.free.height / 2];

    if (this.region && this.items.length) {
      const previous = this.home;
      if (!previous) this.openRegion(this.region, { intro: true });
      else {
        // Keep the player's view, but at the same zoom relative to the new size.
        this.home = this.homeCamera();
        const ratio = this.home.scale / previous.scale;
        this.camera = { ...this.camera, scale: this.camera.scale * ratio };
        if (this.flight) {
          this.flight.from = { ...this.flight.from, scale: this.flight.from.scale * ratio };
          this.flight.to = this.flight.isHome ? this.home : { ...this.flight.to, scale: this.flight.to.scale * ratio };
        }
      }
    }
    this.moved();
  }

  // The camera that fits the open region into the space the panels leave free.
  homeCamera() {
    const { width, height } = this.free;
    const { frame } = regionById[this.region];
    if (!frame) {
      return { lon: 15, lat: 15, scale: Math.min(width, height) * 0.48, flatness: 0, reach: 180 };
    }
    let [lon, lat] = frame[0];
    let box;
    for (let i = 0; i < 8; i++) {
      const projection = makeProjection({ lon, lat, scale: 1, flatness: 1 }, [0, 0]);
      const points = frame.map((point) => projection(point));
      const xs = points.map((p) => p[0]);
      const ys = points.map((p) => p[1]);
      box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      [lon, lat] = projection.invert([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]);
    }
    const scale = 0.94 * Math.min(width / (box[2] - box[0]), height / (box[3] - box[1]));
    const reach = Math.max(...frame.map((point) => distance([lon, lat], point)));
    return { lon, lat, scale, flatness: 1, reach };
  }

  isHome() {
    if (!this.home || this.flight) return true;
    const { lon, lat, scale } = this.camera;
    return Math.abs(scale / this.home.scale - 1) < 0.02 && distance([lon, lat], [this.home.lon, this.home.lat]) < 2;
  }

  goHome() {
    if (this.home) this.flyTo(this.home, 800);
  }

  /** Brings a country into view, close enough to see its shape and its neighbours. */
  showCountry(id) {
    const item = this.byId.get(id);
    if (!item || !this.home) return;
    const room = Math.min(this.free.width, this.free.height);
    const scale = clamp((room * 0.16) / (Math.max(item.size, 0.35) * RAD), this.home.scale, MAX_SCALE * 0.5);
    this.flyTo({ ...this.home, lon: item.center[0], lat: clamp(item.center[1], -75, 75), scale }, 1000);
  }

  flyTo(camera, duration) {
    this.velocity = null;
    const from = { ...this.camera };
    const to = { lon: camera.lon, lat: camera.lat, scale: camera.scale, flatness: camera.flatness };
    const span = distance([from.lon, from.lat], [to.lon, to.lat]);
    this.flight = {
      from, to, span, start: performance.now(), isHome: camera === this.home,
      duration: reducedMotion() ? 0 : duration,
      path: geoInterpolate([from.lon, from.lat], [to.lon, to.lat]),
    };
    this.moved();
  }

  zoomBy(factor, at = this.origin) {
    this.flight = null;
    const before = this.unproject(at);
    const scale = clamp(this.camera.scale * factor, this.home.scale * 0.7, MAX_SCALE);
    this.camera = { ...this.camera, scale };
    this.moved();
    // Slide the map so that whatever was under the pointer stays under it.
    const after = this.unproject(at);
    if (before && after) this.turnBy(after[0] - before[0], after[1] - before[1]);
  }

  turnBy(dLon, dLat) {
    const turn = ((dLon + 540) % 360) - 180;
    let lon = this.camera.lon - turn;
    let lat = clamp(this.camera.lat - dLat, -82, 82);
    if (this.region !== 'world' && this.home) {
      const home = [this.home.lon, this.home.lat];
      const away = distance(home, [lon, lat]);
      if (away > this.home.reach) [lon, lat] = geoInterpolate(home, [lon, lat])(this.home.reach / away);
    }
    this.camera = { ...this.camera, lon, lat };
    this.moved();
  }

  panBy(dx, dy) {
    const { scale, lat } = this.camera;
    this.turnBy(dx / (scale * RAD * Math.max(0.35, Math.cos(lat * RAD))), -dy / (scale * RAD));
  }

  // ---------- effects ----------

  /** Floods a country with its colour, spreading from where it was tapped. */
  celebrate(id, at, text) {
    const item = this.byId.get(id);
    if (!item) return;
    const point = at ? this.unproject(at) : null;
    this.addEffect({ kind: 'ink', id, point: point ?? item.center, text, duration: 1100 });
  }

  reject(id, at) {
    const item = this.byId.get(id);
    if (item) this.addEffect({ kind: 'wrong', id, point: (at && this.unproject(at)) ?? item.center, text: `That’s ${item.name}`, duration: 1900 });
  }

  addEffect(effect) {
    this.effects = this.effects.filter((e) => e.kind !== effect.kind);
    this.effects.push({ ...effect, start: performance.now() });
    this.redraw();
  }

  // ---------- finding what was tapped ----------

  unproject(point) {
    const place = this.projection?.invert(point);
    return place && Number.isFinite(place[0]) && Number.isFinite(place[1]) ? place : null;
  }

  /** The country at a pixel. `slack` is how far a finger may miss, in pixels. */
  pick([x, y], slack = 0) {
    if (!this.projection || !this.items.length) return null;
    if (this.stale) this.project();
    const ring = this.rings
      .map((r) => ({ id: r.item.id, gap: Math.hypot(r.x - x, r.y - y), limit: r.radius + (r.item.island ? slack : 0) }))
      .filter((r) => r.gap <= r.limit)
      .sort((a, b) => a.gap - b.gap)[0];
    if (ring) return ring.id;

    const direct = this.countryAt([x, y]);
    if (direct || !slack) return direct;
    for (const radius of [slack / 2, slack]) {
      for (let i = 0; i < 8; i++) {
        const angle = (i * Math.PI) / 4;
        const near = this.countryAt([x + radius * Math.cos(angle), y + radius * Math.sin(angle)]);
        if (near) return near;
      }
    }
    return null;
  }

  countryAt([x, y]) {
    if (!this.unproject([x, y])) return null; // off the edge of the globe
    return this.visible.find((item) => item.wanted && this.probe.isPointInPath(item.path, x, y))?.id ?? null;
  }

  hoverAt(point, slack = 0) {
    const id = point ? this.pick(point, slack) : null;
    if (id === this.hoverId) return;
    this.hoverId = id;
    this.redraw();
  }

  // ---------- input ----------

  bind() {
    const { canvas } = this;
    const on = (target, type, handler, options = {}) =>
      target.addEventListener(type, handler, { ...options, signal: this.abort.signal });
    const at = (event) => {
      const box = canvas.getBoundingClientRect();
      return [event.clientX - box.left, event.clientY - box.top];
    };

    on(canvas, 'pointerdown', (event) => {
      if (event.button) return;
      canvas.setPointerCapture(event.pointerId);
      const point = at(event);
      this.pointers.set(event.pointerId, point);
      this.flight = null;
      this.velocity = null;
      this.crosshair = false;
      // A second finger means a pinch, which must never end as a tap.
      this.press = this.pointers.size === 1 ? { point, moved: false } : null;
      this.trail = [{ point, time: event.timeStamp }];
    });

    on(canvas, 'pointermove', (event) => {
      const point = at(event);
      const last = this.pointers.get(event.pointerId);
      if (!last) {
        if (event.pointerType === 'mouse') this.hoverAt(point);
        return;
      }
      if (this.pointers.size === 1) {
        if (this.press && !this.press.moved) {
          const travelled = Math.hypot(point[0] - this.press.point[0], point[1] - this.press.point[1]);
          if (travelled < (event.pointerType === 'mouse' ? 4 : 9)) return;
          this.press.moved = true;
          this.hoverAt(null);
        }
        this.pointers.set(event.pointerId, point);
        this.panBy(point[0] - last[0], point[1] - last[1]);
        this.trail = [...this.trail.filter((t) => event.timeStamp - t.time < 90), { point, time: event.timeStamp }];
      } else if (this.pointers.size === 2) {
        const other = [...this.pointers].find(([id]) => id !== event.pointerId)[1];
        const spread = (a) => Math.hypot(a[0] - other[0], a[1] - other[1]);
        const middle = (a) => [(a[0] + other[0]) / 2, (a[1] + other[1]) / 2];
        const [from, to] = [middle(last), middle(point)];
        this.pointers.set(event.pointerId, point);
        this.panBy(to[0] - from[0], to[1] - from[1]);
        this.zoomBy(spread(point) / Math.max(1, spread(last)), to);
      }
    });

    const release = (event) => {
      if (!this.pointers.delete(event.pointerId)) return;
      const { press } = this;
      if (this.pointers.size) return;
      this.press = null;
      if (event.type === 'pointercancel' || !press) return;
      if (!press.moved) {
        this.tapAt(press.point, event.pointerType === 'mouse' ? 3 : 14);
        return;
      }
      const first = this.trail[0];
      const last = this.trail[this.trail.length - 1];
      const time = event.timeStamp - first.time;
      if (time > 15 && event.timeStamp - last.time < 60 && !reducedMotion()) {
        this.velocity = [(last.point[0] - first.point[0]) / time, (last.point[1] - first.point[1]) / time];
        this.redraw();
      }
    };
    on(canvas, 'pointerup', release);
    on(canvas, 'pointercancel', release);
    on(canvas, 'pointerleave', () => this.hoverAt(null));

    on(canvas, 'wheel', (event) => {
      event.preventDefault();
      if (!this.home) return;
      const lines = event.deltaMode === 1 ? 16 : 1;
      this.zoomBy(Math.exp(-clamp(event.deltaY * lines, -160, 160) * (event.ctrlKey ? 0.01 : 0.0022)), at(event));
    }, { passive: false });

    on(canvas, 'keydown', (event) => {
      const step = 60;
      const actions = {
        ArrowLeft: () => this.panBy(step, 0),
        ArrowRight: () => this.panBy(-step, 0),
        ArrowUp: () => this.panBy(0, step),
        ArrowDown: () => this.panBy(0, -step),
        '+': () => this.zoomBy(1.4),
        '=': () => this.zoomBy(1.4),
        '-': () => this.zoomBy(1 / 1.4),
        0: () => this.goHome(),
        Enter: () => this.tapAt(this.origin, 6),
        ' ': () => this.tapAt(this.origin, 6),
      };
      const action = actions[event.key];
      if (!action || !this.home || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      this.flight = null;
      this.crosshair = true;
      action();
      this.hoverAt(this.origin, 6);
    });
    on(canvas, 'blur', () => { this.crosshair = false; this.redraw(); });

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);

    // Labels drawn before the typeface arrived would otherwise keep the fallback one.
    document.fonts?.ready.then(() => { this.baseStale = true; this.redraw(); });
  }

  tapAt(point, slack) {
    const id = this.pick(point, slack);
    if (id) this.onTap(id, point);
  }

  destroy() {
    this.abort.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.destroyed = true;
  }

  // ---------- drawing ----------

  moved() {
    this.stale = true; // outlines must be traced again
    this.baseStale = true;
    this.movedAt = performance.now();
    if (this.width) this.projection = makeProjection(this.camera, this.origin);
    this.redraw();
  }

  redraw() {
    if (!this.frame && !this.destroyed) this.frame = requestAnimationFrame((now) => this.tick(now));
  }

  tick(now) {
    this.frame = null;
    if (!this.width || !this.items.length) return;
    let busy = false;
    const elapsed = Math.min(50, now - (this.lastTick ?? now - 16));
    this.lastTick = now;
    if (this.quality === MOVING) this.frameTime = mix(this.frameTime, elapsed, 0.15);

    if (this.flight) {
      const { from, to, start, duration, path, span } = this.flight;
      const t = duration ? clamp((now - start) / duration, 0, 1) : 1;
      const e = ease(t);
      const [lon, lat] = path(e);
      // Long trips pull back a little on the way, so the globe is seen turning.
      const dip = 1 - 0.35 * Math.min(1, span / 70) * Math.sin(Math.PI * e);
      this.camera = {
        lon, lat,
        scale: from.scale ** (1 - e) * to.scale ** e * dip,
        flatness: mix(from.flatness, to.flatness, e),
      };
      if (t === 1) { this.camera = { ...to }; this.flight = null; } else busy = true;
      this.moved();
    }

    if (this.velocity) {
      const [vx, vy] = this.velocity;
      this.panBy(vx * elapsed, vy * elapsed);
      const slow = Math.exp(-elapsed / 260);
      this.velocity = Math.hypot(vx, vy) * slow > 0.02 ? [vx * slow, vy * slow] : null;
      busy ||= Boolean(this.velocity);
    }

    for (const item of this.items) {
      if (item.show === item.wanted) continue;
      const step = reducedMotion() ? 1 : elapsed / 550;
      item.show = item.wanted > item.show ? Math.min(1, item.show + step) : Math.max(0, item.show - step);
      this.stale = true;
      this.baseStale = true;
      busy = true;
    }

    this.effects = this.effects.filter((e) => now - e.start < e.duration);
    if (this.effects.length || this.scene.target) busy = true;

    const quality = this.flight || this.velocity || now - this.movedAt < 120 ? MOVING : SETTLED;
    if (quality === MOVING) busy = true; // so that it comes back to settle
    if (quality !== this.quality) {
      if (quality === SETTLED) this.settle();
      this.quality = quality;
      this.stale = true;
      this.baseStale = true;
    }
    if (this.stale) this.project();
    if (this.baseStale) this.drawBase();
    this.draw(now);
    if (busy) this.redraw();
  }

  // After each movement, trade sharpness for smoothness according to how that one went.
  settle() {
    if (this.frameTime < 19) this.movingDpr = Math.min(2, this.movingDpr + 0.25);
    else if (this.frameTime > 25) this.movingDpr = Math.max(1, this.movingDpr - 0.25);
  }

  // Traces every visible outline once. Colour changes then reuse the result.
  project() {
    this.stale = false;
    const { camera, projection, width, height } = this;
    const trace = makeTracer(camera, this.origin, this.quality.step);
    const corner = Math.hypot(Math.max(this.origin[0], width - this.origin[0]), Math.max(this.origin[1], height - this.origin[1]));
    // How far from the centre of the view, in degrees, anything on screen can be.
    let view = clipAngleFor(camera.flatness);
    for (let angle = 2; angle < view; angle += 2) {
      if (radiusAt(angle * RAD, camera.flatness) * camera.scale > corner) { view = angle; break; }
    }
    const middle = [camera.lon, camera.lat];
    const fine = this.detailed && camera.scale > this.quality.detail;
    this.visible = [];
    this.rings = [];

    for (const item of this.items) {
      item.path = null;
      if (!item.show) continue;
      const away = distance(item.center, middle);
      if (away > view + item.reach) continue;
      const path = new Path2D();
      let seen = false;
      for (const ring of (fine && item.high) || item.low) seen = trace.ring(path, ring) || seen;
      if (!seen) continue;
      item.path = path;
      item.radius = item.size * RAD * camera.scale;
      item.spot = away < Math.min(view, clipAngleFor(camera.flatness) - 4) ? projection(item.center) : null;
      this.visible.push(item);
    }
    this.graticule = new Path2D();
    for (const line of GRATICULE) trace.line(this.graticule, line);
    this.placeRings();
  }

  // Countries too small to see or tap get a ring, but only while they can be asked for.
  placeRings() {
    this.rings = this.visible
      .filter((item) => item.spot && item.size < 0.9 && item.radius < 9 && item.wanted && this.scene.playable.has(item.id))
      .map((item) => ({ item, x: item.spot[0], y: item.spot[1], radius: item.island ? 9 : 7 }));
  }

  fillFor(item) {
    if (item.territory) return COLORS.territory;
    if (this.scene.colored.has(item.id)) return item.fill;
    return COLORS.land;
  }

  drawBase() {
    this.baseStale = false;
    const { base: ctx, camera } = this;
    const globe = 1 - camera.flatness;
    const dpr = this.quality === MOVING ? Math.min(this.dpr, this.movingDpr) : this.dpr;
    const [width, height] = [Math.round(this.width * dpr), Math.round(this.height * dpr)];
    if (ctx.canvas.width !== width || ctx.canvas.height !== height) Object.assign(ctx.canvas, { width, height });
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = this.quality.join;
    ctx.globalAlpha = 1;
    const back = COLORS.space.map((c, i) => Math.round(mix(c, COLORS.sea[i], camera.flatness)));
    ctx.fillStyle = `rgb(${back.join(',')})`;
    ctx.fillRect(0, 0, this.width, this.height);
    if (globe > 0.01) this.drawGlobe(globe);
    ctx.strokeStyle = COLORS.graticule;
    ctx.lineWidth = 1;
    ctx.stroke(this.graticule);

    // Countries that look the same are painted together, which is far quicker than one by one.
    const fades = new Map();
    for (const item of this.visible) {
      if (!fades.has(item.show)) fades.set(item.show, { land: new Path2D(), fills: new Map() });
      const { land, fills } = fades.get(item.show);
      const fill = this.fillFor(item);
      if (!fills.has(fill)) fills.set(fill, new Path2D());
      land.addPath(item.path);
      fills.get(fill).addPath(item.path);
    }
    for (const [alpha, { land, fills }] of fades) {
      ctx.globalAlpha = alpha;
      // A pale shelf hugging every coast, the way printed atlases draw shallow water.
      ctx.strokeStyle = COLORS.shelf;
      ctx.lineWidth = clamp(camera.scale / 90, 3, 9);
      ctx.stroke(land);
      for (const [fill, path] of fills) {
        ctx.fillStyle = fill;
        ctx.fill(path);
      }
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = clamp(camera.scale / 700, 0.6, 1.4);
      ctx.stroke(land);
    }
    ctx.globalAlpha = 1;
    this.placeRings();
    for (const ring of this.rings) this.drawRing(ctx, ring);
    this.drawLabels(ctx);
  }

  draw(now) {
    const { ctx, dpr } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(this.base.canvas, 0, 0, this.width, this.height);
    ctx.lineJoin = 'round';

    const hovered = this.byId.get(this.hoverId);
    if (hovered?.path && !hovered.territory) {
      if (!this.scene.colored.has(hovered.id)) {
        ctx.fillStyle = COLORS.landHover;
        ctx.fill(hovered.path);
      }
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 1.8;
      ctx.stroke(hovered.path);
      const ring = this.rings.find((r) => r.item === hovered);
      if (ring) this.drawRing(ctx, ring);
    }
    for (const effect of this.effects) this.drawFill(effect, (now - effect.start) / effect.duration);
    if (this.scene.target) this.drawTarget(now);
    for (const effect of this.effects) this.drawCaption(effect, (now - effect.start) / effect.duration);
    if (this.crosshair) this.drawCrosshair();
  }

  drawGlobe(alpha) {
    const { base: ctx, camera } = this;
    const [x, y] = this.origin;
    const radius = radiusAt(clipAngleFor(camera.flatness) * RAD, camera.flatness) * camera.scale;
    ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(x, y, radius * 0.96, x, y, radius * 1.12);
    glow.addColorStop(0, COLORS.rim);
    glow.addColorStop(1, 'rgba(150, 214, 218, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this.width, this.height);
    const water = ctx.createRadialGradient(x - radius * 0.35, y - radius * 0.4, radius * 0.1, x, y, radius);
    water.addColorStop(0, COLORS.seaLight);
    water.addColorStop(1, COLORS.seaDark);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    // The disc and the flat sea meet in the middle of the flight, so neither pops.
    ctx.globalAlpha = Math.min(1, alpha * 1.6);
    ctx.fillStyle = water;
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  drawRing(ctx, { item, x, y, radius }) {
    ctx.globalAlpha = item.show;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    const colored = this.scene.colored.has(item.id);
    ctx.fillStyle = colored ? item.fill : item.id === this.hoverId ? COLORS.landHover : 'rgba(251, 245, 230, 0.35)';
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = COLORS.paper;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawFill(effect, t) {
    const item = this.byId.get(effect.id);
    if (!item?.path) return;
    const { ctx } = this;
    if (effect.kind === 'wrong') {
      ctx.globalAlpha = clamp((1 - t) * 1.6, 0, 1);
      ctx.fillStyle = COLORS.wrong;
      ctx.fill(item.path);
      ctx.globalAlpha = 1;
      return;
    }
    const spread = clamp(t * 1.7, 0, 1);
    const center = this.projection(effect.point);
    if (!center || spread === 1) return;
    // The country already has its colour; cover the part the ink has not reached yet.
    const reach = Math.max(24, item.radius * 2.2) * (1 - (1 - spread) ** 2);
    ctx.save();
    ctx.clip(item.path);
    ctx.beginPath();
    ctx.rect(0, 0, this.width, this.height);
    ctx.arc(center[0], center[1], reach, 0, 2 * Math.PI, true);
    ctx.fillStyle = COLORS.land;
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = COLORS.border;
    ctx.stroke(item.path);
  }

  drawLabels(ctx) {
    const taken = [];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelled = this.visible
      .filter((item) => item.spot && item.show === 1 && this.scene.colored.has(item.id))
      .sort((a, b) => b.size - a.size);
    for (const item of labelled) {
      const size = clamp(item.radius * 0.24, 10.5, 17);
      ctx.font = `600 ${size}px ${FONT}`;
      const half = ctx.measureText(item.label).width / 2;
      const [x, spotY] = item.spot;
      const ringed = item.size < 0.9;
      // Small islands carry their name underneath, once there is room around them.
      if (ringed ? this.camera.scale < 1400 : half > item.radius * 0.95) continue;
      const y = ringed ? spotY + Math.max(9, item.radius) + size * 0.8 : spotY;
      const box = [x - half - 3, y - size * 0.65, x + half + 3, y + size * 0.65];
      if (taken.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      taken.push(box);
      ctx.strokeStyle = 'rgba(253, 248, 235, 0.8)';
      ctx.lineWidth = 3;
      ctx.strokeText(item.label, x, y);
      ctx.fillStyle = COLORS.ink;
      ctx.fillText(item.label, x, y);
    }
  }

  // The country being asked about in "Name it", shown after too many misses, or explored.
  drawTarget(now) {
    const item = this.byId.get(this.scene.target);
    if (!item?.path) return;
    const { ctx } = this;
    const beat = reducedMotion() ? 0.5 : (now % 1500) / 1500;
    if (!this.scene.colored.has(item.id)) {
      ctx.fillStyle = COLORS.ink;
      ctx.fill(item.path);
    }
    ctx.strokeStyle = this.scene.colored.has(item.id) ? COLORS.ink : COLORS.paper;
    ctx.lineWidth = 2.6;
    ctx.stroke(item.path);
    if (!item.spot) return;
    ctx.beginPath();
    ctx.arc(item.spot[0], item.spot[1], Math.max(12, Math.min(item.radius, 90)) + beat * 26, 0, 2 * Math.PI);
    ctx.strokeStyle = COLORS.paper;
    ctx.globalAlpha = 1 - beat;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  drawCaption(effect, t) {
    if (!effect.text) return;
    const { ctx } = this;
    const spot = this.projection(effect.point);
    if (!spot || spot[0] < 0 || spot[1] < 0 || spot[0] > this.width || spot[1] > this.height) return;
    const wrong = effect.kind === 'wrong';
    ctx.font = `700 ${wrong ? 14 : 22}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.globalAlpha = clamp((1 - t) * 3, 0, 1);
    const half = ctx.measureText(effect.text).width / 2;
    const x = clamp(spot[0], half + 16, this.width - half - 16);
    const y = Math.max(this.insets.top + 20, spot[1] - (wrong ? 30 : 26 + 34 * (1 - (1 - t) ** 3)));
    if (wrong) {
      ctx.fillStyle = COLORS.ink;
      ctx.beginPath();
      ctx.roundRect(x - half - 11, y - 14, half * 2 + 22, 28, 14);
      ctx.fill();
      ctx.fillStyle = COLORS.paper;
    } else {
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 5;
      ctx.strokeText(effect.text, x, y);
      ctx.fillStyle = COLORS.paper;
    }
    ctx.fillText(effect.text, x, y);
    ctx.globalAlpha = 1;
  }

  drawCrosshair() {
    const { ctx } = this;
    const [x, y] = this.origin;
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.moveTo(x + dx * 5, y + dy * 5);
      ctx.lineTo(x + dx * 15, y + dy * 15);
    }
    ctx.strokeStyle = COLORS.paper;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
