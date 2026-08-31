from __future__ import annotations

from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


# --- OCR ---


class OcrFileResult(BaseModel):
    text: str
    latex: str
    confidence: Optional[float] = None


class OcrResult(BaseModel):
    text: str
    latex: str
    confidence: Optional[float] = None
    source: Literal["azure-openai", "mathpix"] = "azure-openai"
    fileIndex: int
    fileName: str


class OcrAggregate(BaseModel):
    text: str
    latex: str = ""
    rawText: str = ""
    confidence: Optional[float] = None


# --- Questions & Answers ---


class SolutionStep(BaseModel):
    id: str
    text: str


class QuestionSolution(BaseModel):
    """AI- or teacher-provided model solution for one question."""

    steps: list[SolutionStep] = Field(default_factory=list)
    # Continuous textbook-style write-up (solver). Legacy rows may omit this
    # and only have steps[]; the student UI joins steps in that case.
    solution: Optional[str] = None
    finalAnswer: Optional[str] = None
    keyIdea: Optional[str] = None


class SolverOutput(BaseModel):
    """Structured LLM output for the homework solver (no numbered steps)."""

    solution: str = ""
    finalAnswer: Optional[str] = None
    keyIdea: Optional[str] = None


class ModelSolution(QuestionSolution):
    questionNumber: str


class SolveResult(BaseModel):
    items: list[ModelSolution]


class QuestionDiagram(BaseModel):
    """One figure attached to a question (e.g. sub-part (i) / (ii))."""

    label: Optional[str] = None
    diagramText: str = ""
    diagramSvg: Optional[str] = None
    diagramImageUrl: Optional[str] = None
    diagramVerifyStatus: Literal["matched", "failed", "skipped"] = "skipped"
    assetId: Optional[str] = None
    lowConfidence: bool = False
    imageBase64: Optional[str] = None
    mimeType: Optional[str] = None


class QuestionReferenceImage(BaseModel):
    """Teacher-attached diagram image used as marking reference."""

    mimeType: str
    dataBase64: str
    label: Optional[str] = None


class PageAsset(BaseModel):
    """Page-level figure/table crop for the teacher assets tray."""

    id: str
    type: Literal["figure", "table"] = "figure"
    page: int = 1
    confidence: float = 1.0
    lowConfidence: bool = False
    figLabel: Optional[str] = None
    caption: Optional[str] = None
    mimeType: str = "image/png"
    imageBase64: Optional[str] = None
    bbox: Optional[list[float]] = None


class OrBranch(BaseModel):
    """One alternative of a CBSE internal-choice ("OR") question."""

    label: str  # "A" | "B"
    text: str
    subParts: list[str] = Field(default_factory=list)


class ExtractedOption(BaseModel):
    key: str
    text: str


class ExtractedSubQuestion(BaseModel):
    body: str
    questionNumber: Optional[str] = None
    marks: Optional[int] = None


class ExtractedQuestion(BaseModel):
    questionNumber: str
    originalQuestionNumber: Optional[str] = None
    questionLabel: str
    question: str
    passage: Optional[str] = None
    confidence: float
    validationIssues: list[str] = Field(default_factory=list)
    # Internal choice: student may answer either branch; graded out of the same marks.
    orBranches: Optional[list[OrBranch]] = None
    hasInternalChoice: bool = False
    questionType: Optional[str] = None
    marks: Optional[int] = None
    options: Optional[list[ExtractedOption]] = None
    subQuestions: Optional[list[ExtractedSubQuestion]] = None
    # Structured diagram description for grading; produced at publish-time only.
    # Teacher-attached images (diagramImageUrls / referenceImages) are the preferred visual reference.
    needsDiagram: bool = False
    diagramText: Optional[str] = None
    diagramSvg: Optional[str] = None
    diagramImageUrls: list[str] = Field(default_factory=list)
    referenceImages: list[QuestionReferenceImage] = Field(default_factory=list)
    diagramVerifyStatus: Optional[Literal["matched", "failed", "skipped"]] = None
    diagrams: list[QuestionDiagram] = Field(default_factory=list)
    boundAssetIds: list[str] = Field(default_factory=list)
    # Model solution injected by the caller (Nest) for marking; never produced
    # by question extraction and excluded from extraction prompts.
    solution: Optional[QuestionSolution] = None


class QuestionExtractResult(BaseModel):
    items: list[ExtractedQuestion]


class WorkEdit(BaseModel):
    """A token-level edit between OCR and extracted student work."""

    fromToken: str
    toToken: str
    reason: str
    # True when an OCR→extract repair was accepted (handwriting / glyph fix).
    # None/omitted for fidelity reverts (extract→OCR).
    kept: Optional[bool] = None


