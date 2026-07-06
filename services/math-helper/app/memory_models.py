from __future__ import annotations

from enum import Enum
from typing import Any, Optional

from pydantic import BaseModel, Field


class EventType(str, Enum):
    ATTEMPT_COMPLETED = "attempt.completed"
    MASTERY_UPDATED = "mastery.updated"
    ERROR_PATTERN_UPDATED = "error_pattern.updated"
    ASSESSMENT_STARTED = "assessment.started"
    ASSESSMENT_SUBMITTED = "assessment.submitted"
    ASSESSMENT_HINT_VIEWED = "assessment.hint_viewed"
    DOUBT_ASKED = "doubt.asked"
    DOUBT_FOLLOW_UP = "doubt.follow_up"
    CORRECTOR_UPLOAD_STARTED = "corrector.upload_started"
    CORRECTOR_UPLOADED = "corrector.solution_uploaded"
    CORRECTOR_MARKED = "corrector.marked"


class EvidenceSignal(str, Enum):
    SUPPORTS_MASTERY = "supports_mastery"
    SUPPORTS_WEAKNESS = "supports_weakness"
    NEUTRAL = "neutral"


class ConceptEvidence(BaseModel):
    conceptCode: str
    evidenceType: str
    signal: EvidenceSignal
    summary: str
    weight: float = 1.0
    metadata: dict[str, Any] = Field(default_factory=dict)


class AssessmentContext(BaseModel):
    assessmentType: str
    sessionId: Optional[str] = None
    title: Optional[str] = None
    chapterCode: Optional[str] = None
    durationMinutes: Optional[int] = None
    questionCount: Optional[int] = None


class StudentMemoryProfile(BaseModel):
    userId: Optional[str] = None
    gradeLevel: Optional[str] = None
    studyGoal: Optional[str] = None
    preferredLanguage: str = "en"
    weakConcepts: list[dict[str, Any]] = Field(default_factory=list)
    conceptMasteries: list[dict[str, Any]] = Field(default_factory=list)
    recentEvidence: list[ConceptEvidence] = Field(default_factory=list)
    preferences: dict[str, Any] = Field(default_factory=dict)
    recentSummaries: list[str] = Field(default_factory=list)
    assessmentContext: Optional[AssessmentContext] = None
