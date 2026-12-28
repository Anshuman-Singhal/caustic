# caustic architecture

This document explains the system deeply enough to rebuild it from scratch:
the model, the math, the tracer's bookkeeping, how the presets were tuned,
and exactly what the tests do and do not prove.

## The model

A scene is a 960 by 600 world (screen coordinates, y growing downward; the
physics is indifferent to the flip) containing one emitter and a list of
elements. There are four element kinds:

- **glass**: a closed polygon plus a material. Lenses, prisms, slabs, and
  droplets are all polygons. A biconvex lens is two circular arcs sampled
  into 64 short edges each; a droplet is a 96-gon. Refraction happens at
  polygon edges using the edge normal, so a lens is not a thin-lens
  approximation with a focal length baked in. It is a lump of glass with a
  shape, and focusing is an emergent property.
- **mirror**: a segment with a reflectivity below 1. The missing fraction
  is booked as absorbed, which is why infinity-mirror corridors fade.
- **blocker**: a segment that absorbs. No preset uses one yet; aperture
  stops are the obvious next bench.
- **screen**: a segment that absorbs and records each hit (position along
  the segment, wavelength, intensity). Screen hits drive the intensity
  strip in the UI and the per-wavelength statistics in the CLI.

Emitters are either a **fan** (point source with angular spread) or a
**beam** (collimated parallel bundle with a width). Each geometric ray
carries intensity 1, split evenly across wavelengths, so white and
single-color runs have comparable total energy.

## The physics

Three formulas do all the work, all in `src/optics.ts` and `src/vec.ts`.

**Cauchy's equation** gives refractive index as a function of wavelength:
`n = A + B / lambda^2`, lambda in microns. Coefficients are published
visible-band fits for water, crown glass (BK7-like), flint glass
(SF10-like), and diamond. The crown fit returns 1.5168 at 587.6 nm,
matching BK7's catalog index at the helium d-line. Dispersion, the reason
prisms fan white light, is entirely the B term: blue sees a higher index
than red.

**Vector Snell refraction**: with unit direction d, unit normal n pointing
against the ray, and eta = n1 / n2, the transmitted direction is
`eta * d + (eta * cosI - cosT) * n`, where cosT comes from
`sin^2T = eta^2 (1 - cos^2I)`. When sin^2T exceeds 1 there is no real
transmitted ray: that is total internal reflection, detected as a null
return rather than a special case in the tracer.

**Fresnel reflectance** for unpolarized light averages the s and p
polarization reflectances. At normal incidence it reduces to
`((n1 - n2) / (n1 + n2))^2`, about 4.3 percent for air to crown glass. At
grazing incidence it approaches 1. Past the critical angle it is exactly 1.

## The tracer

`trace(scene, options)` in `src/tracer.ts` is a branching tracer with an
explicit stack (branching factor 2 at every glass face makes recursion
depth a liability, and the stack keeps segment emission deterministic).

For each ray popped from the stack:

1. Find the nearest intersection against every element edge and segment
   (`raySegment`, parametric cross-product form, with a minimum t so a ray
   never re-hits the surface it just left).
2. No hit: the ray escapes the world box. Book its intensity as escaped.
3. Screen or blocker: book as screen (recording the hit) or absorbed.
4. Mirror: book the absorbed fraction, push the reflected ray.
5. Glass: decide which medium the ray is leaving by testing a point just
   behind the hit against the polygon (even-odd point-in-polygon). Compute
   the Fresnel reflectance, then push **both** branches: reflected with
   intensity times R, refracted with intensity times (1 - R), unless
   refraction returns null (total internal reflection), in which case R is
   already 1 and the reflected branch carries everything.

Branches die below an intensity cutoff (0.0015) or past a depth cap (14),
and dying is not free: the intensity is booked as truncated. That is what
makes the **energy ledger** exact. Screen + escaped + absorbed + truncated
equals emitted to floating-point precision in every preset, and a test
asserts it. Any future change that leaks or invents energy fails loudly.

Performance: the nearest-hit scan is linear in total edges (a lens scene
has about 130), and a full white-light trace of the heaviest preset takes
roughly 7 ms, comfortably inside a 60 fps drag interaction. A spatial
index would be the next step only if scenes grew by an order of magnitude;
at bench scale it would be complexity without a payoff.

### The one assumption: glass does not overlap

Deciding n1 versus n2 by a point-in-polygon test against the hit element
assumes glass elements do not overlap each other. Nested glass (a bubble
in a lens) or two overlapping prisms would need a medium stack: track the
set of glass volumes containing the ray origin, and take n1 and n2 from
the stack before and after crossing. Every preset respects the assumption,
and the UI lets you drag elements into overlap, where behavior degrades
gracefully (rays still refract, just with the wrong index pair at the
overlap boundary) rather than crashing. This is the first thing to fix if
the bench grows compound elements like cemented doublets.