class ExtractedStudentAnswer(BaseModel):
    questionNumber: str
    questionLabel: str
    question: Optional[str] = None
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    hasStudentWork: bool
    confidence: float
    llmStudentWork: Optional[str] = None
    # Extract→OCR reverts that preserve consistent student mistakes.
    fidelityReverts: list[WorkEdit] = Field(default_factory=list)
    # OCR glyph repairs kept from extract (inconsistent / confusable handwriting).
    ocrRepairs: list[WorkEdit] = Field(default_factory=list)


class AnswerExtractResult(BaseModel):
    items: list[ExtractedStudentAnswer]


# --- Setup ---


class QuestionMarks(BaseModel):
    questionNumber: str
    maxMarks: float


class QuestionOnlySetup(BaseModel):
    questions: list[ExtractedQuestion]
    marks: list[QuestionMarks]
    # NCERT class 1–12 from classroom gradeLevel; optional for older clients.
    classLevel: Optional[int] = None
    # Stored class subject (math/science/physics). Omitted → math prompt pack.
    subject: Optional[str] = None


class QuestionSetupResult(BaseModel):
    questions: list[ExtractedQuestion]
    questionPaperOcr: OcrAggregate
    pageAssets: list[PageAsset] = Field(default_factory=list)
    extractionPipeline: str = "layout-v1"


# --- AI Marking ---


class ConceptualWeakness(BaseModel):
    area: str
    description: str
    severity: Literal["minor", "moderate", "major"]
    evidence: str
    remediation: str


class MarkingCriterion(BaseModel):
    """One frozen mark-bearing criterion from method alignment (Phase 1)."""

    stepId: str
    order: int
    criterion: str
    maxMarks: float


class MethodAlignmentResult(BaseModel):
    """Classify student method, check reachability, build method-aligned rubric."""

    methodId: str = "unknown"
    methodLabel: str = "unknown"
    canReachCorrectAnswer: bool = False
    validityReason: str = ""
    alignedSolution: QuestionSolution = Field(default_factory=QuestionSolution)
    criteria: list[MarkingCriterion] = Field(default_factory=list)


class MarkingStepResult(BaseModel):
    stepId: str
    order: int
    criterion: str
    maxMarks: float
    awardedMarks: float
    status: Literal["AWARDED", "PARTIAL", "DEDUCTED", "NOT_ATTEMPTED"]
    evidenceQuote: str = ""
    reason: str = ""
    isSatisfied: bool = False


class EvidenceProcess(BaseModel):
    stepCount: Optional[int] = None
    missingSteps: list[str] = Field(default_factory=list)
    stepSequenceCorrect: Optional[bool] = None
    isComplete: Optional[bool] = None
    hasStudentWork: Optional[bool] = None


class EvidenceDimension(BaseModel):
    dimension: str
    value: str
    confidence: float = 0.5
    evidence: Optional[str] = None
    score: Optional[float] = None


class EvidenceMisconception(BaseModel):
    errorCode: Optional[str] = None
    area: Optional[str] = None
    description: Optional[str] = None
    severity: Optional[Literal["minor", "moderate", "major"]] = None
    evidence: Optional[str] = None


class EvidenceCognitive(BaseModel):
    bloomLevel: Optional[str] = None
    conceptualUnderstanding: Optional[str] = None
    proceduralUnderstanding: Optional[str] = None
    strategyUsed: Optional[str] = None
    errorRecovery: Optional[str] = None


class EvidencePresentation(BaseModel):
    neatnessScore: Optional[float] = None
    notationCorrect: Optional[bool] = None
    stepSeparation: Optional[str] = None
    overallPresentationScore: Optional[float] = None
    confidence: Optional[float] = None


class EvidenceConfidences(BaseModel):
    ocr: Optional[float] = None
    llm: Optional[float] = None
    overall: Optional[float] = None


class EvidenceProvenance(BaseModel):
    extractedBy: Optional[str] = "corrector"
    extractionModelVersion: Optional[str] = "universal-cognition@1"
    promptVersion: Optional[str] = "corrector-evidence@1"


class HomeworkEvidenceBlock(BaseModel):
    process: EvidenceProcess = Field(default_factory=EvidenceProcess)
    dimensions: list[EvidenceDimension] = Field(default_factory=list)
    misconceptions: list[EvidenceMisconception] = Field(default_factory=list)
    cognitive: EvidenceCognitive = Field(default_factory=EvidenceCognitive)
    presentation: EvidencePresentation = Field(default_factory=EvidencePresentation)
    confidences: EvidenceConfidences = Field(default_factory=EvidenceConfidences)
    provenance: EvidenceProvenance = Field(default_factory=EvidenceProvenance)


