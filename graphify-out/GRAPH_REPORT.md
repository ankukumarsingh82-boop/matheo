# Graph Report - matheo  (2026-09-21)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 9064 nodes · 23829 edges · 315 communities (281 shown, 34 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 981 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `15fc254f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65
- Community 66
- Community 67
- Community 68
- Community 69
- Community 70
- Community 71
- Community 72
- Community 73
- Community 74
- Community 75
- Community 76
- Community 77
- Community 78
- Community 79
- Community 80
- Community 81
- Community 82
- Community 83
- Community 84
- Community 85
- Community 86
- Community 87
- Community 88
- Community 89
- Community 90
- Community 91
- Community 92
- Community 93
- Community 94
- Community 95
- Community 96
- Community 97
- Community 98
- Community 99
- Community 100
- Community 101
- Community 102
- Community 103
- Community 104
- Community 105
- Community 106
- Community 107
- Community 108
- Community 109
- Community 110
- Community 111
- Community 112
- Community 113
- Community 114
- Community 115
- Community 116
- Community 117
- Community 118
- Community 119
- Community 120
- Community 121
- Community 122
- Community 123
- Community 124
- Community 125
- Community 126
- Community 127
- Community 128
- Community 129
- Community 130
- Community 131
- Community 132
- Community 133
- Community 134
- Community 135
- Community 136
- Community 137
- Community 138
- Community 139
- Community 140
- Community 141
- Community 142
- Community 143
- Community 144
- Community 145
- Community 146
- Community 147
- Community 148
- Community 149
- Community 150
- Community 151
- Community 152
- Community 153
- Community 154
- Community 155
- Community 156
- Community 157
- Community 158
- Community 159
- Community 161
- Community 162
- Community 163
- Community 164
- Community 165
- Community 166
- Community 167
- Community 168
- Community 169
- Community 170
- Community 171
- Community 172
- Community 173
- Community 174
- Community 175
- Community 177
- Community 178
- Community 179
- Community 180
- Community 181
- Community 182
- Community 183
- Community 184
- Community 185
- Community 186
- Community 187
- Community 188
- Community 189
- Community 190
- Community 191
- Community 192
- Community 193
- Community 194
- Community 195
- Community 196
- Community 197
- Community 198
- Community 199
- Community 200
- Community 201
- Community 202
- Community 203
- Community 204
- Community 205
- Community 206
- Community 207
- Community 208
- Community 209
- Community 210
- Community 211
- Community 212
- Community 213
- Community 214
- Community 215
- Community 216
- Community 217
- Community 218
- Community 219
- Community 220
- Community 221
- Community 222
- Community 223
- Community 224
- Community 225
- Community 226
- Community 227
- Community 228
- Community 229
- Community 230
- Community 231
- Community 232
- Community 233
- Community 234
- Community 235
- Community 236
- Community 237
- Community 238
- Community 239
- Community 240
- Community 241
- Community 242
- Community 243
- Community 244
- Community 245
- Community 246
- Community 247
- Community 248
- Community 249
- Community 250
- Community 251
- Community 253
- Community 254
- Community 255
- Community 256
- Community 257
- Community 258
- Community 259
- Community 260
- Community 261
- Community 262
- Community 263
- Community 264
- Community 265
- Community 266
- Community 267
- Community 268
- Community 269
- Community 270
- Community 271
- Community 272
- Community 273
- Community 274
- Community 275
- Community 276
- Community 277
- Community 278
- Community 279
- Community 280
- Community 281
- Community 282
- Community 283
- Community 284
- Community 285
- Community 286
- Community 287
- Community 288
- Community 289
- Community 290
- Community 291
- Community 292
- Community 293
- Community 294
- Community 295
- Community 296
- Community 297
- Community 298
- Community 299
- Community 301
- Community 303
- Community 304
- Community 305
- Community 306
- Community 307
- Community 308

## God Nodes (most connected - your core abstractions)
1. `@nestjs/common` - 242 edges
2. `CurrentUser` - 223 edges
3. `PrismaService` - 204 edges
4. `@prisma/client` - 142 edges
5. `TeacherClassroomService` - 141 edges
6. `Lang` - 137 edges
7. `get()` - 127 edges
8. `ExtractedQuestion` - 125 edges
9. `react` - 110 edges
10. `post()` - 91 edges

## Surprising Connections (you probably didn't know these)
- `renderFailure()` --calls--> `latexFragmentLooksDamaged()`  [EXTRACTED]
  scripts/latex-render-smoke.ts → app/src/lib/worksheet/mcq-body-parser.ts
- `AdminConsoleGate()` --indirect_call--> `fetchMe()`  [INFERRED]
  app/src/components/admin/AdminConsoleGate.tsx → app/src/lib/queries.ts
- `HomeScreen()` --indirect_call--> `fetchStudentClasses()`  [INFERRED]
  app/src/components/main/HomeScreen.tsx → app/src/lib/queries.ts
- `LearnScreen()` --indirect_call--> `fetchMe()`  [INFERRED]
  app/src/components/main/LearnScreen.tsx → app/src/lib/queries.ts
- `MeScreen()` --indirect_call--> `fetchDashboardSummary()`  [INFERRED]
  app/src/components/main/MeScreen.tsx → app/src/lib/queries.ts

## Import Cycles
- None detected.

## Communities (315 total, 34 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.02
Nodes (153): ReportScreen(), HeatmapCell, LearningHeatmap(), startOfDay(), toLevel(), StudentLearningReflectionPage(), PerformanceTimelineChart(), ClassAnnouncementPanel() (+145 more)

### Community 1 - "Community 1"
Cohesion: 0.04
Nodes (122): app_src_assets_vedora_logo, AppScaffold(), AppScaffoldProps, AppTopBar(), AppTopBarProps, EmptyState(), EmptyStateProps, MetricPanel() (+114 more)

### Community 2 - "Community 2"
Cohesion: 0.03
Nodes (74): @nestjs/event-emitter, @nestjs/schedule, MasteryModelKey, MEMORY_SCHEMA_VERSIONS, MemorySchemaKey, ConceptResolution, ConceptResolutionInput, ResolvedConcept (+66 more)

### Community 3 - "Community 3"
Cohesion: 0.02
Nodes (91): bullmq, @nestjs/bullmq, @nestjs/config, @nestjs/core, @nestjs/passport, passport-jwt, importOne(), main() (+83 more)

### Community 4 - "Community 4"
Cohesion: 0.04
Nodes (54): ref_express, ref_multer, @nestjs/common, ref_nestjs_platform_express, IS_PUBLIC_KEY, AdminGuard, Injectable, JwtAuthGuard (+46 more)

### Community 5 - "Community 5"
Cohesion: 0.03
Nodes (43): CurrentLang, Lang, AdaptivePlan, generateAdaptivePlan(), AiCoachController, Controller, Get, Query (+35 more)

### Community 6 - "Community 6"
Cohesion: 0.04
Nodes (97): ForgotPasswordPage, JoinClassPage, MainAppPage, PrincipalAssignmentStatsPage, PrincipalClassesPage, PrincipalDashboardPage, PrincipalStudentsPage, PrincipalTeacherActivityPage (+89 more)

### Community 7 - "Community 7"
Cohesion: 0.04
Nodes (8): formatGradingSummaryBrief(), CreateKnowledgeItemDto, IsEnum, IsOptional, IsString, MaxLength, TeacherClassroomService, Injectable

### Community 8 - "Community 8"
Cohesion: 0.05
Nodes (106): _apply_correct_one_mark_mcq_full_award(), build_combined_mark_prompt(), combined_mark_template(), _ensure_minimal_evidence(), _fallback_mark_result(), mark_with_ai(), _minimal_evidence(), _no_attempt_result() (+98 more)

### Community 9 - "Community 9"
Cohesion: 0.05
Nodes (93): app_llm, app_schemas, argparse, asyncio, httpx, inspect, mimetypes, pathlib (+85 more)

### Community 10 - "Community 10"
Cohesion: 0.03
Nodes (87): AzureChatOpenAI, BaseSettings, CompletedProcess, contextlib, contextvars, eval_run_layout_v2_eval, main(), _parse_setenv() (+79 more)

### Community 11 - "Community 11"
Cohesion: 0.03
Nodes (47): PrismaService, Injectable, ActivityModule, Module, ActivityRepository, Injectable, ActivityService, Injectable (+39 more)

### Community 12 - "Community 12"
Cohesion: 0.04
Nodes (49): ErrorType, CALCULATION_MISTAKE, CONCEPT_MISUNDERSTANDING, OTHER, TIME_SHORTAGE, NoteStatus, ANALYZING, MASTERED (+41 more)

### Community 13 - "Community 13"
Cohesion: 0.03
Nodes (67): AdminDraftEditorScreen(), DIFF_OPTS, DISTRACTOR_OPTS, DraftChoice, DraftDetail, DraftPayload, DraftStep, AdminIngestScreen() (+59 more)

### Community 14 - "Community 14"
Cohesion: 0.09
Nodes (20): CurrentUser, ClassJoinCodeController, contentTypeFromPath(), parsePageNumbers(), ServeFileController, StudentClassroomController, TeacherClassroomController, Body (+12 more)

### Community 15 - "Community 15"
Cohesion: 0.05
Nodes (58): AdminConsoleGate(), AdminDraftListScreen(), CLASSES, DraftSummary, STATUS_TINTS, STATUSES, AdminCognitiveStudentScreen(), ChapterMeta (+50 more)

