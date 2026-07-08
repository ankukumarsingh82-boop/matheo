from __future__ import annotations

from app.schemas import (
    ExtractedQuestion,
    ExtractedStudentAnswer,
    MatchedQuestionAnswer,
    QuestionOnlySetup,
)
from app.utils import format_question_text, normalize_question_number


def _find_answer_by_number(
    answers: list[ExtractedStudentAnswer],
    question_number: str,
) -> ExtractedStudentAnswer | None:
    target = normalize_question_number(question_number)
    for answer in answers:
        if normalize_question_number(answer.questionNumber) == target:
            return answer
    return None


def _find_answer_by_label(
    answers: list[ExtractedStudentAnswer],
    question_label: str,
) -> ExtractedStudentAnswer | None:
    target = normalize_question_number(question_label)
    for answer in answers:
        if normalize_question_number(answer.questionLabel) == target:
            return answer
    return None


def _marks_for_question(setup: QuestionOnlySetup, question_number: str) -> float:
    target = normalize_question_number(question_number)
    for mark in setup.marks:
        if normalize_question_number(mark.questionNumber) == target:
            return mark.maxMarks
    return 0.0


def map_questions_to_answers(
    setup: QuestionOnlySetup,
    answers: list[ExtractedStudentAnswer],
    ocr_slices: dict[str, str] | None = None,
) -> list[MatchedQuestionAnswer]:
    slices = ocr_slices or {}
    used_answer_keys: set[str] = set()
    matched: list[MatchedQuestionAnswer] = []

    for index, question in enumerate(setup.questions):
        answer = _find_answer_by_number(answers, question.questionNumber)
        if answer is None:
            answer = _find_answer_by_label(answers, question.questionLabel)

        key = normalize_question_number(question.questionNumber)
        slice_text = slices.get(key)
        max_marks = _marks_for_question(setup, question.questionNumber)

        if answer is not None:
            used_answer_keys.add(normalize_question_number(answer.questionNumber))
            has_work = bool(
                (answer.studentWork and answer.studentWork.strip())
                or (answer.studentAnswer and answer.studentAnswer.strip())
            )
            matched.append(
                MatchedQuestionAnswer(
                    index=index,
                    questionNumber=question.questionNumber,
                    questionLabel=question.questionLabel,
                    question=format_question_text(question.passage, question.question),
                    passage=question.passage,
                    maxMarks=max_marks,
                    studentWork=answer.studentWork,
                    studentAnswer=answer.studentAnswer,
                    hasStudentWork=answer.hasStudentWork or has_work,
                    extractionConfidence=answer.confidence,
                    ocrSliceText=slice_text,
                    noAttempt=not has_work,
                )
            )
        else:
            matched.append(
                MatchedQuestionAnswer(
                    index=index,
                    questionNumber=question.questionNumber,
                    questionLabel=question.questionLabel,
                    question=format_question_text(question.passage, question.question),
                    passage=question.passage,
                    maxMarks=max_marks,
                    ocrSliceText=slice_text,
                    noAttempt=True,
                )
            )

    return matched
