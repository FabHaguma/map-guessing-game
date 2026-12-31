import { geoProjection } from 'd3-geo';

// One projection for the whole game. At flatness 0 it is a globe seen from space
// (orthographic); at flatness 1 it is an equal-area map that keeps a continent's shapes
// honest out to its edges. Both measure distance outward from the centre of the view, so
// blending the two turns the globe into a flat continent as the camera flies in.

const RAD = Math.PI / 180;

// The visible angle grows as the globe unrolls. The curve keeps the rim from folding over.
export const clipAngleFor = (flatness) => 90 + 50 * flatness ** 1.5;

// Distance from the centre, in units of the globe's radius, of a point `angle` radians away.
export const radiusAt = (angle, flatness) =>
  (1 - flatness) * Math.sin(angle) + flatness * 2 * Math.sin(angle / 2);

function angleAt(radius, flatness) {
  const limit = clipAngleFor(flatness) * RAD;
  if (radius > radiusAt(limit, flatness)) return NaN;
  if (flatness === 0) return Math.asin(radius);
  if (flatness === 1) return 2 * Math.asin(radius / 2);
  let low = 0;
  let high = limit;
  for (let i = 0; i < 32; i++) {
    const mid = (low + high) / 2;
    if (radiusAt(mid, flatness) < radius) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

function raw(flatness) {
  const project = (lambda, phi) => {
    const cosPhi = Math.cos(phi);
    const stretch = flatness ? Math.sqrt(2 / (1 + cosPhi * Math.cos(lambda))) : 1;
    const k = 1 - flatness + flatness * stretch;
    return [k * cosPhi * Math.sin(lambda), k * Math.sin(phi)];
  };
  project.invert = (x, y) => {
    const radius = Math.hypot(x, y);
    if (radius < 1e-9) return [0, 0];
    const angle = angleAt(radius, flatness);
    const sin = Math.sin(angle);
    return [Math.atan2(x * sin, radius * Math.cos(angle)), Math.asin((y * sin) / radius)];
  };
  return project;
}

/** camera: { lon, lat, scale, flatness }; origin: the pixel the camera centre lands on. */
export function makeProjection({ lon, lat, scale, flatness }, [x, y]) {
  return geoProjection(raw(flatness))
    .rotate([-lon, -lat])
    .translate([x, y])
    .scale(scale)
    .clipAngle(clipAngleFor(flatness))
    .precision(0.6);
}