### Community 16 - "Community 16"
Cohesion: 0.07
Nodes (61): kbQuestionLatexFailed(), BLOOM_ORDER, bloomSortValue(), BrowseSourcePriority, candidateScore(), CASE_STUDY_KB_TYPES, DIFFICULTY_PROFILES, difficultyBandsForProfile() (+53 more)

### Community 17 - "Community 17"
Cohesion: 0.06
Nodes (74): NamedTuple, MarkWithPrompt, homework_extract(), _emit(), _extract_answers(), HomeworkOcrStageResult, _mapping_items_from_matched(), _mark_one() (+66 more)

### Community 18 - "Community 18"
Cohesion: 0.07
Nodes (73): AnchoredMcqLabel, applyAssertionReasonOptions(), ASSERTION_REASON_OPTIONS, assertMcqOptionsComplete(), bodyHasAnchoredMcqLabels(), bodyLooksLikeNonMcqProveStem(), bracesUnbalanced(), bracketsLookUnbalanced() (+65 more)

### Community 19 - "Community 19"
Cohesion: 0.08
Nodes (69): deriveDisplay(), AnchoredMcqLabel, applyAssertionReasonOptions(), ASSERTION_REASON_OPTIONS, assertMcqOptionsComplete(), bodyHasAnchoredMcqLabels(), bodyLooksLikeNonMcqProveStem(), bracesUnbalanced() (+61 more)

### Community 20 - "Community 20"
Cohesion: 0.06
Nodes (71): ModelSolution, Structured LLM output for the homework solver (no numbered steps)., SolverOutput, _build_prompt(), _call_solver(), final_answer_has_labels(), final_answer_matches_choice(), _format_label_list() (+63 more)

### Community 21 - "Community 21"
Cohesion: 0.07
Nodes (68): app_main, fastapi_testclient, _decode_image(), _deskew_bgr(), _detect_page_quad(), _encode_png(), _estimate_paper_background(), _estimate_skew_degrees() (+60 more)

### Community 22 - "Community 22"
Cohesion: 0.08
Nodes (68): io, _apply_printed_number_reconciliation(), assemble_questions_v2(), _fold_lifted_internal_choice(), _printable_branch_label(), Recover a case-study (i)(a)/OR/(i)(b) that was lifted into top-level orBranches., Relabel only when printedNumber fills an unclaimed hole; otherwise flag., Re-transcribe a crop that contains two question starts, at most once per… (+60 more)

### Community 23 - "Community 23"
Cohesion: 0.05
Nodes (52): ConfidenceSlider(), Props, CopyTextButton(), CopyTextButtonProps, Modal(), Props, OnboardingSession, ProtectedRoute() (+44 more)

### Community 24 - "Community 24"
Cohesion: 0.05
Nodes (40): LANG_INSTRUCTION, PERSPECTIVE_EN, PROMPT_VERSION, StepwiseGuide, StepwiseGuideContext, stepwiseGuidePrompt(), StepwiseGuideSchema, StepwiseGuideStepSchema (+32 more)

### Community 25 - "Community 25"
Cohesion: 0.07
Nodes (52): WorksheetPrintPage, PrintAnswerKey(), formatClassSection(), formatDate(), PrintAssignmentHeader(), formatClassSection(), formatDate(), PrintCbseHeader() (+44 more)

### Community 26 - "Community 26"
Cohesion: 0.05
Nodes (41): ref_crypto, ref_ms, @nestjs/jwt, isUniqueConstraintError(), randomSchoolJoinToken(), AdminSchoolsController, Body, Controller (+33 more)

### Community 27 - "Community 27"
Cohesion: 0.05
Nodes (46): ERROR_TYPE_COLOR, ERROR_TYPE_LABEL_KO, AI_COACH_EN, CHOICE_EN, CONCEPT_EN, DIFFICULTY_EN, ERROR_TYPE_EN, FORMULA_EN (+38 more)

### Community 28 - "Community 28"
Cohesion: 0.06
Nodes (51): CONCEPT_STOPWORDS, conceptCodesForSelection(), foldConceptName(), humanizeConceptTag(), KbConceptOption, looksLikeOpaqueConceptId(), mapConceptTagsToOptions(), normalizeConceptName() (+43 more)

### Community 29 - "Community 29"
Cohesion: 0.07
Nodes (62): _batch_question_keys(), extract_answers(), _extract_answers_once(), _run_batch(), _hints_for_batch(), _merge_batch_results(), _normalize_extract_result(), _ocr_for_batch() (+54 more)

### Community 30 - "Community 30"
Cohesion: 0.08
Nodes (58): RootRedirect(), IdentifierInput(), PasswordInput(), VedoraAuthPage(), VedoraBackButton(), VedoraBrand(), VedoraCta(), VedoraError() (+50 more)

### Community 31 - "Community 31"
Cohesion: 0.05
Nodes (30): ioredis, @nestjs/throttler, openai, RedisThrottlerStorage, ThrottlerStorageRecord, AiService, Injectable, EmbeddingProvider (+22 more)

### Community 32 - "Community 32"
Cohesion: 0.06
Nodes (57): App(), PageViewTracker(), ImpersonationBanner(), AuthProvider(), AuthState, Ctx, getJwtExpiryMs(), GoogleAuthResponse (+49 more)

### Community 33 - "Community 33"
Cohesion: 0.06
Nodes (58): cv2, numpy, pypdf, pytest, _png_filename(), prepare_answer_sheet_files_for_ocr(), _one(), _prepare_one_sync() (+50 more)

### Community 34 - "Community 34"
Cohesion: 0.05
Nodes (33): OnWorkerEvent, AttemptAnalysis, AttemptAnalysisInput, AttemptAnalysisSchema, buildAttemptAnalysisPrompt(), ERROR_CODE_HINT, ErrorCodeSchema, LANG_INSTRUCTION (+25 more)

### Community 35 - "Community 35"
Cohesion: 0.06
Nodes (56): collections_abc, layout_configured(), build_transcribe_jobs(), _dump_debug_artifacts(), _inline_flattened_options(), _is_plain_option_key(), missing_neighbour_number(), _parse_compound_option_key() (+48 more)

### Community 36 - "Community 36"
Cohesion: 0.05
Nodes (48): IsNotEmpty, Length, AuthChannel, AuthRequestContext, GoogleAuthResult, IssuedTokens, ResolvedIdentifier, AuthIdentifierDto (+40 more)

### Community 37 - "Community 37"
Cohesion: 0.06
Nodes (52): collections, Counter, apply_fidelity_guard(), apply_fidelity_to_work(), _atom_family(), _atom_key(), _best_ocr_line(), _blank_family_atoms() (+44 more)

### Community 38 - "Community 38"
Cohesion: 0.05
Nodes (28): Header, daysUntil(), ChangePasswordDto, IsString, MinLength, JoinSchoolDto, IsString, MinLength (+20 more)

### Community 39 - "Community 39"
Cohesion: 0.06
Nodes (24): @nestjs/testing, RecommendationEngineService, Injectable, RecommendationsController, Body, Controller, Get, Param (+16 more)

### Community 40 - "Community 40"
Cohesion: 0.07
Nodes (49): dataclasses, analyze_layout(), _analyze_layout_once(), _api_version(), _endpoint(), _escape_md_cell(), _guess_fig_label(), _is_retryable_layout_error() (+41 more)

### Community 41 - "Community 41"
Cohesion: 0.07
Nodes (51): _accept_parent(), _append_slice(), _assign_units_by_stem_keywords(), _assign_units_to_keys(), _canonical_subpart_key(), _credit_key_for_slice(), _extract_block_header(), _find_prefixed_headers_in_body() (+43 more)

### Community 42 - "Community 42"
Cohesion: 0.07
Nodes (54): build_slice_hints(), _hint_preview_line(), Cut OCR text into per-question chunks. Tagged OCR (``[TEXT]`` / ``[DIAGRAM]``):…, First meaningful line for anchors; skip lone [TEXT]/[DIAGRAM] tags., Render slicer output as anchor hints for the LLM extract prompt., slice_answer_sheet(), _q(), Tests for answer_slicer OCR-anchored slicing. (+46 more)

### Community 43 - "Community 43"
Cohesion: 0.08
Nodes (44): MathText(), AiEditModal(), AiEditModalProps, formatAiEditError(), draftQuestionCount(), draftTotalPoints(), WorksheetDetailView(), WorksheetDetailViewProps (+36 more)

### Community 44 - "Community 44"
Cohesion: 0.10
Nodes (19): CurrentPrincipal, buildAssignmentRanking(), competitionRank(), isSubmittedStatus(), RankedStudent, scorePct(), SUBMITTED_STATUSES, PrincipalContext (+11 more)

### Community 45 - "Community 45"
Cohesion: 0.06
Nodes (46): _acceptable_recovered_body(), canonicalize_strike_tags(), _close_unclosed_inline_delimiters(), _collapse_ws_for_compare(), _crop_swallowed_header(), _drop_unmatched_inline_math(), _flatten_nested_inline_math(), _has_strike_span() (+38 more)

### Community 46 - "Community 46"
Cohesion: 0.12
Nodes (41): AST, BinOp, Constant, Expression, Fraction, fractions, math, Name (+33 more)

### Community 47 - "Community 47"
Cohesion: 0.08
Nodes (37): aggregateClassWeakConcepts(), countConceptsAtRisk(), countVeryWeakConcepts(), groupConceptsByBand(), MasteryRow, overallMasteryPct(), averagePct(), buildStatusReason() (+29 more)

