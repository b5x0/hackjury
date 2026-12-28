#!/bin/sh
# Assemble the published folder. Usage: site/build.sh [output dir]
# The simulator uses the app's own scoring code, copied here, never forked.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out=${1:-"$root/site/.build"}
mkdir -p "$out/guide"
for f in index.html guide/index.html style.css lib.js sim.js favicon.svg sitemap.xml; do
  cp "$root/site/$f" "$out/$f"
done
cp "$root/src/scoring.js" "$out/scoring.js"
cp "$root/docs/social-preview.png" "$out/social-preview.png"
echo "Built $out"
