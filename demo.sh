#!/usr/bin/env bash
# caustic demo: physics tests, preset stats, and SVG renders.
# Everything runs on Node's native TypeScript stripping. No install step.
set -euo pipefail
cd "$(dirname "$0")"

echo "== physics tests =="
node --test "tests/*.test.ts" 2>&1 | grep -E "^(✔|ℹ (tests|pass|fail))" || node --test "tests/*.test.ts"

echo
echo "== presets =="
node src/cli.ts list

echo
echo "== prism stats (white light) =="
node src/cli.ts stats prism

echo
echo "== renders =="
mkdir -p examples
for preset in prism lens fiber droplet infinity corner; do
  node src/cli.ts render "$preset" --out "examples/$preset.svg"
done

echo
echo "Interactive bench:  node --no-warnings server.ts   then open http://localhost:4180"
