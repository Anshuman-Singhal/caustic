// Minimal 2D vector math. Vectors are plain {x, y} objects so scenes stay
// trivially serializable to JSON and the same code runs in Node and the
// browser without a build step.

export interface Vec {
  x: number;
  y: number;
}

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => vec(a.x + b.x, a.y + b.y);
export const sub = (a: Vec, b: Vec): Vec => vec(a.x - b.x, a.y - b.y);
export const scale = (a: Vec, s: number): Vec => vec(a.x * s, a.y * s);
export const dot = (a: Vec, b: Vec): Vec => a.x * b.x + a.y * b.y;
export const cross = (a: Vec, b: Vec): Vec => a.x * b.y - a.y * b.x;
export const length = (a: Vec): number => Math.hypot(a.x, a.y);

export function normalize(a: Vec): Vec {
  const len = length(a);
  if (len === 0) throw new Error("cannot normalize a zero vector");
  return scale(a, 1 / len);
}

/** Unit vector at an angle in degrees. Screen coordinates: y grows downward. */
export function fromAngle(deg: number): Vec {
  const rad = (deg * Math.PI) / 180;
  return vec(Math.cos(rad), Math.sin(rad));
}

export function angleOf(a: Vec): number {
  return (Math.atan2(a.y, a.x) * 180) / Math.PI;
}

/** Perpendicular unit vector, rotated 90 degrees clockwise on screen. */
export const perp = (a: Vec): Vec => vec(-a.y, a.x);

/**
 * Reflect unit direction d off a surface with unit normal n.
 * The normal may point either way; the formula is sign-invariant.
 */
export function reflect(d: Vec, n: Vec): Vec {
  return normalize(sub(d, scale(n, 2 * dot(d, n))));
}

/**
 * Refract unit direction d across an interface.
 *
 * `n` must be the unit normal pointing against the incoming ray
 * (dot(d, n) < 0), `eta` is n1 / n2, the ratio of refractive indices.
 * Returns null on total internal reflection, which is exactly the case
 * where Snell's law would need sin(theta2) > 1.
 *
 * This is the vector form of Snell's law: the tangential component of the
 * direction scales by eta, and the normal component is whatever length is
 * left over to keep the result a unit vector.
 */
export function refract(d: Vec, n: Vec, eta: number): Vec | null {
  const cosI = -dot(d, n);
  const sin2T = eta * eta * (1 - cosI * cosI);
  if (sin2T > 1) return null; // total internal reflection
  const cosT = Math.sqrt(1 - sin2T);
  return normalize(add(scale(d, eta), scale(n, eta * cosI - cosT)));
}

export interface RayHit {
  /** Distance along the ray to the intersection. */
  t: number;
  /** Position along the segment, 0 at a and 1 at b. */
  u: number;
  point: Vec;
}

/**
 * Intersect ray origin + t * dir (dir unit length) with segment a-b.
 * Returns null for parallel rays and for hits behind the origin or beyond
 * the segment ends. `minT` rejects the surface the ray just left, which
 * would otherwise immediately re-intersect itself.
 */
export function raySegment(origin: Vec, dir: Vec, a: Vec, b: Vec, minT = 1e-6): RayHit | null {
  const edge = sub(b, a);
  const denom = cross(dir, edge);
  if (Math.abs(denom) < 1e-12) return null; // parallel
  const ao = sub(a, origin);
  const t = cross(ao, edge) / denom;
  const u = cross(ao, dir) / denom;
  if (t < minT || u < 0 || u > 1) return null;
  return { t, u, point: add(origin, scale(dir, t)) };
}

/** Even-odd point-in-polygon test, used to decide which side of a glass
 *  boundary a ray is coming from. */
export function pointInPolygon(p: Vec, polygon: Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    const crosses = a.y > p.y !== b.y > p.y;
    if (crosses) {
      const xAtY = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      if (p.x < xAtY) inside = !inside;
    }
  }
  return inside;
}
