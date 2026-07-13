#!/usr/bin/env bash
# Snapshot Azure health / cost proxies before or after a load test.
# Usage:
#   ./scripts/loadtest/snapshot-azure.sh
#   ./scripts/loadtest/snapshot-azure.sh after
set -euo pipefail

LABEL="${1:-before}"
RG="${RESOURCE_GROUP:-matheo-prod}"
BACKEND="${BACKEND_APP:-mathema-backend}"
CORRECTOR="${CORRECTOR_APP:-mathema-corrector}"
LOGS_WS="${LOG_ANALYTICS_NAME:-mathema-logs}"
PG_SERVER="${POSTGRES_SERVER:-mathema-pg-mpcjrbbnq3n5s}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="${LOADTEST_SNAPSHOT_DIR:-artifacts/load-tests}"
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/azure-snapshot-${LABEL}-${STAMP}.txt"

pg_metric() {
  local metric="$1"
  local sub end start
  sub="$(az account show --query id -o tsv 2>/dev/null || true)"
  [[ -z "${sub:-}" ]] && { echo "n/a"; return; }
  end="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  if date -u -v-15M +%Y-%m-%dT%H:%M:%SZ >/dev/null 2>&1; then
    start="$(date -u -v-15M +%Y-%m-%dT%H:%M:%SZ)"
  else
    start="$(date -u -d '15 minutes ago' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo "")"
  fi
  [[ -z "${start:-}" ]] && { echo "n/a"; return; }
  az monitor metrics list \
    --resource "/subscriptions/${sub}/resourceGroups/${RG}/providers/Microsoft.DBforPostgreSQL/flexibleServers/${PG_SERVER}" \
    --metric "$metric" \
    --interval PT1M \
    --start-time "$start" \
    --end-time "$end" \
    --aggregation Average \
    --query "value[0].timeseries[0].data[-1].average" \
    -o tsv 2>/dev/null || echo "n/a"
}

{
  echo "=== Load-test Azure snapshot (${LABEL}) @ ${STAMP} UTC ==="
  echo "RG=$RG BACKEND=$BACKEND CORRECTOR=$CORRECTOR PG=$PG_SERVER"
  echo

  echo "--- Backend replicas ---"
  az containerapp replica list -g "$RG" -n "$BACKEND" -o table 2>&1 || true
  echo

  echo "--- Backend revision / minReplicas ---"
  az containerapp show -g "$RG" -n "$BACKEND" \
    --query "{revision:properties.latestRevisionName,minReplicas:properties.template.scale.minReplicas,maxReplicas:properties.template.scale.maxReplicas}" \
    -o json 2>&1 || true
  echo

  echo "--- Corrector replicas ---"
  az containerapp replica list -g "$RG" -n "$CORRECTOR" -o table 2>&1 || true
  echo

  echo "--- Postgres Flexible Server metrics (live proxies, ~1m grain) ---"
  echo "cpu_percent=$(pg_metric cpu_percent)"
  echo "active_connections=$(pg_metric active_connections)"
  echo "memory_percent=$(pg_metric memory_percent)"
  echo "storage_percent=$(pg_metric storage_percent)"
  echo "cpu_credits_remaining=$(pg_metric cpu_credits_remaining)"
  echo

  echo "--- Postgres cost (Cost Management — LAGS hours–day; not live burn) ---"
  az cost management query \
    --type ActualCost \
    --scope "/subscriptions/$(az account show --query id -o tsv)/resourceGroups/${RG}" \
    --timeframe MonthToDate \
    -o json 2>&1 | head -c 2000 || echo "(cost query unavailable — use Portal Cost Analysis)"
  echo
  echo "Portal: RG ${RG} → Cost Analysis → filter Microsoft.DBforPostgreSQL/flexibleServers / ${PG_SERVER}"
  echo

  echo "--- Log Analytics daily cap ---"
  SUB="$(az account show --query id -o tsv 2>/dev/null || true)"
  if [[ -n "${SUB:-}" ]]; then
    az rest --method get \
      --url "https://management.azure.com/subscriptions/${SUB}/resourceGroups/${RG}/providers/Microsoft.OperationalInsights/workspaces/${LOGS_WS}?api-version=2023-09-01" \
      --query "{capping:properties.workspaceCapping,retention:properties.retentionInDays}" -o json 2>&1 || true
  fi
  echo

  echo "--- Recent billable LA usage (last 6h, if query API works) ---"
  WS_ID="$(az monitor log-analytics workspace list -g "$RG" --query "[?name=='${LOGS_WS}'].customerId|[0]" -o tsv 2>/dev/null || true)"
  if [[ -n "${WS_ID:-}" ]]; then
    TOKEN="$(az account get-access-token --resource https://api.loganalytics.io --query accessToken -o tsv 2>/dev/null || true)"
    if [[ -n "${TOKEN:-}" ]]; then
      curl -sS -X POST "https://api.loganalytics.io/v1/workspaces/${WS_ID}/query" \
        -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" \
        -d '{"query":"Usage | where TimeGenerated > ago(6h) | where IsBillable == true | summarize GB=round(sum(Quantity)/1024.0, 4) by DataType | order by GB desc"}' \
        | python3 -c "import sys,json; d=json.load(sys.stdin); t=(d.get('tables') or [{}])[0];
print('cols', [c.get('name') for c in (t.get('columns') or [])]);
[print(r) for r in (t.get('rows') or [])[:15]]" 2>&1 || true
    fi
  fi
  echo
  echo "=== end snapshot ==="
} | tee "$OUT"

echo "Wrote $OUT"
echo
echo "War-room reminders:"
echo "  1) k6 terminal — p95 / submit_duration / http_req_failed / grading_wait"
echo "  2) npm run loadtest:monitor — hub statuses + report snippets + Postgres metrics"
echo "  3) Portal → $BACKEND Metrics (CPU, replicas, requests)"
echo "  4) Portal → $CORRECTOR Metrics (AI)"
echo "  5) Postgres Flexible Server metrics (CPU, connections, credits)"
echo "  6) App Insights mathema-ai Failures / Performance"
echo "  7) Human SPA probe as loadtest.student.11 during PROCESSING peak"
echo "Hard-stop if: LA OverQuota, AOAI 429 storm, backend 5xx >5%, crash loops"
