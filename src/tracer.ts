// The ray tracer. Recursive, branching, and energy-accounted.
//
// At a glass interface a ray does not choose between reflecting and
// refracting: it does both, splitting its intensity by the Fresnel
// reflectance. That one decision is what makes the droplet preset work
// (the rainbow is the weak internal reflection), what puts a faint ghost
// beam off the front face of the lens, and what makes total internal
// reflection fall out naturally when the Fresnel term reaches 1.
//
// Branches die when their intensity drops below a cutoff or the depth cap
// hits, and every death is booked into the energy ledger, so the stats can
// prove that screen + escaped + absorbed + truncated = emitted. A tracer
// that quietly loses energy is a tracer whose screen brightness lies.

import {
  AIR_INDEX,
  WHITE_SPECTRUM_NM,
  fresnelReflectance,
  refractiveIndex,
} from "./optics.ts";
import type { Element, Emitter, Scene } from "./scene.ts";
import {
  add,
  fromAngle,
  normalize,
  perp,
  pointInPolygon,
  raySegment,
  reflect,
  refract,
  scale,
  sub,
  vec,
  type Vec,
} from "./vec.ts";

export interface TracedSegment {
  from: Vec;
  to: Vec;
  wavelengthNm: number;
  intensity: number;
}

export interface ScreenHit {
  screenId: string;
  /** Position along the screen, 0 at a and 1 at b. */
  u: number;
  point: Vec;
  wavelengthNm: number;
  intensity: number;
}

export interface EnergyLedger {
  emitted: number;
  screen: number;
  escaped: number;
  absorbed: number;
  truncated: number;
}

export interface TraceResult {
  segments: TracedSegment[];
  screenHits: ScreenHit[];
  energy: EnergyLedger;
  /** Deepest recursion reached, useful for sanity-checking mirror scenes. */
  maxDepthReached: number;
}

export interface TraceOptions {
  /** "white" samples the visible spectrum; a number is a single wavelength. */
  light: "white" | number;
  maxDepth?: number;
  intensityCutoff?: number;
  /** Override the emitter angle, used by the UI slider and CLI flag. */
  angleOffsetDeg?: number;
  /** Override the geometric ray count. */
  rayCount?: number;
}

interface PendingRay {
  origin: Vec;
  dir: Vec;
  wavelengthNm: number;
  intensity: number;
  depth: number;
}

const DEFAULT_MAX_DEPTH = 14;
const DEFAULT_CUTOFF = 0.0015;
/** Rays spawn a hair past the surface they left so they do not re-hit it. */
const SURFACE_EPSILON = 0.01;

function emitterRays(emitter: Emitter, options: TraceOptions): PendingRay[] {
  const wavelengths = options.light === "white" ? WHITE_SPECTRUM_NM : [options.light];
  const count = options.rayCount ?? emitter.rayCount;
  const angle = emitter.angleDeg + (options.angleOffsetDeg ?? 0);
  const rays: PendingRay[] = [];
  // Each geometric ray carries intensity 1, split evenly across wavelengths,
  // so white and single-color runs have comparable total energy.
  const perRay = 1 / wavelengths.length;
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1);
    let origin: Vec;
    let dir: Vec;
    if (emitter.kind === "fan") {
      origin = emitter.origin;
      dir = fromAngle(angle + (frac - 0.5) * emitter.spreadDeg);
    } else {
      dir = fromAngle(angle);
      const offset = (frac - 0.5) * emitter.width;
      origin = add(emitter.origin, scale(perp(dir), offset));
    }
    for (const wavelengthNm of wavelengths) {
      rays.push({ origin, dir, wavelengthNm, intensity: perRay, depth: 0 });
    }
  }
  return rays;
}

interface SurfaceHit {
  t: number;
  u: number;
  point: Vec;
  element: Element;
  /** For glass: which polygon edge was hit. */
  edgeIndex?: number;
}