### Community 48 - "Community 48"
Cohesion: 0.08
Nodes (33): mergeValidationIssues(), stripLeadingQuestionNumber(), bodyDuplicatesSubparts(), bodyForSubpart(), buildMergedCaseStudy(), capByParentQuestionNumber(), caseStudyDirectiveOrEmpty(), CaseStudySubQuestion (+25 more)

### Community 49 - "Community 49"
Cohesion: 0.08
Nodes (49): cellsLookCompact(), CLASS_CODE, CLASS_CODE_RE, CLASS_HEADER_RE, CLASS_LEVEL, CLASS_SECTION_HYPHEN_RE, cleanLatexCell(), countPictographIcons() (+41 more)

### Community 50 - "Community 50"
Cohesion: 0.10
Nodes (49): copy_segment_as(), _cluster_xs(), collect_mark_values(), cross_check_marks(), extract_marks(), _has_option_label_to_the_left(), learn_marks_band(), _line_content() (+41 more)

### Community 51 - "Community 51"
Cohesion: 0.08
Nodes (45): classify(), escapeHtml(), renderBrokenMath(), renderInline(), renderMathDisplay(), renderMathToken(), renderTableHtml(), stripMathDelimiters() (+37 more)

### Community 52 - "Community 52"
Cohesion: 0.09
Nodes (39): DownloadGradingReportButton(), HomeScreen(), MeScreen(), BeforeInstallPromptEvent, isStandalone(), usePwaInstall(), install(), HubChrome() (+31 more)

### Community 53 - "Community 53"
Cohesion: 0.04
Nodes (48): @azure/communication-email, @azure/storage-blob, eslint-config-prettier, firebase-admin, google-auth-library, ioredis-mock, jest, @nestjs/cli (+40 more)

### Community 54 - "Community 54"
Cohesion: 0.10
Nodes (39): collectLiveDiagramUrls(), normalizeExtractedAnswerArtifacts(), normalizeQuestionMappingArtifacts(), completedGradingProgress(), CORRECTOR_NODE_TO_STAGE, gradingProgressFromCorrectorEvent(), GradingProgressState, initialGradingProgress() (+31 more)

### Community 55 - "Community 55"
Cohesion: 0.09
Nodes (20): CandidateMarkResult, CorrectorService, CorrectorStreamEvent, DESCRIBE_ASSIGNMENT_DIAGRAMS_JOB, DescribeAssignmentDiagramsPayload, ExtractionTelemetry, QuestionMappingItem, service() (+12 more)

### Community 57 - "Community 57"
Cohesion: 0.08
Nodes (46): annotate_or_branches(), _choice_is_only_for_a_subpart(), detect_or_branches(), _is_valid_branch(), _looks_like_mcq(), Detect CBSE internal-choice ("OR") alternatives inside one question. A true…, Lowercase (a)/(b) branches only when a printed OR sits strictly between them., Fallback for papers whose centred OR line is lost in OCR/extraction. (+38 more)

### Community 58 - "Community 58"
Cohesion: 0.07
Nodes (32): TeacherAssignmentGradingPage, ClassKpiCards(), StudentAtAGlance(), StudentRosterTable(), formatPct(), formatRelativeDate(), STATUS_LABELS, StudentStatusBadge() (+24 more)

### Community 59 - "Community 59"
Cohesion: 0.04
Nodes (45): dependencies, @anthropic-ai/sdk, applicationinsights, @azure/communication-email, @azure/storage-blob, bcrypt, bullmq, class-transformer (+37 more)

### Community 60 - "Community 60"
Cohesion: 0.12
Nodes (11): KbQuestionRepository, Injectable, kbSubjectMatchSql(), KbBrowseRankRow, KbCanonicalChapter, KbChapter, KbChapterQuestionStat, KbConceptBlueprint (+3 more)

### Community 61 - "Community 61"
Cohesion: 0.10
Nodes (42): Any, stream_solve_math_problem(), BaseModel, structured(), _ai_answer_equivalence(), AiVerification, AnswerEquivalence, Classification (+34 more)

### Community 62 - "Community 62"
Cohesion: 0.05
Nodes (43): scripts, build, cap:open, cap:sync, db:down, db:migrate, db:reset, db:seed (+35 more)

### Community 63 - "Community 63"
Cohesion: 0.10
Nodes (28): asNumber(), asObject(), asString(), asStringArray(), namedRef(), uniqueStrings(), whyUnknownForReview(), OntologyBucketUpdaterService (+20 more)

### Community 64 - "Community 64"
Cohesion: 0.08
Nodes (42): ExtractedStudentAnswer, _answer_value_key(), _clean_answer_line(), extract_mcq_choice(), _last_non_rejected_mcq_match(), normalize_extraction(), prefer_final_non_rejected_answer(), Return the last MCQ letter whose trailing context is not crossed out. (+34 more)

### Community 65 - "Community 65"
Cohesion: 0.05
Nodes (41): value, value, value, value, value, value, contentVersion, value (+33 more)

### Community 66 - "Community 66"
Cohesion: 0.13
Nodes (7): fraction.js, DeterministicCheckService, DeterministicResult, ONE, Polynomial, Injectable, ZERO

### Community 67 - "Community 67"
Cohesion: 0.05
Nodes (34): config, bcrypt, eslint, katex, @types/katex, typescript, @typescript-eslint/eslint-plugin, @typescript-eslint/parser (+26 more)

### Community 68 - "Community 68"
Cohesion: 0.08
Nodes (14): @prisma/client, OntologyPoolResolveStatus, FeedbackModule, Module, FeedbackService, Injectable, CONSOLIDATION_EPISODE_THRESHOLD, CONSOLIDATION_LOOKBACK_DAYS (+6 more)

### Community 69 - "Community 69"
Cohesion: 0.11
Nodes (37): _assign_missing_labels(), attach_diagram_parts_to_question(), attach_diagram_text_from_question(), _bodies_overlap(), collect_diagram_parts_from_subpart_markers(), collect_diagram_parts_from_text(), combine_diagram_text(), DiagramPart (+29 more)

### Community 70 - "Community 70"
Cohesion: 0.08
Nodes (35): assessmentQuestionToWorksheetQuestion(), backendMessage(), classLevels, ClassWorksheetPanel(), countOptions, createPendingDraftId(), estimateQuestionCount(), formatDifficulty() (+27 more)

### Community 71 - "Community 71"
Cohesion: 0.07
Nodes (21): class-validator, ref_node_os, ref_node_path, MathOcrResult, WORKSHEET_OCR_PROMPT, ReadResult, SaveOptions, SaveResult (+13 more)

### Community 72 - "Community 72"
Cohesion: 0.12
Nodes (17): HttpApiSourceAdapter, Injectable, JsonBulkSourceAdapter, Injectable, ClassRange, Indexed, Marker, PdfSourceAdapter (+9 more)

### Community 73 - "Community 73"
Cohesion: 0.07
Nodes (29): AnalysisBanner(), appendUniqueUploadItem(), cleanMathText(), CorrectorMode, extractErrorMessage(), FeedbackList(), fieldLabel, fileKey() (+21 more)

### Community 74 - "Community 74"
Cohesion: 0.09
Nodes (34): downloadAllStudentReports(), downloadStudentReport(), loadPdfGenerator(), triggerDownload(), formatReportDate(), formatReportTimestamp(), GREEK_REPLACEMENTS, plainReportText() (+26 more)

### Community 75 - "Community 75"
Cohesion: 0.12
Nodes (35): base64, is_low_confidence(), LayoutFigure, filter_question_figures(), is_header_logo_figure(), normalize_fig_label(), question_needs_figure(), Recover maths figures Azure DI misses (e.g. number-line graphs) and drop logos. (+27 more)

### Community 76 - "Community 76"
Cohesion: 0.11
Nodes (26): Injectable, WorkingMemoryChapterTouch, WorkingMemoryJobAService, emptyWorkingMemoryState(), templateClaim(), WORKING_MEMORY_MAX_ACTIVE_ITEMS, WORKING_MEMORY_RELEVANT_SUBMISSIONS, WORKING_MEMORY_STALE_DAYS (+18 more)

### Community 77 - "Community 77"
Cohesion: 0.10
Nodes (29): AuthBlobImage(), AuthBlobImageProps, assignmentIntro(), resolveQuestionOptions(), StudentAssignmentQuestion, StudentAssignmentQuestions(), CustomSelectQuestionCard(), formatGivenDate() (+21 more)

### Community 78 - "Community 78"
Cohesion: 0.12
Nodes (37): Match, _append_if_new_tail(), _body_after_header(), complete_truncated_subparts(), ensure_top_level_question_coverage(), _first_acceptable_body(), _header_matches_for(), _iter_top_level_headers() (+29 more)

### Community 79 - "Community 79"
Cohesion: 0.12
Nodes (30): GradeAssistStepExtract(), GradeAssistStepExtractProps, createCandidate(), GradeAssistStepMark(), GradeAssistStepMarkProps, GradeAssistStepMarks(), GradeAssistStepMarksProps, GradeAssistWizard() (+22 more)

### Community 80 - "Community 80"
Cohesion: 0.09
Nodes (34): class-transformer, PaginationDto, IsInt, IsOptional, Max, Min, Type, CreateLessonPlanDto (+26 more)

### Community 81 - "Community 81"
Cohesion: 0.05
Nodes (37): scripts, build, cognitive:replay-one, db:backfill-lessons, db:publish-physics-ontology-kb, db:rebuild-class12-mastery, db:rebuild-class12-mastery:runtime, db:seed (+29 more)

