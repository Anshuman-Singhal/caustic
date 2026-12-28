// Scene model and preset benches.
//
// The whole optical bench is three kinds of element:
//   glass   - a closed polygon with a material. Lenses, prisms, slabs and
//             droplets are all just polygons, which keeps the tracer honest:
//             a lens is two circular arcs approximated by short edges, and
//             refraction happens at those edges with their real normals.
//   mirror  - a segment that reflects, with a reflectivity below 1.
//   blocker - a segment that absorbs (an aperture stop, a beam dump).
//   screen  - a segment that absorbs and records where light landed, which
//             is how the intensity strip and the CLI stats are computed.
//
// Emitters are either a point fan (a laser pointer with spread, or a star
// through a pinhole) or a parallel beam (a collimated source, what you want
// for lens and prism work).

import { MATERIALS, type Material } from "./optics.ts";
import { add, fromAngle, perp, scale, vec, type Vec } from "./vec.ts";

export interface GlassElement {
  kind: "glass";
  id: string;
  label: string;
  polygon: Vec[];
  material: Material;
}

export interface SegmentElement {
  kind: "mirror" | "blocker" | "screen";
  id: string;
  label: string;
  a: Vec;
  b: Vec;
  /** Mirrors only: fraction of intensity reflected, the rest is absorbed. */
  reflectivity?: number;
}

export type Element = GlassElement | SegmentElement;

export interface Emitter {
  kind: "fan" | "beam";
  origin: Vec;
  /** Central direction in degrees. */
  angleDeg: number;
  /** Fan only: total angular spread in degrees. */
  spreadDeg: number;
  /** Beam only: width of the parallel bundle in world units. */
  width: number;
  /** Number of geometric rays before wavelength splitting. */
  rayCount: number;
}

export interface Scene {
  name: string;
  title: string;
  blurb: string;
  width: number;
  height: number;
  emitter: Emitter;
  elements: Element[];
}

export const WORLD = { width: 960, height: 600 };

// ---------------------------------------------------------------------------
// Shape builders
// ---------------------------------------------------------------------------

/**
 * Biconvex lens as a polygon: two circular arcs of radius `radius`, meeting
 * at the rim. `halfHeight` is half the aperture. A small radius relative to
 * the aperture means a fat, strongly curved lens with visible spherical
 * aberration, which is the point of the lens preset: the marginal rays
 * cross the axis closer than the paraxial rays, and the envelope of the
 * bundle is a caustic curve, the shape this project is named for.
 */
export function biconvexLens(center: Vec, halfHeight: number, radius: number, segments = 64): Vec[] {
  if (radius <= halfHeight) throw new Error("lens radius must exceed halfHeight");
  const sagitta = radius - Math.sqrt(radius * radius - halfHeight * halfHeight);
  const points: Vec[] = [];
  // Left arc, top rim to bottom rim. Circle center sits right of the apex.
  const leftCenter = vec(center.x - sagitta + radius, center.y);
  const leftApexAngle = Math.PI;
  const rimAngle = Math.asin(halfHeight / radius);
  for (let i = 0; i <= segments; i++) {
    const theta = leftApexAngle + rimAngle - (2 * rimAngle * i) / segments;
    // Walk from top rim (theta = pi + rimAngle in y-down coords) to bottom.
    points.push(vec(leftCenter.x + radius * Math.cos(theta), leftCenter.y + radius * Math.sin(theta)));
  }
  // Right arc, bottom rim back to top rim.
  const rightCenter = vec(center.x + sagitta - radius, center.y);
  for (let i = 1; i < segments; i++) {
    const theta = rimAngle - (2 * rimAngle * i) / segments;
    points.push(vec(rightCenter.x + radius * Math.cos(theta), rightCenter.y + radius * Math.sin(theta)));
  }
  return points;
}

/** Regular-ish polygon approximating a circle: a droplet, a glass rod. */
export function disc(center: Vec, radius: number, segments = 96): Vec[] {
  const points: Vec[] = [];
  for (let i = 0; i < segments; i++) {
    const theta = (2 * Math.PI * i) / segments;
    points.push(vec(center.x + radius * Math.cos(theta), center.y + radius * Math.sin(theta)));
  }
  return points;
}

/** Equilateral prism pointing up, centered at `center`. */
export function prism(center: Vec, size: number): Vec[] {
  const h = (size * Math.sqrt(3)) / 2;
  return [
    vec(center.x, center.y - (2 * h) / 3),
    vec(center.x + size / 2, center.y + h / 3),
    vec(center.x - size / 2, center.y + h / 3),
  ];
}

export function rectangle(center: Vec, w: number, h: number, angleDeg = 0): Vec[] {
  const dir = fromAngle(angleDeg);
  const side = perp(dir);
  const corners = [
    vec(-w / 2, -h / 2),
    vec(w / 2, -h / 2),
    vec(w / 2, h / 2),
    vec(-w / 2, h / 2),
  ];
  return corners.map((c) => add(center, add(scale(dir, c.x), scale(side, c.y))));
}

const glass = (id: string, label: string, polygon: Vec[], material: Material): GlassElement => ({
  kind: "glass",
  id,
  label,
  polygon,
  material,
});

const segment = (
  kind: SegmentElement["kind"],
  id: string,
  label: string,
  a: Vec,
  b: Vec,
  reflectivity?: number,
): SegmentElement => ({ kind, id, label, a, b, reflectivity });

