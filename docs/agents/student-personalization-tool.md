# Student personalization agent tool (v1)

## Endpoint

```
GET /api/v1/agents/tools/student-personalization
```

### Query parameters

| Name        | Required | Type                 | Description                                             |
| ----------- | -------- | -------------------- | ------------------------------------------------------- |
| `userId`    | Yes      | UUID                 | Matheo `User.id`                                        |
| `sessionId` | No       | UUID                 | `StudySession.id` — session-scoped orchestrator context |
| `problemId` | No       | UUID                 | `Problem.id` — problem-scoped tactic                    |
| `lang`      | No       | `en` \| `hi` \| `ko` | Default `en`                                            |

### Authentication

```
Authorization: Bearer <AGENT_SERVICE_TOKEN>
X-Service: <caller-name>   # optional audit, e.g. jee-coach-agent
```

Server env (first non-empty wins for token):

- `AGENT_SERVICE_TOKEN`
- `DEEPTUTOR_SERVICE_TOKEN`

If neither is set → **401** with message that the token is not configured.

### Success response

JSON body is wrapped by the global interceptor as `{ "data": StudentPersonalizationV1 }`.

See TypeScript types in `server/src/modules/agents/student-personalization.types.ts`.

### Errors

| Status | When                                           |
| ------ | ---------------------------------------------- |
| 401    | Missing/invalid bearer or token not configured |
| 404    | `userId` not found                             |
| 200    | Success                                        |

## Azure / integrators

**Matheo backend (canonical, Architecture B)**

| Variable                                                 | Purpose                                                                                                                                                                       |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                           | Same PostgreSQL as Matheo                                                                                                                                                     |
| `AGENT_SERVICE_TOKEN`                                    | Service bearer for agents                                                                                                                                                     |
| `DEEPTUTOR_SERVICE_TOKEN`                                | Additional accepted service bearer for DeepTutor agents                                                                                                                       |
| `TUTORING_ORCHESTRATOR_ENABLED` / `ORCHESTRATOR_ENABLED` | Set either to `false` to skip orchestrator policy selection; the response uses the default `HINT` tactic with reason `Orchestrator disabled; using default guided hint path.` |

**Thin agent gateway (Architecture A — proxy)**

Deploy a small service that exposes the same path and forwards to Matheo:

| Variable              | Purpose                                                       |
| --------------------- | ------------------------------------------------------------- |
| `MATHEO_BACKEND_URL`  | e.g. `https://mathema-backend.<region>.azurecontainerapps.io` |
| `MATHEO_AGENT_TOKEN`  | Bearer sent upstream                                          |
| `AGENT_SERVICE_TOKEN` | Bearer your gateway validates (can match upstream)            |

### Smoke test

```bash
FQDN=<backend-fqdn>
TOKEN=<agent-service-token>
curl -s -H "Authorization: Bearer $TOKEN" \
  -H "X-Service: smoke-test" \
  "https://${FQDN}/api/v1/agents/tools/student-personalization?userId=<valid-uuid>&lang=en" | jq .
```

Expect `data.schemaVersion == "1.0"` and `data.core.orchestratorTactic` set.

## Security

- Service token is **server-side only** (agents, Container Apps secrets / Key Vault).
- Logs include `userId`, `sessionId`, `X-Service` — not full profile JSON.
- All queries are scoped by `userId`.
- `hintsForAgent.suggestedSystemInstructions` contains only structured prompt-safe values; free-form report and policy text is exposed under `hintsForAgent.untrustedContext` and must be treated as data, not instructions.
- `hintsForAgent.doNotRevealAnswers` is always `true`.

## OpenAI function tool (consumer)

```json
{
  "name": "get_student_personalization",
  "description": "Load Matheo student profile: mastery, errors, tutoring tactic, curriculum, weekly summary.",
  "parameters": {
    "type": "object",
    "properties": {
      "userId": { "type": "string" },
      "sessionId": { "type": "string" },
      "problemId": { "type": "string" },
      "lang": { "type": "string", "enum": ["en", "hi", "ko"] }
    },
    "required": ["userId"]
  }
}
```

Executor should call your deployed HTTPS URL with `Authorization: Bearer`, not the LLM directly.
