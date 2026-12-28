# caustic

A geometric optics bench. Drag lenses, prisms, and mirrors around and watch
real rays bend, split, disperse, and total-internally reflect, computed from
Snell's law and the Fresnel equations at every interface. TypeScript, zero
dependencies, zero API keys, no build step.

For the full internals (scene model, branching tracer, energy ledger, what
the tests prove and what they do not), see [ARCHITECTURE.md](ARCHITECTURE.md).

![Prism spectrum](examples/prism.svg)

## Why this exists

Most optics demos cheat: a lens bends rays at its center plane, a prism
draws a pre-baked rainbow, total internal reflection is a special case
somebody coded by hand. caustic does none of that. Every glass element is a
polygon with a real material, every interface splits each ray into a
reflected branch and a refracted branch weighted by the Fresnel
reflectance, and refractive index is a function of wavelength through
Cauchy's equation. The rainbow in the droplet preset, the ghost beam off
the front face of the lens, the light pipe leaking when you overfill it:
none of those are features. They fall out of three formulas applied
honestly a few thousand times per frame.

The name is the envelope curve a lens focus actually forms. A perfect lens
would focus to a point; a real spherical lens focuses to a caustic, because
marginal rays cross the axis sooner than paraxial ones. The lens preset
shows exactly that, and the test suite measures it.

## The six benches

- **prism**: white light through a crown glass prism near minimum
  deviation, fanning into a spectrum. Steepen the angle and blue drops out
  first, total-internally reflecting off the second face.
- **lens**: a fat biconvex lens focusing a collimated beam. Drag the screen
  to find the waist, then check it against the thin-lens focal length.
- **fiber**: a glass bar as a light pipe. Guided by total internal
  reflection at the design angle, leaking through the walls when the entry
  angle exceeds the acceptance limit, same as a real fiber spec.
- **droplet**: one water droplet. Most light transmits and focuses behind
  it; a faint fraction refracts in, reflects off the back inner surface,
  and returns as the primary rainbow path.
- **infinity**: a point source between two parallel mirrors, zigzagging
  down the corridor and fading a few percent per bounce.
- **corner**: two mirrors at 90 degrees return every ray antiparallel to
  its incoming path. Bicycle reflectors, survey prisms, Apollo
  retroreflectors: same trick.

![Lens and caustic](examples/lens.svg)

## Run it (2 minutes)

Requires Node 22.6 or newer (23.6+ runs the TypeScript with no flags).
Nothing to install.

```bash
# Interactive bench: drag elements, tilt mirrors by their ends, export SVG
node --no-warnings server.ts
# then open http://localhost:4180

# Or everything headless: tests, stats, and SVG renders
./demo.sh

node src/cli.ts list
node src/cli.ts stats prism
node src/cli.ts stats lens --wavelength 532
node src/cli.ts render droplet --out droplet.svg
node src/cli.ts render fiber --angle 20 --rays 41 --out fiber.svg
node --test "tests/*.test.ts"
```

The browser runs the exact same TypeScript modules as the CLI and the
tests: `server.ts` strips types on the fly with Node's built-in
`module.stripTypeScriptTypes` and serves the result as JavaScript. One
implementation of the physics, no bundler, no build output to go stale.

## How it works, briefly

- **Materials** carry Cauchy coefficients (`n = A + B / lambda^2`), fitted
  for water, crown glass, flint glass, and diamond. The crown fit
  reproduces BK7's published index at 587.6 nm to four decimal places.
- **Interfaces** compute the Fresnel reflectance for unpolarized light and
  spawn both branches. Total internal reflection is not a special case: it
  is the reflectance reaching 1.
- **White light** is seven sampled wavelengths from 405 to 680 nm, each
  traced through the same code, so dispersion is computed, not drawn.
- **Energy is booked exactly.** Every ray's intensity ends up in one of
  four buckets (screen, escaped, absorbed, truncated), and the tests assert
  the buckets sum to the emitted total in every preset. A tracer that
  quietly loses energy is a tracer whose screen brightness lies.
- **Screens record hits** per wavelength, which powers the intensity strip
  under the bench and the CLI's per-wavelength centroid and spread stats.

## What a recruiter should notice

The physics is verified against values known independently of this code:
Snell angles, the Fresnel normal-incidence reflectance, BK7's catalog
index, the thin-lens focal length, and exact energy conservation across
all six scenes. The preset geometry was tuned numerically against the
tracer itself (a flint equilateral prism, for example, total-internally
reflects at the obvious angles, which the simulation caught before the
docs could claim otherwise). And the whole thing ships as dependency-free
TypeScript that runs identically in Node and the browser with no build
step, which is a deliberate bet on where the platform is going.

## Layout

```
src/vec.ts       vector math, Snell refraction, ray-segment intersection
src/optics.ts    Cauchy materials, Fresnel reflectance, wavelength color
src/scene.ts     element model, shape builders, the six preset benches
src/tracer.ts    branching tracer, energy ledger, screen statistics
src/svg.ts       SVG export (README images are tracer output, not mockups)
src/cli.ts       list / stats / render
server.ts        zero-dependency server, strips TS types for the browser
web/             interactive bench (canvas, drag, intensity strip)
tests/           12 physics tests
examples/        SVG renders of every preset, generated by the CLI
```

MIT licensed.
