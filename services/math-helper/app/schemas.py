from __future__ import annotations

from pydantic import BaseModel, Field
from typing import Any, Optional, List

from .memory_models import AssessmentContext, ConceptEvidence, StudentMemoryProfile


class SolveRequest(BaseModel):
    userId: Optional[str] = None
    classLevel: Optional[int] = Field(default=None, ge=7, le=12)
    question: str = Field(min_length=3, max_length=4000)
    studentAnswer: Optional[str] = None
    studentFinalAnswer: Optional[str] = None
    # Supplied by the main NestJS backend from Prisma. When present, the
    # LangGraph service stays stateless and does not use its local JSON store.
    studentProfile: Optional[dict[str, Any]] = None
    memoryProfile: Optional[StudentMemoryProfile] = None
    recentEvidence: Optional[List[ConceptEvidence]] = None
    assessmentContext: Optional[AssessmentContext] = None


class Detected(BaseModel):
    classLevel: int
    chapter: str
    topic: str
    chapterCode: Optional[str] = None
    topicCode: Optional[str] = None
    concepts: List[str] = []
    conceptCodes: List[str] = []


class Verification(BaseModel):
    isVerified: bool
    method: str
    issues: List[str] = []
    confidence: float
    verifiedAnswer: Optional[str] = None
    attempts: int = 1
    caution: Optional[str] = None


class SolveResponse(BaseModel):
    detected: Detected
    answer: str
    isStudentCorrect: Optional[bool] = None
    steps: List[str] = []
    explanation: str
    personalizedLearning: Optional[str] = None
    mistakeDiagnosis: Optional[str] = None
    markingScheme: Optional[dict[str, Any]] = None
    stepwiseMarking: Optional[dict[str, Any]] = None
    hints: List[str]
    nextPractice: List[str]
    verification: Verification


class MarkSolutionRequest(BaseModel):
    userId: Optional[str] = None
    classLevel: Optional[int] = Field(default=None, ge=7, le=12)
    question: str = Field(min_length=3, max_length=4000)
    studentWork: str = Field(min_length=1, max_length=8000)
    studentAnswer: Optional[str] = None
    studentProfile: Optional[dict[str, Any]] = None
    memoryProfile: Optional[StudentMemoryProfile] = None
    recentEvidence: Optional[List[ConceptEvidence]] = None
    assessmentContext: Optional[AssessmentContext] = None


class ChapterTestRequest(BaseModel):
    userId: Optional[str] = None
    classLevel: int = Field(ge=7, le=12)
    chapterCode: Optional[str] = None
    chapter: Optional[str] = None
    questionCount: Optional[int] = Field(default=None, ge=1)
    difficulty: Optional[str] = Field(default=None, pattern="^(easy|medium|difficult)$")
    questionType: Optional[str] = Field(default=None, pattern="^(MCQ|FREE_RESPONSE)$")
    studentProfile: Optional[dict[str, Any]] = None
    memoryProfile: Optional[StudentMemoryProfile] = None
    recentEvidence: Optional[List[ConceptEvidence]] = None
    assessmentContext: Optional[AssessmentContext] = None


class WeeklyAssessmentRequest(BaseModel):
    userId: Optional[str] = None
    classLevel: Optional[int] = Field(default=None, ge=7, le=12)
    questionCount: Optional[int] = Field(default=None, ge=1, le=40)
    difficulty: Optional[str] = Field(default=None, pattern="^(easy|medium|difficult)$")
    questionType: Optional[str] = Field(default=None, pattern="^(MCQ|FREE_RESPONSE)$")
    studentProfile: Optional[dict[str, Any]] = None
    memoryProfile: Optional[StudentMemoryProfile] = None
    recentEvidence: Optional[List[ConceptEvidence]] = None
    assessmentContext: Optional[AssessmentContext] = None


class QuestionEditRequest(BaseModel):
    userId: Optional[str] = None
    question: dict[str, Any]
    instruction: str = Field(min_length=1, max_length=1000)


class AssessmentQuestion(BaseModel):
    questionId: str
    source: str
    classLevel: int
    chapterCode: Optional[str] = None
    topicCode: Optional[str] = None
    conceptCodes: List[str] = []
    difficultyLevel: int = Field(ge=1, le=5)
    difficultyTag: Optional[str] = None
    estimatedTimeSec: int = 60
    questionType: str = "FREE_RESPONSE"
    body: str
    options: Optional[List[str]] = None
    answer: Optional[str] = None
    hints: List[str] = []
    solution: Optional[dict] = None
    adaptiveReason: Optional[str] = None


class AssessmentResponse(BaseModel):
    assessmentType: str
    title: str
    classLevel: Optional[int] = None
    chapterCode: Optional[str] = None
    durationMinutes: int
    questionCount: int
    adaptiveBasis: dict
    revisionFocus: List[str]
    questions: List[AssessmentQuestion]