### Community 82 - "Community 82"
Cohesion: 0.09
Nodes (27): MASTERY_MODEL_VERSIONS, Difficulty, KILLER, DIFFICULTY_LABEL_KO, MIDDLE, SEMI_KILLER, UPPER_MIDDLE, BKT_BY_DIFFICULTY (+19 more)

### Community 83 - "Community 83"
Cohesion: 0.11
Nodes (14): ContentIngestController, Body, Controller, Get, Param, Patch, Post, Query (+6 more)

### Community 84 - "Community 84"
Cohesion: 0.10
Nodes (9): Get, Param, Query, StudentsController, Controller, Get, Param, Query (+1 more)

### Community 85 - "Community 85"
Cohesion: 0.19
Nodes (36): _allowed_codes(), _apply_requested_specs(), _blueprint(), _chapter_by_request(), _chapter_exam_references(), _chapter_ncert_references(), _clean_options(), _concept_name() (+28 more)

### Community 86 - "Community 86"
Cohesion: 0.12
Nodes (35): alreadyWrapped(), balanceBraces(), balanceMathDelimiters(), closeUnclosedInlineDelimiters(), DELIMITER_PATTERNS, isMostlyMathLine(), isPureMathLine(), isRhsOfAssignment() (+27 more)

### Community 87 - "Community 87"
Cohesion: 0.12
Nodes (25): buildEvidencePolarityContext(), conceptIdsForSkills(), EvidenceGraphSkill, EvidenceGraphSkillMisc, EvidenceGraphSkillStrength, EvidencePolarityContext, EvidencePolarityDecision, EvidencePolarityInput (+17 more)

### Community 88 - "Community 88"
Cohesion: 0.11
Nodes (30): build_describe_prompt(), describe_diagram_image(), describe_diagrams(), _describe_via_responses(), DiagramDescribeItemResult, DiagramDescribeRequest, DiagramDescribeRequestImage, DiagramDescribeResponse (+22 more)

### Community 89 - "Community 89"
Cohesion: 0.10
Nodes (29): AiStageNotice(), AiStageNoticeProps, appendUniqueSolveItem(), buildSolveSteps(), classLevels, cleanMathText(), extractErrorMessage(), invalidateOfflineRequests() (+21 more)

### Community 90 - "Community 90"
Cohesion: 0.11
Nodes (13): AdminCognitiveController, Body, Controller, Get, Param, Post, Query, UseGuards (+5 more)

### Community 91 - "Community 91"
Cohesion: 0.13
Nodes (10): AdminReviewController, Controller, Get, Param, Post, Res, UseGuards, UseInterceptors (+2 more)

### Community 92 - "Community 92"
Cohesion: 0.24
Nodes (33): layout_from_pages(), segment_document(), line(), _page(), _photo_pages(), _pixel_anchor(), Word + line pair matching the class-6 photo dump (960x1280 pixels)., Right-column marks '1' + next word '(A)' must not steal the x-median. (+25 more)

### Community 93 - "Community 93"
Cohesion: 0.14
Nodes (24): CustomSelectMarksStep(), SectionsStep(), kbChaptersErrorMessage(), LEVEL_OPTIONS, QuickChapterSelection, QuickTopicsState, TopicsStep(), WorksheetSectionCard() (+16 more)

### Community 94 - "Community 94"
Cohesion: 0.14
Nodes (29): RetryFn, apply_grounding_and_merge(), ensure_coverage(), grounding_score(), is_grounded(), _ngrams(), _normalize_for_grounding(), Deterministic guards for the answer-separation stage. Coverage guard: every… (+21 more)

### Community 95 - "Community 95"
Cohesion: 0.09
Nodes (26): NCERT_EXCERPTS, StepRecord, buildSteps(), stepText(), server_src_common_curriculum_concept_content_class12_ocr, server_src_common_curriculum_concept_content_class12_ocr_class12ocrbigidea, server_src_common_curriculum_concept_content_index_chapter_content, server_src_common_curriculum_concept_content_index_conceptchaptercontent (+18 more)

### Community 96 - "Community 96"
Cohesion: 0.10
Nodes (30): AI_CONFIDENCE_DIMENSIONS, BEHAVIORAL_DIMENSIONS, COGNITIVE_DIMENSIONS, EVIDENCE_FAMILIES, EVIDENCE_MODEL_VERSION, EVIDENCE_PROMPT_VERSION, EVIDENCE_SCHEMA_VERSION, EvidenceFamily (+22 more)

### Community 97 - "Community 97"
Cohesion: 0.06
Nodes (32): chapters, curriculumSource, grade, classes, CLASS_9, board, bookLabel, note (+24 more)

### Community 98 - "Community 98"
Cohesion: 0.09
Nodes (27): cleanMathText(), formatTime(), OcrResult(), OfflineMathHelperPanel(), QUERY_KEY, SolveResult(), summarizeRequest(), AssessmentDifficulty (+19 more)

### Community 99 - "Community 99"
Cohesion: 0.13
Nodes (31): Document, fitz, Image, pil, pytesseract, ChapterProblem, chunk_note_text(), clean_note_content() (+23 more)

### Community 100 - "Community 100"
Cohesion: 0.11
Nodes (31): answerCopyId(), assignmentId(), assignmentStatusForIndex(), assignmentTitle(), attemptId(), chapterCodeFromTopic(), conceptSeedsForTopic(), DemoClassSeed (+23 more)

### Community 101 - "Community 101"
Cohesion: 0.09
Nodes (27): indexRegistry(), loadChapterOntology(), loadGlobalRegistry(), loadOntologyIdMap(), loadOntologyManifest(), OntologyManifest, readJson(), validateChapterAgainstRegistry() (+19 more)

### Community 102 - "Community 102"
Cohesion: 0.12
Nodes (6): LlmProvider, Injectable, OntologyChapterResolverService, Injectable, Tier2NarrativeService, Injectable

### Community 103 - "Community 103"
Cohesion: 0.11
Nodes (10): AdminController, Controller, Get, Param, Query, UseGuards, UseInterceptors, AdminService (+2 more)

### Community 104 - "Community 104"
Cohesion: 0.11
Nodes (28): buildLearningReflection(), computeGrowthTrend(), deriveUnderstandingLevel(), GrowthKind, LearningReflectionGrowth, LearningReflectionPayload, normalizeTopic(), PriorSubmissionSnapshot (+20 more)

### Community 105 - "Community 105"
Cohesion: 0.13
Nodes (31): normalize_question_text(), prepare_question_paper_ocr_for_extraction(), strip_file_wrappers(), _inline_delimiters_balanced(), Unit tests for question text normalization., Peeling a per-chunk wrap must not steal the closer of an inner span., The corrector also emits each option double-wrapped., `\\(\\text{a}\\) }` — the label span closes before the stray brace. (+23 more)

### Community 106 - "Community 106"
Cohesion: 0.14
Nodes (24): ChapterResolveResult, ClassChapterOption, applyMasteryDelta(), BLOOM_WEIGHT, BloomLevel, clamp01(), DIFFICULTY_WEIGHT, masteryStep() (+16 more)

### Community 107 - "Community 107"
Cohesion: 0.12
Nodes (29): has_answer_sheet_ocr_tags(), has_diagram_answer(), OcrBlock, parse_answer_sheet_ocr_blocks(), Parse / render [TEXT] and [DIAGRAM] blocks in stem-grounded answer-sheet OCR., True when OCR contains a non-empty [DIAGRAM] body (valid geometry attempt)., Split OCR into ordered TEXT / DIAGRAM / raw segments. Gaps between tags become…, Reassemble OCR with original tag wrappers (raw segments unchanged). (+21 more)

### Community 108 - "Community 108"
Cohesion: 0.09
Nodes (21): connect_timeout_for_attempt(), ocr_request_timeout(), _parse_timeout_schedule(), Parse "8,14,25" into [8.0, 14.0, 25.0]; fall back to default on any bad input., attempt is 1-based; attempts beyond the schedule use the last value., _FakeResponse, test_attempt_1_uses_first_entry(), test_attempt_2_uses_second_entry() (+13 more)

### Community 109 - "Community 109"
Cohesion: 0.16
Nodes (30): _detect_offset(), _has_content(), map_questions_to_answers(), _eligible_indices(), _key_for(), _parent_key(), Find one consistent integer shift mapping unclaimed items onto questions. Only…, _item() (+22 more)

### Community 110 - "Community 110"
Cohesion: 0.14
Nodes (26): ALL_CONCEPTS_VALUE, chapterSelectLabel(), conceptOptionStillValid(), CUSTOM_SELECT_CONCEPT_FILTER_ENABLED, customSelectConceptDisabled(), customSelectTypeTabsEnabled(), isUsefulChapterPartLabel(), nextCustomSelectOnChapterChange() (+18 more)

### Community 111 - "Community 111"
Cohesion: 0.12
Nodes (28): exception_handler, fastapi_responses, langgraph_graph, RuntimeError, schemas, MathState, solve_math_problem(), chapter_test() (+20 more)

### Community 112 - "Community 112"
Cohesion: 0.13
Nodes (29): fastapi_middleware_cors, fastapi_staticfiles, _error_stream(), extract_questions(), stream_setup(), _form_field_text(), health(), homework_mark() (+21 more)

### Community 113 - "Community 113"
Cohesion: 0.27
Nodes (12): Ip, Public(), AuthController, requestContext(), Body, Controller, Get, Post (+4 more)

