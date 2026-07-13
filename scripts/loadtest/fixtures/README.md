# Load-test fixture PDFs

| File | Who uses it |
|------|-------------|
| `assignment.pdf` | Teacher publishes the worksheet (once per fresh run) |
| `solution-a.pdf` | k6 VUs **1–5** (`loadtest.student.01`–`05`) when `VUS=10` |
| `solution-b.pdf` | k6 VUs **6–10** (`loadtest.student.06`–`10`) when `VUS=10` |

These files are committed so another developer can run without collecting papers. Replace them if you need different content; keep the same filenames or pass `SOLUTION_A` / `SOLUTION_B` to k6.

For a larger VU count, `classroom-load.js` splits A/B by VU index (first half A, second half B).

Human SPA probe (`loadtest.student.11`) uploads their **own** PDF in the browser — not these fixtures.
