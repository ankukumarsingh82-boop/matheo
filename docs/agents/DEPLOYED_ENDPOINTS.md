# Student personalization tool — production endpoints

**Last deploy:** image `mathema-backend:agent-tool-202605291256` on Container App `mathema-backend` (revision `mathema-backend--0000006`).

If `/api/v1/health/live` times out, check Container App logs — startup runs `prisma migrate deploy` and needs a valid `database-url` Key Vault secret.

**Base URL (HTTPS)**

```
https://mathema-backend.livelysky-8c76a1f3.centralindia.azurecontainerapps.io
```

**API prefix:** `/api/v1`

## Primary endpoint (external agents)

| Method | Path | Auth |
|--------|------|------|
| `GET` | `/api/v1/agents/tools/student-personalization` | `Authorization: Bearer <AGENT_SERVICE_TOKEN>` |

### Query parameters

| Name | Required | Description |
|------|----------|-------------|
| `userId` | Yes | Matheo `User.id` (UUID) |
| `sessionId` | No | `StudySession.id` |
| `problemId` | No | `Problem.id` |
| `lang` | No | `en` \| `hi` \| `ko` (default `en`) |

### Optional header

`X-Service: <caller-name>` — audit only (e.g. `deeptutor`, `jee-coach`)

### Example

```bash
export TOOL_BASE_URL="https://mathema-backend.livelysky-8c76a1f3.centralindia.azurecontainerapps.io"
export AGENT_SERVICE_TOKEN="<from Key Vault secret agent-service-token or .env.agent-tool.credentials>"

curl -s \
  -H "Authorization: Bearer ${AGENT_SERVICE_TOKEN}" \
  -H "X-Service: my-external-agent" \
  "${TOOL_BASE_URL}/api/v1/agents/tools/student-personalization?userId=<USER_UUID>&lang=en" | jq .
```

### Response

Wrapped as `{ "data": { "schemaVersion": "1.0", "core": {...}, "extended": {...}, "hintsForAgent": {...} } }`.

Use `data.hintsForAgent.suggestedSystemInstructions` as the LLM system prompt supplement.

## Health (no auth)

| Method | Path |
|--------|------|
| `GET` | `/api/v1/health/live` |
| `GET` | `/api/v1/health/ready` |

## Azure resources

| Resource | Name |
|----------|------|
| Resource group | `matheo-rg` |
| Container App | `mathema-backend` |
| Secret | `agent-service-token` → env `AGENT_SERVICE_TOKEN` |

## OpenAI function tool name

`get_student_personalization` — executor must call the HTTP endpoint above (not the LLM directly).

See [student-personalization-tool.md](./student-personalization-tool.md) for the full contract.