### Community 114 - "Community 114"
Cohesion: 0.11
Nodes (13): @anthropic-ai/sdk, AzureChatChoice, AzureChatUsage, azureEmptyContentError(), errorCodes(), errorMessage(), isLlmCallRetriable(), LLM_FETCH_TIMEOUT_MS (+5 more)

### Community 115 - "Community 115"
Cohesion: 0.11
Nodes (22): ConceptualWeakness, asMarkingObject(), CachedHinglish, chunkArray(), classifyHinglishError(), GradeRow, hashEnglishFeedback(), HINGLISH_REWRITE_BATCH_SIZE (+14 more)

### Community 116 - "Community 116"
Cohesion: 0.13
Nodes (10): ConsolidationJobAService, Injectable, ConsolidationJobBService, Injectable, ConsolidationSchedulerService, Cron, Injectable, buildPatternKey() (+2 more)

### Community 117 - "Community 117"
Cohesion: 0.15
Nodes (26): canConnect(), DATA_DIR, ensureConfigFile(), ensureRoleAndDatabase(), execSql(), fs, getPgTools(), initCluster() (+18 more)

### Community 118 - "Community 118"
Cohesion: 0.10
Nodes (19): clampConfidence(), clampSelfConfidenceScore(), confidenceFromSelfConfidenceScore(), normalizeConfidencePair(), selfConfidenceScoreFromConfidence(), DiagnosticController, Body, Controller (+11 more)

### Community 119 - "Community 119"
Cohesion: 0.14
Nodes (27): DISPLAY_ENV_BEGIN_RE, DISPLAY_ENV_RE, findRenderProblem(), GatedKbQuestion, GatedQuestionLatex, gateKbQuestionRow(), gateQuestionLatex(), hasTableMarkup() (+19 more)

### Community 120 - "Community 120"
Cohesion: 0.07
Nodes (28): dependencies, axios, bcrypt, @capacitor/android, @capacitor/app, @capacitor/cli, @capacitor/core, @capacitor/push-notifications (+20 more)

### Community 121 - "Community 121"
Cohesion: 0.20
Nodes (27): ArrayMinSize, ArrayUnique, CreateWorksheetDto, CustomSelectMarksByTypeDto, CustomSelectWorksheetDto, GenerateWorksheetDto, QuickChapterSelectionDto, QuickGenerateSectionDto (+19 more)

### Community 122 - "Community 122"
Cohesion: 0.07
Nodes (28): type, value, type, value, type, value, type, value (+20 more)

### Community 123 - "Community 123"
Cohesion: 0.16
Nodes (26): ref_child_process, buildReportMd(), buildStepOutputsMd(), clipText(), DEFAULT_STUDENT_EMAILS, durationMs(), ensureDir(), exportLiveArtifacts() (+18 more)

### Community 124 - "Community 124"
Cohesion: 0.13
Nodes (11): AssignmentGradingProcessor, Processor, AssignmentGradingQueueService, Injectable, InjectQueue, Optional, AssignmentGradingService, guessImageMime() (+3 more)

### Community 126 - "Community 126"
Cohesion: 0.15
Nodes (24): CASE_STUDY_MAX_SUBPARTS, CaseStudySubPart, hasCaseStudySubQuestions(), normalizeCaseStudyBody(), normalizeCaseStudyLabel(), parseCaseStudySubQuestions(), ROMAN, subPartIndexLabel() (+16 more)

### Community 127 - "Community 127"
Cohesion: 0.12
Nodes (6): KbDbProvider, Injectable, KbQuickCanonicalRepository, Injectable, KbChapterSelection, assertLocalDumpAllowed()

### Community 128 - "Community 128"
Cohesion: 0.15
Nodes (19): CorrectorMathMode, CorrectorMathText(), RENDER_OPTIONS, useCorrectorMathRender(), STATUS_CLASS, STATUS_LABEL, StepwiseMarkingPanel(), TeacherGradingOverview() (+11 more)

### Community 129 - "Community 129"
Cohesion: 0.21
Nodes (23): asyncpg, build_scheme_content(), _connect_db(), _database_target(), _ensure_schema(), load_seed_chunks(), load_seed_marking_schemes(), _normalize_chunk() (+15 more)

### Community 130 - "Community 130"
Cohesion: 0.08
Nodes (25): devDependencies, eslint, eslint-config-prettier, jest, @nestjs/cli, @nestjs/schematics, @nestjs/testing, prettier (+17 more)

### Community 132 - "Community 132"
Cohesion: 0.12
Nodes (13): GradeAssistController, Body, Controller, Get, Param, Post, Res, UploadedFile (+5 more)

### Community 133 - "Community 133"
Cohesion: 0.13
Nodes (21): KbFigureSource, kbFiguresToWorksheetMeta(), KbFigureWorksheetMeta, ParsedKbDiagram, parseKbDiagramsJson(), trimUrl(), uniqueUrls(), WorksheetDiagramMeta (+13 more)

### Community 134 - "Community 134"
Cohesion: 0.14
Nodes (20): dict, _is_connection_error(), _is_rate_limit_error(), BaseException, _rate_limit_delay(), Prefer Azure/OpenAI Retry-After when present; else parse the message., True for transport-level failures (connection never established / dropped)., _retry_after_seconds() (+12 more)

### Community 135 - "Community 135"
Cohesion: 0.14
Nodes (22): ref_node_net, canQueryDatabase(), clearStaleDevPorts(), databaseConfig, ensureDatabase(), fs, killTree(), listeningPid() (+14 more)

### Community 136 - "Community 136"
Cohesion: 0.14
Nodes (23): MmdProblem, DEFAULT_OCR_DIR, GradeFile, gradesToLoad(), LessonRow, NCERT_MMD_SOURCE_PREFIX, SeedTask, buildProblemPool() (+15 more)

### Community 137 - "Community 137"
Cohesion: 0.18
Nodes (3): OntologyTaggerService, llmTagger(), Injectable

### Community 138 - "Community 138"
Cohesion: 0.11
Nodes (10): Post, Injectable, WeeklyReportService, Body, Controller, Get, Param, Post (+2 more)

### Community 139 - "Community 139"
Cohesion: 0.14
Nodes (21): baseUrl, buildPowerShellAutocannonCommand(), connections, durationSec, ensureReachable(), formatNumber(), { join }, jsonRequest() (+13 more)

### Community 140 - "Community 140"
Cohesion: 0.16
Nodes (19): GRADE_LABEL_EN, GRADE_LEVELS, GradeLevel, UnitName, RegisterRole, STUDY_GOALS, StudyGoal, USER_ROLES (+11 more)

### Community 141 - "Community 141"
Cohesion: 0.13
Nodes (11): CurriculumController, Controller, Get, Query, UseGuards, CurriculumRepository, Injectable, CurriculumService (+3 more)

### Community 142 - "Community 142"
Cohesion: 0.13
Nodes (9): FeedbackController, Body, Controller, Get, Param, Post, UseGuards, TeacherOverrideService (+1 more)

### Community 143 - "Community 143"
Cohesion: 0.13
Nodes (10): PrivacyController, Controller, Delete, Get, Param, Post, Req, UseGuards (+2 more)

### Community 144 - "Community 144"
Cohesion: 0.09
Nodes (21): compilerOptions, allowImportingTsExtensions, baseUrl, isolatedModules, jsx, lib, module, moduleResolution (+13 more)

### Community 145 - "Community 145"
Cohesion: 0.13
Nodes (13): Catch, applicationinsights, helmet, prom-client, rxjs, @sentry/node, HttpExceptionFilter, LoggingInterceptor (+5 more)

### Community 146 - "Community 146"
Cohesion: 0.10
Nodes (17): ref_node_fs, pdf-parse, fs, path, ROOT, rootRxjsPkg, serverRxjsDir, serverRxjsPkg (+9 more)

### Community 147 - "Community 147"
Cohesion: 0.13
Nodes (19): main(), prisma, upsertUnits(), seedConceptLessons(), DifficultyValue, prisma, ChoiceSpec, ProblemStepsSpec (+11 more)

### Community 148 - "Community 148"
Cohesion: 0.16
Nodes (17): __getattr__(), _math_pack(), PromptPack, prompts_for(), Select Maths vs Physics prompt strings. Pipeline code stays subject-blind., Physics prompt pack. Same JSON / [FIG] / OR / case-study contract as Maths., corrector_subject(), normalize_subject() (+9 more)

### Community 149 - "Community 149"
Cohesion: 0.20
Nodes (19): Enum, pydantic, AssessmentContext, ConceptEvidence, EventType, EvidenceSignal, BaseModel, StudentMemoryProfile (+11 more)

### Community 150 - "Community 150"
Cohesion: 0.12
Nodes (19): chapterSlotKey(), clearCanonicalProblems(), ConceptsFile, CURRENT_CHAPTER_CODE_BY_SLOT, CurriculumFile, DATA_DIR, Difficulty, GradeLevel (+11 more)

### Community 151 - "Community 151"
Cohesion: 0.16
Nodes (20): fs, buildProblemPool(), countNcertPracticeSeedTargets(), CURRENT_CHAPTER_CODE_BY_SLOT, dedupeLessons(), DEFAULT_GRADE9_MMD_DIR, DEFAULT_MMD_DIR, GRADES (+12 more)

### Community 152 - "Community 152"
Cohesion: 0.14
Nodes (10): DoubtsController, Body, Controller, Get, Param, Patch, Post, UseGuards (+2 more)

