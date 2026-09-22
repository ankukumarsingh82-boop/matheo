# Graphify — codebase knowledge graph

Graphify maps this repo into a local JSON graph so Cursor, CI, and scripts can ask “what connects X to Y?” instead of grepping the whole monorepo.

It is **not** a database in Azure and **not** chat memory. The graph is files on disk.

## Storage

| Location | Shared? | What it is |
|---|---|---|
| `graphify-out/graph.json` | Yes — commit this | Queryable architecture graph |
| `graphify-out/GRAPH_REPORT.md` | Yes — commit this | Hubs, communities, suggested questions |
| `graphify-out/manifest.json` | Yes — commit this | Incremental extract manifest |
| `graphify-out/cache/` | No — gitignored | SHA256 skip-cache (machine-local) |
| `graphify-out/cost.json` | No — gitignored | LLM cost if a docs pass is used |
| `graphify-out/*.html` | No — gitignored | Optional visualization |
| `~/.graphify/global-graph.json` | No — your laptop only | Merge of Matheo + other repos |

CI and teammates get the graph by cloning this repo. Query it anywhere the file exists:

```bash
graphify query "how does homework reach the corrector?" --graph graphify-out/graph.json --budget 800
```

## One-time setup (each clone)

Requires Python 3.10+ and [uv](https://docs.astral.sh/uv/).

```bash
uv tool install graphifyy    # CLI command is `graphify`
./scripts/setup-graphify.sh  # git hooks + extract/update if needed
```

`setup-graphify.sh` installs post-commit / post-checkout hooks so the graph rebuilds after commits. The merge driver (`graphify-out/graph.json merge=graphify` in `.gitattributes`) union-merges two graph updates instead of leaving conflict markers.

Keep the graph current:

| You do | Graphify does |
|---|---|
| `git commit` | post-commit hook rebuilds AST-only (no LLM) |
| `git checkout` / `git switch` | post-checkout hook rebuilds |
| `git pull` / merge | **you** run `graphify update .` |
| Query looks stale, or a large refactor | `graphify update . && graphify global add graphify-out/graph.json --as matheo` |

The post-commit rebuild runs after the commit lands, so `graphify-out/graph.json` often shows as modified immediately after a commit. Sweep it into the next commit (or run `graphify update .` and amend if you have not pushed).

After a clone on a new machine, re-register the laptop overlay (not committed):

```bash
./scripts/setup-graphify.sh
# or:
graphify global add graphify-out/graph.json --as matheo
```

## What is indexed

Code-only AST (no LLM, no API key): `server/src`, `app/src`, `services/corrector/app`, `services/math-helper`, Prisma schema, READMEs that are classified as code-adjacent.

Excluded via `.graphifyignore` (on top of `.gitignore`): curriculum chapter JSON, corrector eval fixtures, load tests, Android, venvs, Prisma SQL migrations.

Rebuild:

```bash
graphify extract . --code-only --no-cluster
graphify cluster-only . --no-viz --no-label --graph graphify-out/graph.json
```

## How to query

| Need | Command |
|---|---|
| Scoped answer | `graphify query "..." --budget 800` |
| Path between symbols | `graphify path "Homework" "Corrector"` |
| One symbol | `graphify explain "NormalizedProblem"` |
| Reverse impact | `graphify affected "NormalizedProblem"` |

Always open the source files the graph cites. Trust `EXTRACTED` edges; verify `INFERRED` ones.

**Skip Graphify** for one-file CSS/copy/TypeScript fixes. It helps when you do not already know which files to open.

## Multiple codebases

Each git repo keeps its own `graphify-out/`. Markassist uses the same layout beside this checkout.

```bash
# From this repo
graphify query "..." --budget 800

# Markassist
graphify query "..." --graph ../markassist/graphify-out/graph.json --budget 800
```

To ask questions that span both products, register them into a **laptop-local** overlay (not committed, not CI):

```bash
graphify global add graphify-out/graph.json --as matheo
graphify global add ../markassist/graphify-out/graph.json --as markassist
graphify global list
graphify query "where is rubric review implemented?" --graph ~/.graphify/global-graph.json --budget 800
```

Do **not** extract Graphify against `matheomycopy-deploy-*` (snapshot tree).

## Team / CI

- Clone includes `graph.json`. No extra service.
- After architecture-heavy commits, include the updated `graphify-out/graph.json` and `GRAPH_REPORT.md` in the PR.
- Pipelines: checkout, then the same CLI. There is no public Graphify HTTP API in this phase.
- Optional later: `python -m graphify.serve graphify-out/graph.json --transport http --port 8080` if an agent cannot clone the repo.

## Cursor

`.cursor/rules/graphify.mdc` tells the assistant to query the graph for architecture / impact questions and to skip it for known-file edits.
