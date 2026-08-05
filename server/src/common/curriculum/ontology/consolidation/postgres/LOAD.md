# Load order (psql)

```bash
psql "$DATABASE_URL" -f consolidation/postgres/schema.sql
# Then \copy each CSV into the matching table (headers match columns).
```

Suggested order: chapters → concepts → learning_outcomes → skills → misconceptions → strengths → indicators → junction tables → prerequisites.
