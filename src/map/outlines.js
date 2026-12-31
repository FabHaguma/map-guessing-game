// Fast outline drawing. d3's projections handle every map ever drawn; this handles one (see
// projection.js), which lets a spinning globe redraw in a few milliseconds. Points are kept
// as positions on a unit sphere, so turning the globe is three multiplications per axis.
import { clipAngleFor, radiusAt } from './projection.js';

const RAD = Math.PI / 180;
const LONGEST_EDGE = Math.cos(3 * RAD); // longer edges get extra points so they curve

/** [[lon, lat], ...] -> [x, y, z, x, y, z, ...] on the unit sphere. */
export function toSphere(points) {
  const out = [];
  let last = null;
  for (const [lon, lat] of points) {
    const flat = Math.cos(lat * RAD);
    const next = [flat * Math.cos(lon * RAD), flat * Math.sin(lon * RAD), Math.sin(lat * RAD)];
    const dot = last ? last[0] * next[0] + last[1] * next[1] + last[2] * next[2] : 1;
    if (dot < LONGEST_EDGE) {
      const angle = Math.acos(Math.max(-1, dot));
      const steps = Math.ceil(angle / (3 * RAD));
      for (let i = 1; i < steps; i++) {
        const a = Math.sin((1 - i / steps) * angle) / Math.sin(angle);
        const b = Math.sin((i / steps) * angle) / Math.sin(angle);
        out.push(a * last[0] + b * next[0], a * last[1] + b * next[1], a * last[2] + b * next[2]);
      }
    }
    out.push(...next);
    last = next;
  }
  return new Float32Array(out);
}

export const ringsOf = (geometry) =>
  (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).flat().map(toSphere);

const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
export const GRATICULE = [
  ...range(-180, 165, 15).map((lon) => toSphere(range(-75, 75, 5).map((lat) => [lon, lat]))),
  ...range(-75, 75, 15).map((lat) => toSphere(range(-180, 180, 5).map((lon) => [lon, lat]))),
];

/**
 * Returns functions that add a closed ring, or an open line, to a path for this camera.
 * Points less than `minStep` pixels apart are merged.
 */
export function makeTracer({ lon, lat, scale, flatness }, [originX, originY], minStep) {
  const [sinLon, cosLon] = [Math.sin(lon * RAD), Math.cos(lon * RAD)];
  const [sinLat, cosLat] = [Math.sin(lat * RAD), Math.cos(lat * RAD)];
  const limit = clipAngleFor(flatness) * RAD;
  const horizon = Math.cos(limit);
  const rim = radiusAt(limit, flatness) * scale;

  // The view's own axes: right, up, and towards the player.
  const right = (v, i) => -sinLon * v[i] + cosLon * v[i + 1];
  const up = (v, i) => -sinLat * (cosLon * v[i] + sinLon * v[i + 1]) + cosLat * v[i + 2];
  const near = (v, i) => cosLat * (cosLon * v[i] + sinLon * v[i + 1]) + sinLat * v[i + 2];
  const stretch = (z) => scale * (1 - flatness + (flatness ? flatness * Math.sqrt(2 / (1 + z)) : 0));

  function ring(path, v) {
    let seen = false;
    for (let i = 0; i < v.length && !seen; i += 3) seen = near(v, i) >= horizon;
    if (!seen) return false;

    let count = 0;
    let lastX = 0;
    let lastY = 0;
    let lastAngle = null; // set while the outline is running round the far side
    const add = (x, y) => {
      if (count > 2 && Math.abs(x - lastX) < minStep && Math.abs(y - lastY) < minStep) return;
      if (count++) path.lineTo(x, y);
      else path.moveTo(x, y);
      lastX = x;
      lastY = y;
    };
    for (let i = 0; i < v.length; i += 3) {
      const x = right(v, i);
      const y = up(v, i);
      const z = near(v, i);
      if (z >= horizon) {
        const k = stretch(z);
        add(originX + k * x, originY - k * y);
        lastAngle = null;
        continue;
      }
      // Beyond the horizon: follow the rim instead, so the shape stays closed.
      const angle = Math.atan2(y, x);
      const from = lastAngle ?? angle;
      const turn = Math.atan2(Math.sin(angle - from), Math.cos(angle - from));
      const steps = Math.max(1, Math.ceil(Math.abs(turn) / 0.08));
      for (let s = 1; s <= steps; s++) {
        const a = from + (turn * s) / steps;
        add(originX + rim * Math.cos(a), originY - rim * Math.sin(a));
      }
      lastAngle = angle;
    }
    path.closePath();
    return true;
  }

  function line(path, v) {
    let drawing = false;
    for (let i = 0; i < v.length; i += 3) {
      const z = near(v, i);
      if (z < horizon) { drawing = false; continue; }
      const k = stretch(z);
      const x = originX + k * right(v, i);
      const y = originY - k * up(v, i);
      if (drawing) path.lineTo(x, y);
      else path.moveTo(x, y);
      drawing = true;
    }
  }

  return { ring, line };
}
