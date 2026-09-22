#!/usr/bin/env bash
# One-time (and safe-to-re-run) Graphify setup for this clone.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v graphify >/dev/null 2>&1; then
  echo "graphify is not on PATH."
  echo "Install with: uv tool install graphifyy"
  echo "Then: uv tool update-shell  (and open a new terminal if needed)"
  exit 1
fi

echo "==> graphify $(graphify --version 2>/dev/null || true)"

if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "==> installing post-commit / post-checkout hooks"
  graphify hook install || echo "warning: hook install failed (continuing)"
else
  echo "==> skipping hooks (not a git checkout)"
fi

if [[ ! -f graphify-out/graph.json ]]; then
  echo "==> no graph yet — code-only extract"
  graphify extract . --code-only --no-cluster
  graphify cluster-only . --no-viz --no-label --graph graphify-out/graph.json
else
  echo "==> updating existing graph (changed files only)"
  graphify update . --no-cluster || graphify update .
  if [[ ! -f graphify-out/GRAPH_REPORT.md ]]; then
    graphify cluster-only . --no-viz --no-label --graph graphify-out/graph.json
  fi
fi

TAG="$(basename "$ROOT")"
if graphify global add graphify-out/graph.json --as "$TAG"; then
  echo "==> registered in local overlay as '$TAG'"
  echo "    query with: graphify query \"...\" --graph ~/.graphify/global-graph.json"
else
  echo "warning: could not register global graph (optional; laptop-only overlay)"
fi

echo
echo "Done. Team source of truth: $ROOT/graphify-out/graph.json"
echo "Docs: $ROOT/docs/GRAPHIFY.md"