## White light and color

White is seven wavelengths: 405, 450, 490, 530, 580, 630, 680 nm. Each is
traced independently through identical code. Seven bands overlap enough on
a screen to read as a continuous spectrum while keeping the trace fast.
Wavelength-to-RGB uses Dan Bruton's piecewise fit with edge falloff, so
405 nm violet and 680 nm deep red do not clip to neon.

Ray opacity in both renderers is a square-root function of intensity.
Fresnel ghost branches carry a few percent of their parent's intensity and
would be invisible on a linear scale, while the main beam would saturate.
The screen strip chart uses the same square-root normalization, which is
why the droplet's faint rainbow return is visible at all. Both are labeled
as normalized in the UI; the CLI stats always report true intensities.

## Preset tuning, or: the simulation grades the homework

Preset geometry was tuned by sweeping parameters against the tracer and
reading screen statistics, not by eyeballing. Two findings worth recording:

- **A flint equilateral prism does not make a spectrum at the obvious
  angles.** Flint's index near 1.78 puts the critical angle at about 34
  degrees, so a beam entering the first face at a textbook angle
  total-internally reflects off the second face, bounces off the base, and
  exits as a Porro-prism path where dispersion cancels almost exactly. The
  sweep caught this (blue-red screen separation near zero) before any
  documentation claimed a rainbow. The shipped preset uses crown glass
  near minimum deviation, where separation is a measured 2.5 percent of
  screen width with 88 percent of emitted energy reaching the screen.
  Steepening the angle in the UI walks blue into total internal reflection
  first, which is real spectrometer behavior.
- **The lens waist is not at the thin-lens focal point.** Scanning screen
  position against spot spread puts best focus about 170 units from the
  lens center; the thin-lens formula predicts 178. The difference is
  spherical aberration from the fat, strongly curved lens, and the minimum
  spread is measurably nonzero. Both facts are asserted in tests, so the
  caustic in the name is a measured quantity, not a metaphor.

The fiber preset is tuned the same way: 91 percent of energy guided at the
design entry angle, dropping under 35 percent when the angle slider
overfills the pipe past its acceptance limit.

## TypeScript with no build step

The code uses only erasable type syntax (interfaces, annotations, `as`
casts; no enums, namespaces, or parameter properties). That constraint is
what lets three runtimes share one implementation:

- Node 23.6+ runs `src/cli.ts` and the tests directly, stripping types
  natively. Node 22.6 to 23.5 needs `--experimental-strip-types`.
- The browser imports the same `.ts` modules; `server.ts` intercepts those
  requests, strips types with `module.stripTypeScriptTypes`, and serves
  plain JavaScript. Import specifiers keep their `.ts` extensions, which
  Node requires and the server happily resolves.
- `tsconfig.json` exists for editors and an optional `tsc --noEmit` check.
  It is not part of running anything.

## What the tests prove, and what they do not

The 12 tests in `tests/caustic.test.ts` pin the system to values known
independently of this code: a Snell angle computed by hand, total internal
reflection on both sides of the critical angle, the Fresnel
normal-incidence formula, BK7's published index, dispersion ordering
(flint spreads more than crown), exact energy conservation in all six
presets, prism blue-red separation with the correct sign, lens best focus
near the thin-lens prediction with nonzero aberration, fiber guiding and
leaking regimes, corner-reflector return rays traveling antiparallel and
horizontal, droplet transmission dominating its rainbow return, and
determinism.

They do not prove: polarization behavior (the tracer is unpolarized by
design), absorption inside glass (materials are lossless; a Beer-Lambert
term per unit path length is the natural extension), wave effects
(diffraction, interference, coherence are all out of scope for geometric
optics), or correctness for overlapping glass, per the assumption above.
Polygon-approximated curves converge to true arcs as segment count rises;
at 64 segments per lens arc the normal error is under half a degree, well
below what the screen statistics can detect.

## Extending it

- **New material**: add Cauchy coefficients to `MATERIALS` in
  `src/optics.ts`. Diamond is already there, unused by presets: swap it
  into the prism and watch the fan widen.
- **New element kind**: add a variant to the `Element` union in
  `src/scene.ts`, handle it in `nearestHit` and the trace loop, and draw it
  in `src/svg.ts` and `web/app.js`. A curved mirror (arc segment) and a
  diffraction grating (angle-dependent splitting) are the interesting ones.
- **New preset**: append to `PRESETS`. Tune it with the CLI stats command
  and add a test asserting the effect you claim in its blurb. If the
  simulation disagrees with the blurb, the blurb loses.
