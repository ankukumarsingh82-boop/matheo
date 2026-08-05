# Vedora Global Educational Ontology — Consolidation

Phase 1 foundation: stable public IDs, Learning Outcomes layer, and seed exports for PostgreSQL (Neo4j scaffold included, runtime deferred).

## Architecture

```text
Chapter (C10-… / C11-…)
  └── Concept (CON_* / C0001)
        └── Learning Outcome (LO0001)     ← measurable objective (NEP/CBSE)
              └── Skill (SKL_* / S0001)  ← observable ability
                    ├── Misconceptions (M0001)  ↔ many-to-many
                    └── Strengths (ST0001)      ↔ many-to-many
```

- **Class 11**: mostly flat `Concept → Skill` in chapter JSON; exporter synthesizes 1:1 LOs.
- **Class 10+**: prefer explicit `Concept → LO → Skill` nesting (see Real Numbers).

Semantic codes remain machine-stable keys. Public IDs never renumber (`id-map.json`).

## Regenerating seeds

```bash
npm run ontology:export
# from matheo/server
```

## Grade coverage

| Class | Status |
|-------|--------|
| 11 | ✅ 14 chapters |
| 10 | ⏳ in progress (Real Numbers first) |
