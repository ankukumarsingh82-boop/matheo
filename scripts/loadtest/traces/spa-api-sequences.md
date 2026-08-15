# SPA-equivalent API sequences (for mixed-site-load.js)

Captured from the React app’s `app/src/lib/queries.ts` / auth bootstrap — the same Nest
`/api/v1` calls the website fires. k6 replays these sequences (not invented endpoints).

Refresh tokens with matching `X-Device-Id` when needed (`POST /auth/refresh`).

## Student browse (homework portal)

After login (browser) or with prefetched JWT (k6):

1. `GET /users/me`
2. `GET /student/classes`
3. `GET /student/classes/:classId` — portal includes assignments / submission status
4. Optional: `GET /student/classes/:classId/assignments/:assignmentId/my-grading-result`

Frontend routes: `/app` → `/app/classes/:classId` → `/app/classes/:classId/homework`

## Student submit

1. Same browse as above
2. `POST /student/classes/:classId/assignments/:assignmentId/submit` (multipart: `files`, optional `answerText` / `pageNumbers`)
3. Poll `GET .../my-grading-result` until `gradingStatus` is `COMPLETED` or `FAILED`

Frontend route: `/app/classes/:classId/homework/:assignmentId/attempt`

## Teacher light (classrooms + worksheets + hub)

1. `GET /users/me`
2. `GET /teacher/classes`
3. `GET /teacher/classes/:classId`
4. `GET /teacher/classes/:classId/worksheets`
5. `GET /teacher/classes/:classId/assignments`
6. If `ASSIGNMENT_ID` set:
   - `GET /teacher/classes/:classId/assignments/:assignmentId/grading`
   - `GET /teacher/classes/:classId/assignments/:assignmentId/submissions`

Frontend routes: `/app/teacher` → class → worksheets / published-assignments / grading hub

## Teacher heavy (once per run)

Prefer quick-generate (smaller than full PDF extract):

1. Teacher light sequence
2. `POST /teacher/classes/:classId/worksheets/quick-generate` with a tiny section payload
   (classLevel `12`, subject `Mathematics`, 1 short question)

Fallback (out-of-band or when enabled): `POST .../worksheets/upload/extract-stream` with
`fixtures/assignment.pdf` — heavy Document Intelligence + LLM; keep to 1 concurrent VU.

## SWA asset warm (k6)

Before API loops, k6 should:

1. `GET {SPA_BASE_URL}/` (or `/login`)
2. Parse HTML for `/assets/*.js` and `/assets/*.css` (or hit known entry if parse fails)
3. `GET` those assets once per VU

This approximates CDN + SPA download cost without a full browser.

## Notes

- Auth login is **not** in the k6 hot path (prefetch). Playwright browsers do real login, staggered.
- Teacher 2 light VUs use `CLASS2_ID=loadtest-class-teacher2` (their own class).
- Teacher 1 heavy + student submitters use `CLASS_ID=loadtest-class-50`.
