#!/usr/bin/env node
// caustic CLI: list presets, print trace statistics as JSON, render SVG.
//
//   node src/cli.ts list
//   node src/cli.ts stats prism
//   node src/cli.ts stats lens --wavelength 532
//   node src/cli.ts render droplet --out droplet.svg
//   node src/cli.ts render fiber --angle 20 --rays 41 --out fiber.svg
//
// No build step: Node 22.6+ strips the TypeScript types natively, and
// Node 23.6+ does it without a flag. There are no dependencies to install.

import { writeFileSync } from "node:fs";
import { PRESETS, getPreset } from "./scene.ts";
import { sceneToSvg } from "./svg.ts";
import { screenStats, trace, type TraceOptions } from "./tracer.ts";

function usage(): never {
  console.error(
    [
      "usage:",
      "  node src/cli.ts list",
      "  node src/cli.ts stats <preset> [--wavelength NM] [--angle DEG] [--rays N]",
      "  node src/cli.ts render <preset> --out FILE.svg [--wavelength NM] [--angle DEG] [--rays N]",
      "",
      `presets: ${PRESETS.map((p) => p.name).join(", ")}`,
    ].join("\n"),
  );
  process.exit(2);
}

function parseFlags(args: string[]): { options: TraceOptions; out?: string } {
  const options: TraceOptions = { light: "white" };
  let out: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const value = args[i + 1];
    if (flag === "--wavelength" && value) {
      const nm = Number(value);
      if (!Number.isFinite(nm) || nm < 380 || nm > 780) {
        console.error(`--wavelength must be between 380 and 780 nm, got ${value}`);
        process.exit(2);
      }
      options.light = nm;
      i++;
    } else if (flag === "--angle" && value) {
      const deg = Number(value);
      if (!Number.isFinite(deg)) {
        console.error(`--angle must be a number of degrees, got ${value}`);
        process.exit(2);
      }
      options.angleOffsetDeg = deg;
      i++;
    } else if (flag === "--rays" && value) {
      const rays = Number(value);
      if (!Number.isInteger(rays) || rays < 1) {
        console.error(`--rays must be a positive integer, got ${value}`);
        process.exit(2);
      }
      options.rayCount = rays;
      i++;
    } else if (flag === "--out" && value) {
      out = value;
      i++;
    } else {
      console.error(`unknown argument: ${flag}`);
      usage();
    }
  }
  return { options, out };
}

const [command, presetName, ...rest] = process.argv.slice(2);

if (command === "list") {
  for (const preset of PRESETS) {
    console.log(`${preset.name.padEnd(10)} ${preset.title}`);
  }
} else if (command === "stats" || command === "render") {
  if (!presetName) usage();
  const scene = getPreset(presetName);
  const { options, out } = parseFlags(rest);
  const result = trace(scene, options);
  if (command === "render") {
    if (!out) {
      console.error("render needs --out FILE.svg");
      usage();
    }
    writeFileSync(out, sceneToSvg(scene, result));
    console.log(`wrote ${out} (${result.segments.length} ray segments)`);
  } else {
    const round = (n: number) => Math.round(n * 10000) / 10000;
    console.log(
      JSON.stringify(
        {
          preset: scene.name,
          title: scene.title,
          light: options.light,
          segments: result.segments.length,
          maxDepthReached: result.maxDepthReached,
          energy: {
            emitted: round(result.energy.emitted),
            screen: round(result.energy.screen),
            escaped: round(result.energy.escaped),
            absorbed: round(result.energy.absorbed),
            truncated: round(result.energy.truncated),
            screenShare: round(result.energy.screen / result.energy.emitted),
          },
          screenByWavelength: screenStats(result).map((s) => ({
            wavelengthNm: s.wavelengthNm,
            intensity: round(s.intensity),
            centroidU: round(s.centroidU),
            spreadU: round(s.spreadU),
          })),
        },
        null,
        2,
      ),
    );
  }
} else {
  usage();
}