### Community 153 - "Community 153"
Cohesion: 0.24
Nodes (9): MathHelperController, Body, Controller, Post, Res, UploadedFiles, UseGuards, UseInterceptors (+1 more)

### Community 154 - "Community 154"
Cohesion: 0.24
Nodes (18): bind_figures(), _contains(), figure_center(), Bind Azure figures to segments by polygon containment (layout-v2)., Map printed question number → figures whose center sits in that segment.…, Re-crop a bound figure from our raster, clipped to the segment x-range., recrop_bound_figure(), unbound_figures() (+10 more)

### Community 155 - "Community 155"
Cohesion: 0.16
Nodes (13): Report, isMcqReportItem(), modelSolutionBody(), ModelSolutionSection(), Report, ReportItem, ResultCard(), SEVERITY_CLASS (+5 more)

### Community 156 - "Community 156"
Cohesion: 0.20
Nodes (14): assertSubjectForGrade(), CANONICAL_SUBJECTS, canonicalSubject, correctorSubject, gradeNumberFromLevel(), isSubjectAllowedForGrade(), KB_SUBJECTS, kbSubject() (+6 more)

### Community 157 - "Community 157"
Cohesion: 0.11
Nodes (18): variables, aoaiName, appInsightsName, backendAppName, backendLlmEnv, containerEnvName, correctorAppName, dbName (+10 more)

### Community 158 - "Community 158"
Cohesion: 0.29
Nodes (17): langchain_openai, openai, _azure_api_key(), _azure_endpoint(), _azure_host(), _chat_model_kwargs(), _clean_env(), embed_text() (+9 more)

### Community 159 - "Community 159"
Cohesion: 0.24
Nodes (17): attemptId(), classSeedIdFromJoinCode(), clearDevStudentData(), ENROLLED_CLASS_CODES, ensureDevStudent(), isoWeek(), main(), prisma (+9 more)

### Community 161 - "Community 161"
Cohesion: 0.15
Nodes (8): Axes(), COLORS, fmtCoef(), FunctionLine(), Parabola(), rangeTicks(), signCoef(), VisualData

### Community 162 - "Community 162"
Cohesion: 0.18
Nodes (14): BaseHTTPMiddleware, MonkeyPatch, Response, secrets, BasicAuthMiddleware, _credentials_valid(), Request, _unauthorized() (+6 more)

### Community 163 - "Community 163"
Cohesion: 0.16
Nodes (9): Headers, HttpCode, AnalyticsController, Body, Controller, Post, UseGuards, AnalyticsInterceptor (+1 more)

### Community 164 - "Community 164"
Cohesion: 0.12
Nodes (13): chapter, conceptRelations, concepts, __dirname, formulas, misc(), misconceptionRows, misconceptions (+5 more)

### Community 166 - "Community 166"
Cohesion: 0.14
Nodes (6): ActivityController, Controller, Get, Query, UseGuards, Get

### Community 167 - "Community 167"
Cohesion: 0.19
Nodes (10): CORRECT_PRINT_RUBRIC, CORRECT_PRINT_TOKEN, isCorrectPrintInstruction(), resolveAiEditInstruction(), current, makeService(), Injectable, WorksheetAiEditQuestion (+2 more)

### Community 168 - "Community 168"
Cohesion: 0.16
Nodes (9): Controller, Post, Req, UploadedFile, UseGuards, UseInterceptors, UploadsController, Injectable (+1 more)

### Community 169 - "Community 169"
Cohesion: 0.18
Nodes (14): ref_dotenv, loadDotenv(), CHAPTERS_DIR, csvJoin(), __dirname, listChapterFiles(), loadDotenv(), main() (+6 more)

### Community 170 - "Community 170"
Cohesion: 0.12
Nodes (16): defaultValue, type, parameters, metadata, type, defaultValue, metadata, type (+8 more)

### Community 171 - "Community 171"
Cohesion: 0.12
Nodes (16): metadata, defaultValue, metadata, type, metadata, type, defaultValue, metadata (+8 more)

### Community 172 - "Community 172"
Cohesion: 0.16
Nodes (13): APPLY, main(), prisma, server_src_common_curriculum_concept_content_class12_ocr_buildclass12ocrsteps, server_src_common_curriculum_concept_content_class12_ocr_getclass12ocrnote, Class12MasteryRebuildResult, inspectClass12Mastery(), InspectionResult (+5 more)

### Community 173 - "Community 173"
Cohesion: 0.12
Nodes (15): description, paths, chaptersGlob, globalRegistry, schemaVersion, storageRules, chapterExtraction, concepts (+7 more)

### Community 174 - "Community 174"
Cohesion: 0.12
Nodes (15): PHYSICS_ONTOLOGY_SCHEMA_VERSION, PhysicsChapterOntology, PhysicsConcept, PhysicsConceptRelation, PhysicsEntityStatus, PhysicsFormula, PhysicsMisconception, PhysicsRelationType (+7 more)

### Community 175 - "Community 175"
Cohesion: 0.21
Nodes (12): ExtractedAnswerArtifact, ExtractionTelemetryArtifact, GradingArtifacts, MarkingPromptArtifact, mergeGradingArtifacts(), parseExtractedAnswers(), parseExtractionTelemetry(), parseGradingArtifacts() (+4 more)

### Community 177 - "Community 177"
Cohesion: 0.18
Nodes (8): OnboardingController, Controller, Get, UseGuards, OnboardingModule, Module, OnboardingService, Injectable

### Community 178 - "Community 178"
Cohesion: 0.12
Nodes (15): compilerOptions, declaration, emitDecoratorMetadata, esModuleInterop, experimentalDecorators, lib, module, outDir (+7 more)

### Community 179 - "Community 179"
Cohesion: 0.29
Nodes (14): extractPreparedMathSegments(), normalizeMathDelimiters(), repairInvalidLatexCommands(), repairMathSegmentTrailingBackslashes(), repairMcqOptionsLine(), repairStrayTextBraces(), repairTrailingDelimiters(), splitMathSegments() (+6 more)

### Community 180 - "Community 180"
Cohesion: 0.16
Nodes (13): @langchain/anthropic, @langchain/core, @langchain/openai, ref_zod, AdaptivePlanInput, AdaptivePlanSchema, LANG_INSTRUCTION, PlanTaskSchema (+5 more)

### Community 181 - "Community 181"
Cohesion: 0.21
Nodes (14): pg, CHAPTERS_DIR, createPool(), csvJoin(), __dirname, jsonValue(), listChapterFiles(), main() (+6 more)

### Community 182 - "Community 182"
Cohesion: 0.19
Nodes (13): assignPublicIds(), BLOOM_BY_DIFFICULTY, csvEscape(), __dirname, ensureDir(), main(), NEO, nextId() (+5 more)

### Community 183 - "Community 183"
Cohesion: 0.20
Nodes (6): HINGLISH_UNAVAILABLE_WARNING, HINGLISH_WEAKNESSES, makeMultiReport(), makeReport(), SarvamChatClient, Injectable

### Community 184 - "Community 184"
Cohesion: 0.24
Nodes (14): AddCustomQuestionDto, ChapterTestDto, difficultyTags, EditAssessmentQuestionDto, questionTypes, IsIn, IsInt, IsObject (+6 more)

### Community 185 - "Community 185"
Cohesion: 0.25
Nodes (11): CASE_STUDY_MAX_SUBPARTS, CaseStudySubPart, normalizeCaseStudyBody(), normalizeCaseStudyLabel(), parseCaseStudySubQuestions(), ROMAN, subPartIndexLabel(), QuickCaseStudyPersist (+3 more)

### Community 186 - "Community 186"
Cohesion: 0.16
Nodes (11): buildRevisitCandidates(), ConceptDrillPayload, ErrorPatternDrillPayload, PostHomeworkRecommendation, PostHomeworkRecommendationConfidence, PostHomeworkRecommendationInput, PostHomeworkRecommendationService, PostHomeworkRecommendationType (+3 more)

### Community 187 - "Community 187"
Cohesion: 0.33
Nodes (14): _adjudicate_student_work(), evaluate_student_work(), _fallback_final_answer_marking(), _finalize_marking_data(), _float_or_zero(), _has_conceptual_error(), _has_working_evidence(), MarkingAdjudication (+6 more)

### Community 188 - "Community 188"
Cohesion: 0.31
Nodes (11): OrChoiceBlock(), appendMissing(), buildOrChoiceDisplay(), formatBranch(), leftoverAfter(), normalizeBranchLabel(), normalizeExtract(), OrChoiceBranch (+3 more)

### Community 189 - "Community 189"
Cohesion: 0.21
Nodes (9): lineHasMathDelimiters(), prepareMathText(), unwrapNestedMathWrappers(), unwrapNestedMathWrappersOnce(), assertCorrectorPathRenders(), takeDelimited(), ref_katex, ref_node_assert (+1 more)

### Community 190 - "Community 190"
Cohesion: 0.20
Nodes (13): Category, LessonRef, NCERT_MMD_SOURCE_PREFIX, NcertMmdUpsertResult, ProcSpec, ANSWER_SPEC, categoryFor(), createNcertMmdProblem() (+5 more)

### Community 191 - "Community 191"
Cohesion: 0.23
Nodes (13): appendOntologyGapsCsv(), classLevelFromGrade(), csvEscape(), ensureOntologyCatalog(), listCandidates(), loadSubmission(), main(), MarkingShape (+5 more)

### Community 193 - "Community 193"
Cohesion: 0.26
Nodes (3): emptyPool(), OntologyCatalogService, Injectable

