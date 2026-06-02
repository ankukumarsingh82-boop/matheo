CREATE INDEX IF NOT EXISTS "WrongNote_userId_createdAt_idx"
ON "WrongNote" ("userId", "createdAt");

CREATE INDEX IF NOT EXISTS "MasterySnapshot_userId_score_idx"
ON "MasterySnapshot" ("userId", "score");
