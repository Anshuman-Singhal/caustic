// SVG export of a traced scene. The same renderer backs the CLI --out flag
// and the example images in the README, so what the docs show is exactly
// what the tracer computed, never a hand-drawn mockup.

import { wavelengthCss } from "./optics.ts";
import type { Scene } from "./scene.ts";
import type { TraceResult } from "./tracer.ts";

const escapeXml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Ray opacity from intensity. Square root because Fresnel ghost branches
 *  carry a few percent of the parent intensity and would vanish on a linear
 *  scale, while the main beam would saturate. */
export function rayAlpha(intensity: number): number {
  return Math.min(0.95, 0.08 + 0.87 * Math.sqrt(Math.max(0, intensity)));
}

export function sceneToSvg(scene: Scene, result: TraceResult): string {
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${scene.width} ${scene.height}" width="${scene.width}" height="${scene.height}" role="img" aria-label="${escapeXml(scene.title)}">`,
  );
  parts.push(`<rect width="${scene.width}" height="${scene.height}" fill="#0b0e14"/>`);

  // Bench grid, 60 unit squares, faint enough to read as graph paper.
  parts.push('<g stroke="#1a2130" stroke-width="1">');
  for (let x = 60; x < scene.width; x += 60) parts.push(`<line x1="${x}" y1="0" x2="${x}" y2="${scene.height}"/>`);
  for (let y = 60; y < scene.height; y += 60) parts.push(`<line x1="0" y1="${y}" x2="${scene.width}" y2="${y}"/>`);
  parts.push("</g>");

  // Glass bodies under the rays so beams appear to travel through them.
  for (const element of scene.elements) {
    if (element.kind !== "glass") continue;
    const points = element.polygon.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
    parts.push(
      `<polygon points="${points}" fill="rgba(120,170,255,0.10)" stroke="rgba(150,195,255,0.75)" stroke-width="1.6"/>`,
    );
  }

  // Rays, faintest first so bright beams draw on top.
  const sorted = [...result.segments].sort((a, b) => a.intensity - b.intensity);
  parts.push('<g stroke-linecap="round">');
  for (const seg of sorted) {
    parts.push(
      `<line x1="${seg.from.x.toFixed(1)}" y1="${seg.from.y.toFixed(1)}" x2="${seg.to.x.toFixed(1)}" y2="${seg.to.y.toFixed(1)}" stroke="${wavelengthCss(seg.wavelengthNm, rayAlpha(seg.intensity))}" stroke-width="${seg.intensity > 0.4 ? 1.8 : 1.1}"/>`,
    );
  }
  parts.push("</g>");

  // Mirrors, blockers, screens over the rays.
  for (const element of scene.elements) {
    if (element.kind === "glass") continue;
    const color = element.kind === "mirror" ? "#d7dee9" : element.kind === "screen" ? "#f2c14e" : "#5b6472";
    const width = element.kind === "screen" ? 4 : 3;
    parts.push(
      `<line x1="${element.a.x}" y1="${element.a.y}" x2="${element.b.x}" y2="${element.b.y}" stroke="${color}" stroke-width="${width}" stroke-linecap="round"/>`,
    );
  }

  // Emitter marker.
  const e = scene.emitter.origin;
  parts.push(`<circle cx="${e.x}" cy="${e.y}" r="5" fill="#ffffff" stroke="#0b0e14" stroke-width="2"/>`);
  parts.push(
    `<text x="24" y="${scene.height - 20}" fill="#8b95a7" font-family="ui-monospace, monospace" font-size="15">${escapeXml(scene.title)} - caustic</text>`,
  );
  parts.push("</svg>");
  return parts.join("\n") + "\n";
}