function nearestHit(scene: Scene, origin: Vec, dir: Vec): SurfaceHit | null {
  let best: SurfaceHit | null = null;
  for (const element of scene.elements) {
    if (element.kind === "glass") {
      const poly = element.polygon;
      for (let i = 0; i < poly.length; i++) {
        const hit = raySegment(origin, dir, poly[i], poly[(i + 1) % poly.length], SURFACE_EPSILON);
        if (hit && (!best || hit.t < best.t)) {
          best = { ...hit, element, edgeIndex: i };
        }
      }
    } else {
      const hit = raySegment(origin, dir, element.a, element.b, SURFACE_EPSILON);
      if (hit && (!best || hit.t < best.t)) {
        best = { ...hit, element };
      }
    }
  }
  return best;
}

/** Where a ray leaves the world box, for drawing and energy bookkeeping. */
function exitPoint(scene: Scene, origin: Vec, dir: Vec): Vec {
  let t = Infinity;
  if (dir.x > 1e-9) t = Math.min(t, (scene.width - origin.x) / dir.x);
  if (dir.x < -1e-9) t = Math.min(t, -origin.x / dir.x);
  if (dir.y > 1e-9) t = Math.min(t, (scene.height - origin.y) / dir.y);
  if (dir.y < -1e-9) t = Math.min(t, -origin.y / dir.y);
  if (!Number.isFinite(t) || t < 0) t = 0;
  return add(origin, scale(dir, t));
}

export function trace(scene: Scene, options: TraceOptions): TraceResult {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const cutoff = options.intensityCutoff ?? DEFAULT_CUTOFF;
  const segments: TracedSegment[] = [];
  const screenHits: ScreenHit[] = [];
  const energy: EnergyLedger = { emitted: 0, screen: 0, escaped: 0, absorbed: 0, truncated: 0 };
  let maxDepthReached = 0;

  // Explicit stack instead of recursion: branching factor 2 at every glass
  // face makes call depth a liability, and the stack makes the order of
  // segment emission deterministic.
  const stack = emitterRays(scene.emitter, options);
  energy.emitted = stack.reduce((sum, ray) => sum + ray.intensity, 0);

  while (stack.length > 0) {
    const ray = stack.pop() as PendingRay;
    maxDepthReached = Math.max(maxDepthReached, ray.depth);
    if (ray.intensity < cutoff || ray.depth > maxDepth) {
      energy.truncated += ray.intensity;
      continue;
    }

    const hit = nearestHit(scene, ray.origin, ray.dir);
    if (!hit) {
      segments.push({
        from: ray.origin,
        to: exitPoint(scene, ray.origin, ray.dir),
        wavelengthNm: ray.wavelengthNm,
        intensity: ray.intensity,
      });
      energy.escaped += ray.intensity;
      continue;
    }

    segments.push({
      from: ray.origin,
      to: hit.point,
      wavelengthNm: ray.wavelengthNm,
      intensity: ray.intensity,
    });

    const element = hit.element;
    if (element.kind === "screen") {
      screenHits.push({
        screenId: element.id,
        u: hit.u,
        point: hit.point,
        wavelengthNm: ray.wavelengthNm,
        intensity: ray.intensity,
      });
      energy.screen += ray.intensity;
      continue;
    }
    if (element.kind === "blocker") {
      energy.absorbed += ray.intensity;
      continue;
    }
    if (element.kind === "mirror") {
      const edge = sub(element.b, element.a);
      const normal = normalize(vec(-edge.y, edge.x));
      const reflectivity = element.reflectivity ?? 0.95;
      energy.absorbed += ray.intensity * (1 - reflectivity);
      stack.push({
        origin: add(hit.point, scale(ray.dir, -SURFACE_EPSILON)),
        dir: reflect(ray.dir, normal),
        wavelengthNm: ray.wavelengthNm,
        intensity: ray.intensity * reflectivity,
        depth: ray.depth + 1,
      });
      continue;
    }

    // Glass interface. Which medium is the ray leaving? Test a point just
    // behind the hit against the polygon. This assumes glass elements do
    // not overlap each other, which every preset respects; overlapping
    // glass would need a medium stack (see ARCHITECTURE.md).
    const poly = element.polygon;
    const edgeStart = poly[hit.edgeIndex as number];
    const edgeEnd = poly[(hit.edgeIndex as number) + 1 === poly.length ? 0 : (hit.edgeIndex as number) + 1];
    const edge = sub(edgeEnd, edgeStart);
    let normal = normalize(vec(-edge.y, edge.x));
    // Orient the normal against the incoming ray.
    if (normal.x * ray.dir.x + normal.y * ray.dir.y > 0) normal = scale(normal, -1);

    const behind = add(hit.point, scale(ray.dir, -0.05));
    const insideGlass = pointInPolygon(behind, poly);
    const glassIndex = refractiveIndex(element.material, ray.wavelengthNm);
    const n1 = insideGlass ? glassIndex : AIR_INDEX;
    const n2 = insideGlass ? AIR_INDEX : glassIndex;

    const cosI = -(ray.dir.x * normal.x + ray.dir.y * normal.y);
    const reflectance = fresnelReflectance(n1, n2, cosI);
    const spawnOrigin = add(hit.point, scale(ray.dir, -SURFACE_EPSILON));

    // Reflected branch (always exists, even if faint).
    if (reflectance > 0) {
      stack.push({
        origin: spawnOrigin,
        dir: reflect(ray.dir, normal),
        wavelengthNm: ray.wavelengthNm,
        intensity: ray.intensity * reflectance,
        depth: ray.depth + 1,
      });
    }
    // Refracted branch, unless total internal reflection eats it.
    const refracted = refract(ray.dir, normal, n1 / n2);
    if (refracted === null) {
      // Fresnel already returned 1 here, so the reflected branch carries
      // the full intensity and nothing is lost.
      continue;
    }
    stack.push({
      origin: add(hit.point, scale(refracted, SURFACE_EPSILON)),
      dir: refracted,
      wavelengthNm: ray.wavelengthNm,
      intensity: ray.intensity * (1 - reflectance),
      depth: ray.depth + 1,
    });
  }

  return { segments, screenHits, energy, maxDepthReached };
}