### Community 194 - "Community 194"
Cohesion: 0.19
Nodes (8): IsArray, IsObject, IsOptional, IsString, UpdateOnboardingSessionDto, Body, Patch, Post

### Community 195 - "Community 195"
Cohesion: 0.15
Nodes (13): devDependencies, eslint, eslint-plugin-react-hooks, @playwright/test, @types/katex, @types/react, @types/react-dom, typescript (+5 more)

### Community 196 - "Community 196"
Cohesion: 0.29
Nodes (12): llm, _collapse_exact_repeated_halves(), _compact(), _dedupe_repeated_text(), extract_wrong_note_pairs(), extract_wrong_note_parts(), _looks_like_student_work(), _normalize_extraction_item() (+4 more)

### Community 197 - "Community 197"
Cohesion: 0.18
Nodes (12): exists(), fs, GENERATED, mtime(), path, PRISMA_BIN, result, ROOT (+4 more)

### Community 198 - "Community 198"
Cohesion: 0.21
Nodes (6): prisma, backfillProblemLessons(), main(), prisma, PracticeProblemsBootstrap, Injectable

### Community 199 - "Community 199"
Cohesion: 0.28
Nodes (6): looksLikePhone(), maskPhone(), normalizeIndiaPhone(), phoneToMsg91Mobile(), SmsService, Injectable

### Community 200 - "Community 200"
Cohesion: 0.27
Nodes (11): QuestionSolution, buildGradingSummary(), buildRichStudentReportFromGrades(), compareGradeDisplayOrder(), compareQuestionNumbers(), GradingSummary, letterBand(), MarkingStepResult (+3 more)

### Community 201 - "Community 201"
Cohesion: 0.17
Nodes (12): scripts, build, cap:add:android, cap:open, cap:sync, dev, e2e, e2e:install (+4 more)

### Community 202 - "Community 202"
Cohesion: 0.33
Nodes (10): assertSubjectForGrade(), CANONICAL_SUBJECTS, canonicalSubject, gradeNumberFromLevel(), isSubjectAllowedForGrade(), KB_SUBJECTS, kbSubject(), normalizeSubject() (+2 more)

### Community 203 - "Community 203"
Cohesion: 0.17
Nodes (11): description, @nestjs/platform-express, license, name, overrides, rxjs, private, version (+3 more)

### Community 204 - "Community 204"
Cohesion: 0.21
Nodes (11): ref_path, captureRole(), { chromium }, fs, login(), OUT, path, shot() (+3 more)

### Community 205 - "Community 205"
Cohesion: 0.21
Nodes (11): ANSWER_SPEC, Category, categoryFor(), difficultyFor(), main(), pickConceptDistractors(), prisma, PROBLEMS_PATH (+3 more)

### Community 206 - "Community 206"
Cohesion: 0.35
Nodes (11): authHeaders(), findPublishedAssignment(), login(), main(), parseArgs(), REPO_ROOT, resolvePdfDir(), studentEmail() (+3 more)

### Community 207 - "Community 207"
Cohesion: 0.23
Nodes (12): ontologyStatus, ontologyStatus, ontologyStatus, chapters, grade, ontologyStatus, CLASS_6, completedAt (+4 more)

### Community 209 - "Community 209"
Cohesion: 0.27
Nodes (6): buildNcertAttribution(), isAcceptableAttribution(), ParsedSourceLabel, parseSourceLabel(), DraftPublisher, Injectable

### Community 210 - "Community 210"
Cohesion: 0.21
Nodes (6): MemoryController, Controller, Get, Param, Query, UseGuards

### Community 211 - "Community 211"
Cohesion: 0.38
Nodes (8): GoogleContinue(), getGoogleButtonWidth(), GOOGLE_BUTTON_MAX_WIDTH, observeGoogleButtonResize(), getStaticGoogleClientId(), resolvedGoogleClientId, resolveGoogleClientId(), sanitizeGoogleClientId()

### Community 212 - "Community 212"
Cohesion: 0.38
Nodes (8): buildHeaders(), deviceId(), readNdjsonStream(), readResponseError(), uploadAndExtractWorksheet(), WorksheetExtractStreamEvent, formatWorksheetApiError(), WORKSHEET_API_UNREACHABLE_MESSAGE

### Community 213 - "Community 213"
Cohesion: 0.36
Nodes (10): datetime, record_learning(), retrieve_student_profile(), _empty_store(), get_student_profile(), _now(), Any, _read_store() (+2 more)

### Community 214 - "Community 214"
Cohesion: 0.18
Nodes (7): ref_bcrypt, bcrypt, ADMINS, prisma, { PrismaClient }, ADMINS, prisma

### Community 215 - "Community 215"
Cohesion: 0.29
Nodes (10): adopt(), fulfilled(), buildSteps(), seedConceptLessons(), stepText(), rejected(), step(), verb() (+2 more)

### Community 216 - "Community 216"
Cohesion: 0.35
Nodes (9): allMathSpansPreserved(), closerFor(), compactIndexMap(), extractMathSpans(), findLooseRange(), mathSpanInner(), openerAt(), OPENERS (+1 more)

### Community 217 - "Community 217"
Cohesion: 0.24
Nodes (5): CognitiveController, Controller, Get, Param, UseGuards

### Community 218 - "Community 218"
Cohesion: 0.31
Nodes (3): classNumberFromGradeLevel(), HomeworkCaptureService, Injectable

### Community 219 - "Community 219"
Cohesion: 0.20
Nodes (9): globalHeaders, Cache-Control, mimeTypes, .json, navigationFallback, exclude, rewrite, routes (+1 more)

### Community 220 - "Community 220"
Cohesion: 0.36
Nodes (9): fastapi, _azure_deployment(), _azure_endpoint(), extract_math_ocr(), _output_text(), _parse_json(), _prompt(), Any (+1 more)

### Community 221 - "Community 221"
Cohesion: 0.22
Nodes (7): app, path, ROOT, run(), SERVER_DIR, shouldUseShell(), { spawn, spawnSync }

### Community 222 - "Community 222"
Cohesion: 0.20
Nodes (10): consolidation, idMap, learningOutcomes, neo4jScaffold, path, phase, postgresSchema, seeds (+2 more)

### Community 224 - "Community 224"
Cohesion: 0.29
Nodes (4): AssignmentGradingRecoveryService, recoveryConcurrency(), Injectable, readGradingRecoveryAttempts()

### Community 225 - "Community 225"
Cohesion: 0.24
Nodes (8): buildHomeworkStructuredAnswers(), ExtractItemLike, HOMEWORK_UI_ANSWERS_SCHEMA, HomeworkStructuredAnswers, HomeworkUiMcqAnswer, normalizeSelectedKey(), parseMcqAnswersRaw(), WorksheetQuestionForMcqValidation

### Community 226 - "Community 226"
Cohesion: 0.20
Nodes (7): PushController, Body, Controller, Delete, Param, Post, UseGuards

### Community 227 - "Community 227"
Cohesion: 0.36
Nodes (7): formatWorksheetMeta(), isPublishedWorksheet(), WorksheetLibraryPanel(), WorksheetList(), WorksheetDraft, ChapterSelectionLike, resolveWorksheetDisplayTitle()

### Community 228 - "Community 228"
Cohesion: 0.22
Nodes (8): contentVersion, name, templateHash, version, metadata, _generator, resources, $schema

### Community 229 - "Community 229"
Cohesion: 0.31
Nodes (8): ref_node_url, __dirname, main(), num(), parseCsv(), prisma, readCsv(), SEEDS

### Community 230 - "Community 230"
Cohesion: 0.36
Nodes (8): ANSWER_SPEC, categoryFor(), createNcertMmdProblem(), difficultyFor(), pickConceptDistractors(), PROCESS_BY_CAT, seededShuffle(), sourceKeyFor()

### Community 231 - "Community 231"
Cohesion: 0.47
Nodes (8): authHeaders(), login(), main(), parseArgs(), publishWorksheet(), startMonitor(), submitStudentAnswer(), uploadAndExtractWorksheet()

### Community 232 - "Community 232"
Cohesion: 0.31
Nodes (8): cleanText(), Exercise, extractFromBlock(), INDEX_PATH, loadPage(), main(), OUT_PATH, PAGES_DIR

### Community 233 - "Community 233"
Cohesion: 0.22
Nodes (9): chapters, deferredFromSources, grade, chapters, deferredFromSources, grade, classes, CLASS_10 (+1 more)

### Community 234 - "Community 234"
Cohesion: 0.22
Nodes (9): chapters, curriculumSource, deferredFromSources, grade, CLASS_9, academicYear, board, bookLabel (+1 more)

### Community 235 - "Community 235"
Cohesion: 0.22
Nodes (9): ontologyStatus, from, split, to, bookChapterCount, curriculumBook, ingestedOntologyChapters, lastAlignedAt (+1 more)

### Community 236 - "Community 236"
Cohesion: 0.36
Nodes (6): decodeActClaim(), ImpersonationBlockGuard, impersonatorIdFrom(), isBlockedWhileImpersonating(), requestPath(), Injectable

### Community 237 - "Community 237"
Cohesion: 0.22
Nodes (4): AssessmentGeneratorResponse, AssessmentQuestionPayload, difficultyFromLevel(), LETTERS

### Community 238 - "Community 238"
Cohesion: 0.22
Nodes (8): SolveMathHelperDto, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength

### Community 239 - "Community 239"
Cohesion: 0.22
Nodes (3): Delete, Param, Patch

