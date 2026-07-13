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
    source: Literal["azure-openai"] = "azure-openai"
    fileIndex: int
    fileName: str


class OcrAggregate(BaseModel):
    text: str
    confidence: Optional[float] = None


# --- Questions & Answers ---


class ExtractedQuestion(BaseModel):
    questionNumber: str
    originalQuestionNumber: Optional[str] = None
    questionLabel: str
    question: str
    passage: Optional[str] = None
    confidence: float
    validationIssues: list[str] = Field(default_factory=list)


class QuestionExtractResult(BaseModel):
    items: list[ExtractedQuestion]


class ExtractedStudentAnswer(BaseModel):
    questionNumber: str
    questionLabel: str
    question: Optional[str] = None
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    hasStudentWork: bool
    confidence: float
    llmStudentWork: Optional[str] = None


class AnswerExtractResult(BaseModel):
    items: list[ExtractedStudentAnswer]


# --- Setup ---


class QuestionMarks(BaseModel):
    questionNumber: str
    maxMarks: float


class MarkingPlanStep(BaseModel):
    stepId: str
    order: int
    criterion: str
    marks: float


class QuestionMarkingPlan(BaseModel):
    questionNumber: str
    questionType: Literal["MCQ", "SHORT_ANSWER", "LONG_ANSWER", "NUMERIC"] = "LONG_ANSWER"
    maxMarks: float
    steps: list[MarkingPlanStep] = Field(default_factory=list)
    modelSolution: Optional[str] = None
    correctOption: Optional[str] = None


class QuestionOnlySetup(BaseModel):
    questions: list[ExtractedQuestion]
    marks: list[QuestionMarks]
    markingPlans: list[QuestionMarkingPlan] = Field(default_factory=list)


class QuestionSetupResult(BaseModel):
    questions: list[ExtractedQuestion]
    questionPaperOcr: OcrAggregate


# --- AI Marking ---


class ConceptualWeakness(BaseModel):
    area: str
    description: str
    severity: Literal["minor", "moderate", "major"]
    evidence: str
    remediation: str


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


class AiMarkingResult(BaseModel):
    awardedMarks: float
    totalMarks: float
    finalAnswerCorrect: Optional[bool] = None
    overallFeedback: str
    markingRationale: str
    strengths: list[str] = Field(default_factory=list)
    conceptualWeaknesses: list[ConceptualWeakness] = Field(default_factory=list)
    improvementFocus: str = ""
    markingMode: Literal[
        "stepwise", "holistic", "evidence_ledger", "deterministic_mcq", "no_attempt"
    ] = "evidence_ledger"
    stepResults: list[MarkingStepResult] = Field(default_factory=list)
    satisfiedSteps: list[str] = Field(default_factory=list)
    missingSteps: list[str] = Field(default_factory=list)


class MatchedQuestionAnswer(BaseModel):
    index: int
    questionNumber: str
    questionLabel: str
    question: str
    passage: Optional[str] = None
    maxMarks: float
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    hasStudentWork: bool = False
    extractionConfidence: Optional[float] = None
    ocrSliceText: Optional[str] = None
    noAttempt: bool = False


class ExtractedSummary(BaseModel):
    studentWork: Optional[str] = None
    studentAnswer: Optional[str] = None
    hasStudentWork: bool
    extractionConfidence: Optional[float] = None


class FinalPerQuestionResult(BaseModel):
    index: int
    questionNumber: str
    question: str
    extracted: ExtractedSummary
    marking: AiMarkingResult
    message: str = ""
    ocrSliceFallback: Optional[str] = None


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


class QuestionSetupResultEvent(BaseModel):
    type: Literal["question_setup_result"] = "question_setup_result"
    data: QuestionSetupResult


class ItemResultEvent(BaseModel):
    type: Literal["item_result"] = "item_result"
    data: FinalPerQuestionResult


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
    | CandidateResultEvent
    | BatchResultEvent
    | ErrorEvent
)