class AiMarkingResult(BaseModel):
    awardedMarks: float
    totalMarks: float
    finalAnswerCorrect: Optional[bool] = None
    overallFeedback: str
    markingRationale: str
    strengths: list[str] = Field(default_factory=list)
    conceptualWeaknesses: list[ConceptualWeakness] = Field(default_factory=list)
    improvementFocus: str = ""
    evidence: Optional[HomeworkEvidenceBlock] = None
    stepResults: list[MarkingStepResult] = Field(default_factory=list)
    satisfiedSteps: list[str] = Field(default_factory=list)
    missingSteps: list[str] = Field(default_factory=list)


class CombinedMarkResult(AiMarkingResult):
    """Single-pass method plan + marking (replaces separate align then mark calls)."""

    methodId: str = "unknown"
    methodLabel: str = "unknown"
    canReachCorrectAnswer: bool = False
    validityReason: str = ""
    alignedSolution: QuestionSolution = Field(default_factory=QuestionSolution)
    criteria: list[MarkingCriterion] = Field(default_factory=list)


class MatchedQuestionAnswer(BaseModel):
    index: int
    questionNumber: str
    questionLabel: str
    question: str
    passage: Optional[str] = None
    # Internal choice ("OR"): grade attempted branch(es), best score counts.
    orBranches: Optional[list[OrBranch]] = None
    hasInternalChoice: bool = False
    maxMarks: float
    # NCERT class 1–12 copied from QuestionOnlySetup.classLevel when present.
    classLevel: Optional[int] = None
    # Stored class subject (math/science/physics). Omitted → math prompt pack.
    subject: Optional[str] = None
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    hasStudentWork: bool = False
    extractionConfidence: Optional[float] = None
    ocrSliceText: Optional[str] = None
    noAttempt: bool = False
    # How the mapper paired this question to student work:
    # number | label | variant | offset | content | parent | slice | none
    matchedBy: Optional[str] = None
    solution: Optional[QuestionSolution] = None
    referenceImages: list[QuestionReferenceImage] = Field(default_factory=list)


class ExtractedSummary(BaseModel):
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    hasStudentWork: bool
    extractionConfidence: Optional[float] = None
    matchedBy: Optional[str] = None


class FinalPerQuestionResult(BaseModel):
    index: int
    questionNumber: str
    question: str
    extracted: ExtractedSummary
    marking: AiMarkingResult
    message: str = ""
    ocrSliceFallback: Optional[str] = None
    # Full rendered marking prompt for HITL review (not part of LLM output).
    renderedPrompt: Optional[str] = None


class CandidateRef(BaseModel):
    candidateId: str
    candidateName: str


class CandidateMarkResult(BaseModel):
    candidateId: str
    candidateName: str
    totalAwarded: float
    totalPossible: float
    items: list[FinalPerQuestionResult]


class BatchMarkResult(BaseModel):
    candidates: list[CandidateMarkResult]


# --- Upload ---


class UploadFileMeta(BaseModel):
    filename: str
    content_type: str
    data: bytes

    model_config = {"arbitrary_types_allowed": True}


# --- Stream events ---


class StageEvent(BaseModel):
    type: Literal["stage"] = "stage"
    node: str
    stage: str


class HeartbeatEvent(BaseModel):
    type: Literal["heartbeat"] = "heartbeat"
    stage: str
    node: Optional[str] = None


class HomeworkOcrResultPayload(BaseModel):
    text: str
    latex: str = ""
    rawText: str = ""
    stems: list[dict[str, Any]] = []


class OcrResultEvent(BaseModel):
    type: Literal["ocr_result"] = "ocr_result"
    data: HomeworkOcrResultPayload


class QuestionSetupResultEvent(BaseModel):
    type: Literal["question_setup_result"] = "question_setup_result"
    data: QuestionSetupResult


class ItemResultEvent(BaseModel):
    type: Literal["item_result"] = "item_result"
    data: FinalPerQuestionResult


class MappingItem(BaseModel):
    """HITL snapshot of question↔answer pairing before AI mark."""

    questionNumber: str
    matchedBy: Optional[str] = None
    extractionConfidence: Optional[float] = None
    hasStudentWork: bool = False
    noAttempt: bool = False
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    ocrSliceText: Optional[str] = None


class MappingEvent(BaseModel):
    type: Literal["mapping"] = "mapping"
    data: list[MappingItem]


class CandidateResultEvent(BaseModel):
    type: Literal["candidate_result"] = "candidate_result"
    data: CandidateMarkResult


class BatchResultEvent(BaseModel):
    type: Literal["batch_result"] = "batch_result"
    data: BatchMarkResult


class ErrorEvent(BaseModel):
    type: Literal["error"] = "error"
    message: str


StreamEvent = (
    StageEvent
    | HeartbeatEvent
    | QuestionSetupResultEvent
    | ItemResultEvent
    | MappingEvent
    | CandidateResultEvent
    | BatchResultEvent
    | OcrResultEvent
    | ErrorEvent
)