### Community 240 - "Community 240"
Cohesion: 0.22
Nodes (8): kbQuickCanonical, kbRepo, makeDiagramService(), makeService(), quickPlanner, worksheetAiEdit, worksheetExtract, worksheetPdf

### Community 241 - "Community 241"
Cohesion: 0.36
Nodes (7): buildPdfOrderWorksheetSections(), buildWorksheetSectionsFromExtracted(), normalizeExtractType(), SECTION_CONFIG, sectionKeyForType(), summarizeExtractedSections(), WorksheetSectionMeta

### Community 242 - "Community 242"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 243 - "Community 243"
Cohesion: 0.25
Nodes (5): appPackage, ref_fs, vite, vite-plugin-pwa, @vitejs/plugin-react

### Community 244 - "Community 244"
Cohesion: 0.46
Nodes (7): functools, load_ncert_data(), Any, _read_json(), retrieve_context(), _score(), _tokens()

### Community 245 - "Community 245"
Cohesion: 0.25
Nodes (7): ref_node_child_process, args, cwd, path, root, run(), { spawn }

### Community 246 - "Community 246"
Cohesion: 0.39
Nodes (6): adopt(), fulfilled(), backfillProblemLessons(), rejected(), step(), verb()

### Community 247 - "Community 247"
Cohesion: 0.32
Nodes (7): enroll(), extraClass6Students, main(), prisma, studentSeeds, teacherSeed, upsertStudent()

### Community 248 - "Community 248"
Cohesion: 0.43
Nodes (7): adopt(), fulfilled(), deterministicShuffle(), seedSteps(), rejected(), step(), verb()

### Community 250 - "Community 250"
Cohesion: 0.43
Nodes (5): AuthThrottlerGuard, authThrottleTracker(), clientIp(), isLoginPath(), Injectable

### Community 251 - "Community 251"
Cohesion: 0.25
Nodes (6): IsObject, IsOptional, IsString, MaxLength, MinLength, TutorChatDto

### Community 253 - "Community 253"
Cohesion: 0.25
Nodes (8): CreateClassDto, IsEnum, IsNumber, IsOptional, IsString, Max, MaxLength, Min

### Community 256 - "Community 256"
Cohesion: 0.29
Nodes (7): jest, moduleFileExtensions, rootDir, testEnvironment, testRegex, transform, ^.+.(t|j)s$

### Community 257 - "Community 257"
Cohesion: 0.48
Nodes (5): adopt(), fulfilled(), rejected(), step(), verb()

### Community 258 - "Community 258"
Cohesion: 0.38
Nodes (6): main(), PRINCIPAL, prisma, studentPad(), studentSpec(), TEACHER

### Community 259 - "Community 259"
Cohesion: 0.29
Nodes (7): chapters, deferredFromSources, grade, nonChapterCsvItems, CLASS_11, examples, note

### Community 260 - "Community 260"
Cohesion: 0.29
Nodes (7): codePrefixes, chapter, concept, indicator, misconception, skill, strength

### Community 261 - "Community 261"
Cohesion: 0.29
Nodes (6): SessionContext, ASSESSMENT, DIAGNOSTIC, EXAM, PRACTICE, STUDY

### Community 264 - "Community 264"
Cohesion: 0.43
Nodes (3): FcmService, Cron, Injectable

### Community 265 - "Community 265"
Cohesion: 0.29
Nodes (6): CreateAssignmentDto, IsEnum, IsNumber, IsOptional, IsString, MaxLength

### Community 266 - "Community 266"
Cohesion: 0.40
Nodes (3): authHeader(), login(), @playwright/test

### Community 267 - "Community 267"
Cohesion: 0.33
Nodes (5): collection, compilerOptions, deleteOutDir, $schema, sourceRoot

### Community 268 - "Community 268"
Cohesion: 0.33
Nodes (4): IGNORE_TEACHER, prisma, STUDENT, TEACHER

### Community 269 - "Community 269"
Cohesion: 0.33
Nodes (4): COUNTRY_CODES, COUNTRY_CONFIG, CountryCode, CountryConfig

### Community 270 - "Community 270"
Cohesion: 0.47
Nodes (3): HealthController, Controller, Get

### Community 271 - "Community 271"
Cohesion: 0.80
Nodes (4): fail(), need_cmd(), deploy-math-helper.sh script, step()

### Community 272 - "Community 272"
Cohesion: 0.40
Nodes (5): chapters, deferredFromSources, grade, ontologyStatus, CLASS_8

### Community 273 - "Community 273"
Cohesion: 0.50
Nodes (3): calcGrade(), CUTS, pointsToNextGrade()

### Community 274 - "Community 274"
Cohesion: 0.40
Nodes (5): RegisterDeviceDto, IsIn, IsOptional, IsString, MinLength

### Community 275 - "Community 275"
Cohesion: 0.40
Nodes (5): CreateAnnouncementDto, IsBoolean, IsOptional, IsString, MaxLength

### Community 276 - "Community 276"
Cohesion: 0.40
Nodes (4): GradeSubmissionDto, IsNumber, IsOptional, IsString

### Community 277 - "Community 277"
Cohesion: 0.50
Nodes (3): AddStudentDto, IsOptional, IsString

### Community 278 - "Community 278"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, anthropicApiKey

### Community 279 - "Community 279"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, aoaiLocation

### Community 280 - "Community 280"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, bootstrapMode

### Community 281 - "Community 281"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, containerCpu

### Community 282 - "Community 282"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, containerImageTag

### Community 283 - "Community 283"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, containerMemory

### Community 284 - "Community 284"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, location

### Community 285 - "Community 285"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, logAnalyticsDailyQuotaGb

### Community 286 - "Community 286"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, mathHelperBootstrap

### Community 287 - "Community 287"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, minReplicas

### Community 288 - "Community 288"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, namePrefix

### Community 289 - "Community 289"
Cohesion: 0.50
Nodes (4): defaultValue, metadata, type, openaiApiKey

### Community 290 - "Community 290"
Cohesion: 0.50
Nodes (4): provisionAzureOpenAi, defaultValue, metadata, type

### Community 291 - "Community 291"
Cohesion: 0.50
Nodes (4): devDependencies, concurrently, cross-env, @nestjs/platform-express

### Community 292 - "Community 292"
Cohesion: 0.50
Nodes (3): ./tsconfig.json, exclude, extends

### Community 293 - "Community 293"
Cohesion: 0.83
Nodes (3): fail(), verify-math-helper.sh script, step()

### Community 297 - "Community 297"
Cohesion: 0.50
Nodes (4): IsOptional, IsString, MaxLength, WorksheetAiEditDto

### Community 299 - "Community 299"
Cohesion: 0.67
Nodes (3): engines, node, npm

## Knowledge Gaps
- **1398 isolated node(s):** `config`, `name`, `private`, `version`, `type` (+1393 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 2591 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **34 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `@prisma/client` connect `Community 68` to `Community 257`, `Community 258`, `Community 2`, `Community 3`, `Community 4`, `Community 136`, `Community 11`, `Community 268`, `Community 12`, `Community 147`, `Community 150`, `Community 24`, `Community 26`, `Community 27`, `Community 28`, `Community 159`, `Community 31`, `Community 34`, `Community 36`, `Community 39`, `Community 169`, `Community 172`, `Community 44`, `Community 47`, `Community 177`, `Community 53`, `Community 54`, `Community 190`, `Community 191`, `Community 63`, `Community 198`, `Community 71`, `Community 72`, `Community 76`, `Community 205`, `Community 80`, `Community 214`, `Community 87`, `Community 90`, `Community 95`, `Community 96`, `Community 100`, `Community 229`, `Community 237`, `Community 115`, `Community 116`, `Community 247`, `Community 121`, `Community 123`?**
  _High betweenness centrality (0.234) - this node is a cross-community bridge._
- **Why does `@nestjs/common` connect `Community 4` to `Community 2`, `Community 3`, `Community 11`, `Community 12`, `Community 16`, `Community 145`, `Community 24`, `Community 26`, `Community 27`, `Community 156`, `Community 28`, `Community 31`, `Community 34`, `Community 36`, `Community 294`, `Community 39`, `Community 167`, `Community 47`, `Community 48`, `Community 177`, `Community 53`, `Community 54`, `Community 55`, `Community 186`, `Community 60`, `Community 63`, `Community 66`, `Community 68`, `Community 71`, `Community 72`, `Community 76`, `Community 82`, `Community 87`, `Community 95`, `Community 106`, `Community 236`, `Community 240`, `Community 114`, `Community 115`, `Community 250`?**
  _High betweenness centrality (0.154) - this node is a cross-community bridge._
- **Why does `CurrentUser` connect `Community 14` to `Community 2`, `Community 4`, `Community 5`, `Community 132`, `Community 263`, `Community 138`, `Community 11`, `Community 12`, `Community 141`, `Community 142`, `Community 143`, `Community 152`, `Community 153`, `Community 24`, `Community 163`, `Community 166`, `Community 295`, `Community 296`, `Community 39`, `Community 38`, `Community 177`, `Community 194`, `Community 68`, `Community 71`, `Community 210`, `Community 84`, `Community 217`, `Community 91`, `Community 226`, `Community 239`, `Community 118`, `Community 125`?**
  _High betweenness centrality (0.084) - this node is a cross-community bridge._
- **What connects `config`, `name`, `private` to the rest of the system?**
  _1398 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.020177383592017737 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.03514150943396226 - nodes in this community are weakly interconnected._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.02856298630946518 - nodes in this community are weakly interconnected._