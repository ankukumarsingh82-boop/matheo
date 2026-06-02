CREATE INDEX IF NOT EXISTS "LLMAnalysisLog_promptVersion_inputHash_validationStatus_createdAt_idx"
ON "LLMAnalysisLog" ("promptVersion", "inputHash", "validationStatus", "createdAt");