// ---------------------------------------------------------------------------
// Presets. Each one is a small physics demonstration, tuned so the effect
// is obvious at default settings and still interesting when dragged around.
// ---------------------------------------------------------------------------

export const PRESETS: Scene[] = [
  {
    name: "prism",
    title: "Prism spectrum",
    blurb:
      "White light through a crown glass prism, near minimum deviation. Blue bends more than red at both faces, so the beam fans into a spectrum on the screen. Steepen the beam angle and the fan widens, then blue starts total-internally reflecting off the second face and drops out of the spectrum first.",
    width: WORLD.width,
    height: WORLD.height,
    emitter: { kind: "beam", origin: vec(70, 340), angleDeg: -19, spreadDeg: 0, width: 18, rayCount: 15 },
    elements: [
      glass("prism", "crown prism", prism(vec(450, 300), 300), MATERIALS.crown),
      segment("screen", "screen", "screen", vec(885, 90), vec(885, 560)),
    ],
  },
  {
    name: "lens",
    title: "Lens and caustic",
    blurb:
      "A fat biconvex crown lens focusing a collimated beam. Spherical aberration is real: edge rays cross the axis sooner than center rays, so the focus smears into a caustic. Drag the screen along the axis to find the tightest waist, then compare with where the thin-lens formula says it should be.",
    width: WORLD.width,
    height: WORLD.height,
    emitter: { kind: "beam", origin: vec(60, 300), angleDeg: 0, spreadDeg: 0, width: 250, rayCount: 41 },
    elements: [
      glass("lens", "crown lens", biconvexLens(vec(430, 300), 140, 185), MATERIALS.crown),
      segment("screen", "screen", "screen", vec(615, 90), vec(615, 510)),
    ],
  },
  {
    name: "fiber",
    title: "Light pipe",
    blurb:
      "A crown glass bar acting as a fiber. Rays that hit the walls past the critical angle (about 41.2 degrees from the normal) reflect perfectly and zigzag to the far end. Steepen the entry angle and the pipe starts leaking, which is exactly the acceptance-angle limit real fibers are specified by.",
    width: WORLD.width,
    height: WORLD.height,
    emitter: { kind: "fan", origin: vec(140, 260), angleDeg: 22, spreadDeg: 12, width: 0, rayCount: 31 },
    elements: [
      glass("pipe", "crown light pipe", rectangle(vec(520, 300), 560, 92), MATERIALS.crown),
      segment("screen", "screen", "screen", vec(885, 90), vec(885, 560)),
    ],
  },
  {
    name: "droplet",
    title: "Raindrop rainbow",
    blurb:
      "One water droplet, collimated white light. The primary rainbow is rays that refract in, reflect once off the back inner surface, and refract out toward the observer. The geometry piles those rays up near 42 degrees from the antisolar direction, red on the outside of the bow. The screen behind the source catches the returning cone.",
    width: WORLD.width,
    height: WORLD.height,
    emitter: { kind: "beam", origin: vec(150, 240), angleDeg: 0, spreadDeg: 0, width: 240, rayCount: 49 },
    elements: [
      glass("drop", "water droplet", disc(vec(600, 300), 155), MATERIALS.water),
      segment("screen", "screen", "screen", vec(85, 30), vec(85, 570)),
    ],
  },
  {
    name: "infinity",
    title: "Infinity mirror",
    blurb:
      "A point source between two parallel mirrors. Rays zigzag down the corridor, losing a few percent at every bounce, which is why real infinity mirrors fade with depth. Drag a mirror end to tilt it and the corridor starts steering the beam; drag the mirrors closer and the bounce rate climbs.",
    width: WORLD.width,
    height: WORLD.height,
    emitter: { kind: "fan", origin: vec(240, 300), angleDeg: 0, spreadDeg: 64, width: 0, rayCount: 25 },
    elements: [
      segment("mirror", "mirror-top", "mirror", vec(180, 230), vec(860, 230), 0.97),
      segment("mirror", "mirror-bottom", "mirror", vec(180, 370), vec(860, 370), 0.97),
      segment("screen", "screen", "screen", vec(905, 60), vec(905, 540)),
    ],
  },
  {
    name: "corner",
    title: "Corner reflector",
    blurb:
      "Two mirrors at exactly 90 degrees send every ray back parallel to where it came from, offset sideways. That is the whole trick behind bicycle reflectors, survey prisms, and the Apollo retroreflectors still returning laser pulses from the Moon. Tilt the beam with the angle slider: the return stays antiparallel.",
    width: WORLD.width,
    height: WORLD.height,
    emitter: { kind: "beam", origin: vec(150, 300), angleDeg: 0, spreadDeg: 0, width: 220, rayCount: 25 },
    elements: [
      segment("mirror", "mirror-top", "mirror", vec(820, 300), vec(610, 90), 0.97),
      segment("mirror", "mirror-bottom", "mirror", vec(820, 300), vec(610, 510), 0.97),
      segment("screen", "screen", "screen", vec(85, 40), vec(85, 560)),
    ],
  },
];

export function getPreset(name: string): Scene {
  const preset = PRESETS.find((p) => p.name === name);
  if (!preset) {
    throw new Error(`unknown preset "${name}". Available: ${PRESETS.map((p) => p.name).join(", ")}`);
  }
  // Deep copy so callers can drag elements without mutating the preset.
  return structuredClone(preset);
}

/** Thin-lens focal length for a biconvex lens, for comparison readouts. */
export function thinLensFocalLength(radius: number, index: number): number {
  return radius / (2 * (index - 1));
}

