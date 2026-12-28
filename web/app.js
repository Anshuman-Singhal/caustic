// Interactive bench. Imports the same TypeScript modules the CLI and tests
// use; server.ts strips their types on the way to the browser, so there is
// exactly one implementation of the physics.

import { wavelengthCss } from "../src/optics.ts";
import { PRESETS, getPreset } from "../src/scene.ts";
import { sceneToSvg, rayAlpha } from "../src/svg.ts";
import { screenProfile, screenStats, trace } from "../src/tracer.ts";
import { pointInPolygon } from "../src/vec.ts";

const canvas = document.getElementById("bench");
const ctx = canvas.getContext("2d");
const strip = document.getElementById("strip");
const stripCtx = strip.getContext("2d");

const state = {
  scene: getPreset("prism"),
  light: "white",
  wavelength: 532,
  angleOffset: 0,
  rayCount: null, // null means use the preset's own count
  result: null,
  traceMs: 0,
};

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function drawBench() {
  const { scene, result } = state;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0b0e14";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Graph-paper grid.
  ctx.strokeStyle = "#161d2c";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 60; x < scene.width; x += 60) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, scene.height);
  }
  for (let y = 60; y < scene.height; y += 60) {
    ctx.moveTo(0, y);
    ctx.lineTo(scene.width, y);
  }
  ctx.stroke();

  // Glass bodies.
  for (const element of scene.elements) {
    if (element.kind !== "glass") continue;
    ctx.beginPath();
    element.polygon.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    const gradient = ctx.createLinearGradient(0, 0, scene.width, scene.height);
    gradient.addColorStop(0, "rgba(127, 178, 255, 0.16)");
    gradient.addColorStop(1, "rgba(127, 178, 255, 0.05)");
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.strokeStyle = "rgba(160, 200, 255, 0.8)";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Rays with additive blending: overlapping beams brighten like real light,
  // and faint Fresnel ghosts stay visible next to the main beam.
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  const sorted = [...result.segments].sort((a, b) => a.intensity - b.intensity);
  for (const seg of sorted) {
    ctx.strokeStyle = wavelengthCss(seg.wavelengthNm, rayAlpha(seg.intensity));
    ctx.lineWidth = seg.intensity > 0.4 ? 1.9 : 1.1;
    ctx.beginPath();
    ctx.moveTo(seg.from.x, seg.from.y);
    ctx.lineTo(seg.to.x, seg.to.y);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";

  // Mirrors, blockers, screens, with labels.
  ctx.font = "12px ui-monospace, monospace";
  for (const element of scene.elements) {
    if (element.kind === "glass") {
      const cx = element.polygon.reduce((s, p) => s + p.x, 0) / element.polygon.length;
      const cy = Math.max(...element.polygon.map((p) => p.y));
      ctx.fillStyle = "rgba(160, 200, 255, 0.75)";
      ctx.textAlign = "center";
      ctx.fillText(element.label, cx, cy + 18);
      continue;
    }
    ctx.strokeStyle = element.kind === "mirror" ? "#d7dee9" : element.kind === "screen" ? "#f2c14e" : "#5b6472";
    ctx.lineWidth = element.kind === "screen" ? 4 : 3;
    ctx.beginPath();
    ctx.moveTo(element.a.x, element.a.y);
    ctx.lineTo(element.b.x, element.b.y);
    ctx.stroke();
    // Endpoint handles, so tilting reads as an affordance.
    for (const end of [element.a, element.b]) {
      ctx.beginPath();
      ctx.arc(end.x, end.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#0b0e14";
      ctx.fill();
      ctx.strokeStyle = "rgba(230, 235, 244, 0.8)";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(230, 235, 244, 0.65)";
    ctx.textAlign = "center";
    ctx.fillText(element.label, (element.a.x + element.b.x) / 2, Math.min(element.a.y, element.b.y) - 10);
  }

  // Source.
  const e = scene.emitter.origin;
  ctx.beginPath();
  ctx.arc(e.x, e.y, 6, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.strokeStyle = "rgba(242, 193, 78, 0.9)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawStrip() {
  const bins = 160;
  const profile = screenProfile(state.result, bins);
  stripCtx.clearRect(0, 0, strip.width, strip.height);
  let peak = 0;
  for (const row of profile.values()) peak = Math.max(peak, ...row);
  const note = document.getElementById("strip-note");
  if (peak === 0) {
    note.textContent = "(no light reached the screen)";
    return;
  }
  note.textContent = "(normalized; faint returns are magnified)";
  const binWidth = strip.width / bins;
  stripCtx.globalCompositeOperation = "lighter";
  for (const [wavelength, row] of profile) {
    stripCtx.fillStyle = wavelengthCss(wavelength, 0.85);
    row.forEach((intensity, i) => {
      if (intensity === 0) return;
      // Square-root scale, same reason as rayAlpha: the rainbow return is
      // two orders of magnitude below a direct beam and still worth seeing.
      const h = Math.sqrt(intensity / peak) * (strip.height - 8);
      stripCtx.fillRect(i * binWidth, strip.height - h, Math.max(1.5, binWidth - 0.5), h);
    });
  }
  stripCtx.globalCompositeOperation = "source-over";
}

function renderStats() {
  const { result } = state;
  const share = (result.energy.screen / result.energy.emitted) * 100;
  const rows = [
    ["ray segments", result.segments.length.toLocaleString()],
    ["light reaching screen", `${share.toFixed(1)}%`],
    ["escaped the bench", `${((result.energy.escaped / result.energy.emitted) * 100).toFixed(1)}%`],
    ["trace time", `${state.traceMs.toFixed(1)} ms`],
  ];
  const stats = screenStats(result);
  if (stats.length > 1) {
    const blue = stats[0];
    const red = stats[stats.length - 1];
    rows.push(["blue-red separation", `${(Math.abs(blue.centroidU - red.centroidU) * 100).toFixed(1)}% of screen`]);
  } else if (stats.length === 1) {
    rows.push(["screen spot width (sigma)", `${(stats[0].spreadU * 100).toFixed(1)}% of screen`]);
  }
  document.getElementById("stats").innerHTML = rows
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
    .join("");
}

function retrace() {
  const start = performance.now();
  state.result = trace(state.scene, {
    light: state.light === "white" ? "white" : state.wavelength,
    angleOffsetDeg: state.angleOffset,
    rayCount: state.rayCount ?? undefined,
  });
  state.traceMs = performance.now() - start;
  drawBench();
  drawStrip();
  renderStats();
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

const presetNav = document.getElementById("presets");
for (const preset of PRESETS) {
  const button = document.createElement("button");
  button.textContent = preset.name;
  button.dataset.preset = preset.name;
  button.addEventListener("click", () => loadPreset(preset.name));
  presetNav.appendChild(button);
}

function loadPreset(name) {
  state.scene = getPreset(name);
  state.angleOffset = 0;
  state.rayCount = null;
  document.getElementById("angle").value = "0";
  document.getElementById("angle-value").textContent = "0 deg";
  const rays = document.getElementById("rays");
  rays.value = String(state.scene.emitter.rayCount);
  document.getElementById("rays-value").textContent = String(state.scene.emitter.rayCount);
  document.getElementById("scene-title").textContent = state.scene.title;
  document.getElementById("scene-blurb").textContent = state.scene.blurb;
  for (const button of presetNav.children) {
    button.classList.toggle("active", button.dataset.preset === name);
  }
  retrace();
}

document.getElementById("light-mode").addEventListener("change", (event) => {
  state.light = event.target.value;
  document.getElementById("wavelength-row").hidden = state.light !== "single";
  retrace();
});
document.getElementById("wavelength").addEventListener("input", (event) => {
  state.wavelength = Number(event.target.value);
  document.getElementById("wavelength-value").textContent = `${state.wavelength} nm`;
  retrace();
});
document.getElementById("angle").addEventListener("input", (event) => {
  state.angleOffset = Number(event.target.value);
  document.getElementById("angle-value").textContent = `${state.angleOffset} deg`;
  retrace();
});
document.getElementById("rays").addEventListener("input", (event) => {
  state.rayCount = Number(event.target.value);
  document.getElementById("rays-value").textContent = event.target.value;
  retrace();
});
document.getElementById("reset").addEventListener("click", () => loadPreset(state.scene.name));
document.getElementById("export").addEventListener("click", () => {
  const blob = new Blob([sceneToSvg(state.scene, state.result)], { type: "image/svg+xml" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `caustic-${state.scene.name}.svg`;
  link.click();
  URL.revokeObjectURL(link.href);
});

// ---------------------------------------------------------------------------
// Dragging: move elements, tilt segments by their ends, move the source.
// ---------------------------------------------------------------------------

let drag = null;

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height,
  };
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function distanceToSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby)));
  return dist(p, { x: a.x + t * abx, y: a.y + t * aby });
}

canvas.addEventListener("pointerdown", (event) => {
  const p = canvasPoint(event);
  const scene = state.scene;
  if (dist(p, scene.emitter.origin) < 16) {
    drag = { kind: "emitter", last: p };
  } else {
    // Segment endpoints first (tilt), then segment bodies (move), then glass.
    for (const element of scene.elements) {
      if (element.kind === "glass") continue;
      if (dist(p, element.a) < 14) drag = { kind: "endpoint", element, end: "a", last: p };
      else if (dist(p, element.b) < 14) drag = { kind: "endpoint", element, end: "b", last: p };
      if (drag) break;
    }
    if (!drag) {
      for (const element of scene.elements) {
        if (element.kind !== "glass" && distanceToSegment(p, element.a, element.b) < 12) {
          drag = { kind: "segment", element, last: p };
          break;
        }
        if (element.kind === "glass" && pointInPolygon(p, element.polygon)) {
          drag = { kind: "glass", element, last: p };
          break;
        }
      }
    }
  }
  if (drag) canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", (event) => {
  if (!drag) return;
  const p = canvasPoint(event);
  const dx = p.x - drag.last.x;
  const dy = p.y - drag.last.y;
  drag.last = p;
  if (drag.kind === "emitter") {
    state.scene.emitter.origin.x += dx;
    state.scene.emitter.origin.y += dy;
  } else if (drag.kind === "endpoint") {
    drag.element[drag.end].x += dx;
    drag.element[drag.end].y += dy;
  } else if (drag.kind === "segment") {
    drag.element.a.x += dx;
    drag.element.a.y += dy;
    drag.element.b.x += dx;
    drag.element.b.y += dy;
  } else if (drag.kind === "glass") {
    for (const point of drag.element.polygon) {
      point.x += dx;
      point.y += dy;
    }
  }
  retrace();
});

canvas.addEventListener("pointerup", () => {
  drag = null;
});

loadPreset("prism");
