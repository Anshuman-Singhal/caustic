// Physics tests. The point is not coverage, it is pinning the tracer to
// values that are known independently of this code: Snell's law angles,
// the Fresnel normal-incidence reflectance, BK7's published index at the
// helium d-line, the thin-lens focal length, and energy conservation.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MATERIALS,
  criticalAngleDeg,
  fresnelReflectance,
  refractiveIndex,
  wavelengthToRgb,
} from "../src/optics.ts";
import { PRESETS, getPreset, thinLensFocalLength } from "../src/scene.ts";
import { screenStats, trace } from "../src/tracer.ts";
import { angleOf, fromAngle, refract, vec } from "../src/vec.ts";

const near = (actual: number, expected: number, tolerance: number, label: string) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected} +/- ${tolerance}, got ${actual}`);

test("Snell's law: 30 degrees into crown glass bends to about 19.2 degrees", () => {
  // Surface normal pointing back against the ray, ray 30 degrees off axis.
  const normal = vec(-1, 0);
  const ray = fromAngle(30);
  const out = refract(ray, normal, 1 / 1.52);
  assert.ok(out);
  near(angleOf(out), 19.2, 0.15, "refracted angle");
});

test("total internal reflection past the critical angle, transmission below it", () => {
  const normal = vec(-1, 0);
  // Inside crown glass heading for a face whose outward normal is +x.
  // refract() wants the normal against the ray, hence (-1, 0) flipped:
  // use a ray traveling in +x with the normal opposing it.
  const steep = refract(fromAngle(50), normal, 1.52);
  assert.equal(steep, null, "50 degrees from normal inside crown glass must TIR");
  const shallow = refract(fromAngle(30), normal, 1.52);
  assert.ok(shallow, "30 degrees from normal must transmit");
  near(criticalAngleDeg(1.52, 1), 41.14, 0.05, "crown critical angle");
});

test("Fresnel reflectance matches the normal-incidence formula", () => {
  const expected = ((1.52 - 1) / (1.52 + 1)) ** 2; // about 4.26%
  near(fresnelReflectance(1, 1.52, 1), expected, 1e-9, "normal incidence");
  assert.ok(fresnelReflectance(1, 1.52, 0.01) > 0.94, "grazing incidence reflects nearly all");
  assert.ok(
    fresnelReflectance(1, 1.52, 0.001) > fresnelReflectance(1, 1.52, 0.01),
    "reflectance keeps climbing toward 1 at grazing angles",
  );
  assert.equal(fresnelReflectance(1.52, 1, Math.cos((50 * Math.PI) / 180)), 1, "TIR reflects all");
});

test("Cauchy model reproduces BK7 index and dispersion ordering", () => {
  // Published BK7 index at 587.6 nm (helium d-line) is 1.5168.
  near(refractiveIndex(MATERIALS.crown, 587.6), 1.5168, 0.0005, "crown n at d-line");
  const crownSpread = refractiveIndex(MATERIALS.crown, 405) - refractiveIndex(MATERIALS.crown, 680);
  const flintSpread = refractiveIndex(MATERIALS.flint, 405) - refractiveIndex(MATERIALS.flint, 680);
  assert.ok(crownSpread > 0, "blue must see a higher index than red");
  assert.ok(flintSpread > 2.5 * crownSpread, "flint disperses far more than crown");
});

test("wavelength colors land in the right channel", () => {
  const [r650, , b650] = wavelengthToRgb(650);
  const [r450, , b450] = wavelengthToRgb(450);
  const [, g530] = wavelengthToRgb(530);
  assert.ok(r650 > 200 && b650 < 60, "650 nm is red");
  assert.ok(b450 > 200 && r450 < 60, "450 nm is blue");
  assert.ok(g530 > 200, "530 nm is green");
});

test("energy is conserved exactly in every preset", () => {
  for (const preset of PRESETS) {
    const { energy } = trace(getPreset(preset.name), { light: "white" });
    const accounted = energy.screen + energy.escaped + energy.absorbed + energy.truncated;
    near(accounted, energy.emitted, 1e-9, `${preset.name} energy ledger`);
    assert.ok(energy.screen > 0, `${preset.name} should land some light on its screen`);
  }
});

test("prism separates blue from red on the screen", () => {
  const result = trace(getPreset("prism"), { light: "white" });
  const stats = screenStats(result);
  assert.equal(stats.length, 7, "all seven sampled wavelengths reach the screen");
  const blue = stats[0];
  const red = stats[stats.length - 1];
  // Blue deviates more toward the prism base, which is downward here,
  // so its centroid sits lower on the screen (larger u).
  assert.ok(blue.centroidU > red.centroidU + 0.015, `blue ${blue.centroidU} vs red ${red.centroidU}`);
  assert.ok(result.energy.screen / result.energy.emitted > 0.7, "most light reaches the screen");
});

test("lens focus lands near the thin-lens prediction, with aberration", () => {
  const scene = getPreset("lens");
  const screen = scene.elements.find((e) => e.kind === "screen");
  assert.ok(screen && screen.kind === "screen");
  let bestX = 0;
  let bestSpread = Infinity;
  let spreadAt720 = 0;
  for (let x = 540; x <= 720; x += 15) {
    screen.a = vec(x, 90);
    screen.b = vec(x, 510);
    const stats = screenStats(trace(scene, { light: 530 }));
    const spread = stats[0].spreadU * 420; // screen length in world units
    if (spread < bestSpread) {
      bestSpread = spread;
      bestX = x;
    }
    if (x === 720) spreadAt720 = spread;
  }
  const focal = thinLensFocalLength(185, refractiveIndex(MATERIALS.crown, 530));
  const lensCenterX = 430;
  near(bestX - lensCenterX, focal, 30, "best-focus distance vs thin-lens focal length");
  assert.ok(bestSpread < spreadAt720 / 2, "focus must be much tighter than a defocused screen");
  assert.ok(bestSpread > 2, "spherical aberration keeps the waist from being a perfect point");
});

test("light pipe guides at the design angle and leaks when overfilled", () => {
  const guided = trace(getPreset("fiber"), { light: "white" });
  assert.ok(guided.energy.screen / guided.energy.emitted > 0.85, "design angle is guided");
  const overfilled = trace(getPreset("fiber"), { light: "white", angleOffsetDeg: 22 });
  assert.ok(
    overfilled.energy.screen / overfilled.energy.emitted < 0.35,
    "steep entry angles escape through the walls instead of guiding",
  );
});

test("corner reflector returns the beam to the screen", () => {
  const result = trace(getPreset("corner"), { light: "white" });
  assert.ok(result.energy.screen / result.energy.emitted > 0.85);
  const stats = screenStats(result);
  near(stats[0].centroidU, 0.5, 0.02, "returned beam is centered like the incoming one");
  // Segments that terminate on the screen must be traveling back in -x,
  // antiparallel to the incoming beam.
  const returning = result.segments.filter((s) => Math.abs(s.to.x - 85) < 1 && s.intensity > 0.1);
  assert.ok(returning.length > 10);
  for (const seg of returning) {
    assert.ok(seg.to.x < seg.from.x, "return ray travels toward -x");
    near(Math.abs(seg.to.y - seg.from.y), 0, 1, "return ray is horizontal");
  }
});

test("droplet transmits most light and still returns a faint rainbow path", () => {
  const result = trace(getPreset("droplet"), { light: "white" });
  assert.ok(result.energy.escaped > result.energy.screen * 5, "most light passes through");
  assert.ok(result.energy.screen > 0.2, "some light returns to the screen behind the source");
  assert.ok(result.segments.length > 800, "Fresnel branching produces the internal paths");
});

test("tracing is deterministic", () => {
  const a = trace(getPreset("lens"), { light: "white" });
  const b = trace(getPreset("lens"), { light: "white" });
  assert.equal(a.segments.length, b.segments.length);
  assert.equal(a.energy.screen, b.energy.screen);
});