// ---------------------------------------------------------------------------
// Screen analysis: where did the light land, per wavelength?
// ---------------------------------------------------------------------------

export interface WavelengthStats {
  wavelengthNm: number;
  intensity: number;
  /** Intensity-weighted mean position along the screen, 0..1. */
  centroidU: number;
  /** Intensity-weighted standard deviation along the screen, 0..1. */
  spreadU: number;
}

export function screenStats(result: TraceResult): WavelengthStats[] {
  const byWavelength = new Map<number, ScreenHit[]>();
  for (const hit of result.screenHits) {
    const list = byWavelength.get(hit.wavelengthNm) ?? [];
    list.push(hit);
    byWavelength.set(hit.wavelengthNm, list);
  }
  const stats: WavelengthStats[] = [];
  for (const [wavelengthNm, hits] of [...byWavelength.entries()].sort((a, b) => a[0] - b[0])) {
    const intensity = hits.reduce((sum, h) => sum + h.intensity, 0);
    const centroidU = hits.reduce((sum, h) => sum + h.u * h.intensity, 0) / intensity;
    const variance = hits.reduce((sum, h) => sum + h.intensity * (h.u - centroidU) ** 2, 0) / intensity;
    stats.push({ wavelengthNm, intensity, centroidU, spreadU: Math.sqrt(variance) });
  }
  return stats;
}

/** Binned intensity profile along a screen, for the strip chart. Bins are
 *  split by wavelength so the strip can show the spectrum, not just totals. */
export function screenProfile(result: TraceResult, bins = 96): Map<number, number[]> {
  const profile = new Map<number, number[]>();
  for (const hit of result.screenHits) {
    let row = profile.get(hit.wavelengthNm);
    if (!row) {
      row = new Array(bins).fill(0);
      profile.set(hit.wavelengthNm, row);
    }
    const bin = Math.min(bins - 1, Math.max(0, Math.floor(hit.u * bins)));
    row[bin] += hit.intensity;
  }
  return profile;
}

