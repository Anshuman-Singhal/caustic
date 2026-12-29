// CLI argument checks: a typo in a numeric flag used to trace anyway and
// print NaN energy as JSON null with exit 0.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const run = (...args: string[]) =>
  spawnSync(process.execPath, ["src/cli.ts", ...args], { encoding: "utf8" });

test("non-numeric --angle and --rays are usage errors", () => {
  for (const args of [
    ["stats", "prism", "--angle", "abc"],
    ["stats", "prism", "--rays", "abc"],
    ["stats", "prism", "--rays", "0"],
    ["stats", "prism", "--rays", "2.5"],
  ]) {
    const result = run(...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /must be/);
  }
});

test("valid numeric flags still trace", () => {
  const result = run("stats", "prism", "--angle", "5", "--rays", "3");
  assert.equal(result.status, 0, result.stderr);
  const stats = JSON.parse(result.stdout);
  assert.ok(stats.segments > 0);
  assert.ok(Number.isFinite(stats.energy.truncated));
});
