from __future__ import annotations

from typing import AsyncIterator, TypedDict, Optional, Dict, Any
from langgraph.graph import StateGraph, START, END
from schemas import SolveRequest
from nodes import (
    classify,
    retrieve_curriculum,
    retrieve_marking_scheme,
    retrieve_student_profile,
    should_personalize,
    personalize_learning,
    solve,
    retry_solve,
    verify,
    should_retry_or_format,
    format_response,
    record_learning,
)


class MathState(TypedDict, total=False):
    classLevel: Optional[int]
    userId: Optional[str]
    question: str
    studentAnswer: Optional[str]
    studentFinalAnswer: Optional[str]
    detected: Dict[str, Any]
    curriculumContext: Dict[str, Any]
    markingSchemeContext: Dict[str, Any]
    studentProfile: Dict[str, Any]
    personalizedContext: Dict[str, Any]
    solutionDraft: Dict[str, Any]
    verification: Dict[str, Any]
    retryCount: int
    finalResponse: Dict[str, Any]


builder = StateGraph(MathState)

builder.add_node("classify", classify)
builder.add_node("retrieve_curriculum", retrieve_curriculum)
builder.add_node("retrieve_marking_scheme", retrieve_marking_scheme)
builder.add_node("retrieve_student_profile", retrieve_student_profile)
builder.add_node("personalize_learning", personalize_learning)
builder.add_node("solve", solve)
builder.add_node("retry_solve", retry_solve)
builder.add_node("verify", verify)
builder.add_node("format_response", format_response)
builder.add_node("record_learning", record_learning)

builder.add_edge(START, "classify")
builder.add_edge("classify", "retrieve_curriculum")
builder.add_edge("retrieve_curriculum", "retrieve_marking_scheme")
builder.add_edge("retrieve_marking_scheme", "retrieve_student_profile")
builder.add_conditional_edges("retrieve_student_profile", should_personalize)
builder.add_edge("personalize_learning", "solve")
builder.add_edge("solve", "verify")
builder.add_conditional_edges("verify", should_retry_or_format)
builder.add_edge("retry_solve", "verify")
builder.add_edge("format_response", "record_learning")
builder.add_edge("record_learning", END)

graph = builder.compile()


NODE_STAGE_LABELS = {
    "classify": "Classifying class, chapter, topic, and concepts",
    "retrieve_curriculum": "Retrieving NCERT curriculum context",
    "retrieve_marking_scheme": "Retrieving or generating the marking scheme",
    "retrieve_student_profile": "Loading student profile context",
    "personalize_learning": "Checking relevant weak-concept context",
    "solve": "Solving with the selected curriculum and rubric",
    "verify": "Verifying the answer",
    "retry_solve": "Retrying the solution after verification issues",
    "format_response": "Checking descriptive-answer marks and formatting feedback",
    "record_learning": "Recording the learning signal",
}


async def solve_math_problem(req: SolveRequest):
    result = await graph.ainvoke(req.model_dump())
    return result["finalResponse"]


async def stream_solve_math_problem(req: SolveRequest) -> AsyncIterator[dict[str, Any]]:
    state: MathState = req.model_dump()

    async def run_node(name: str, fn):
        yield {
            "type": "stage",
            "node": name,
            "stage": NODE_STAGE_LABELS.get(name, f"LangGraph: {name}"),
        }
        state.update(await fn(state))

    async for event in run_node("classify", classify):
        yield event
    async for event in run_node("retrieve_curriculum", retrieve_curriculum):
        yield event
    async for event in run_node("retrieve_marking_scheme", retrieve_marking_scheme):
        yield event
    async for event in run_node("retrieve_student_profile", retrieve_student_profile):
        yield event

    if should_personalize(state) == "personalize_learning":
        async for event in run_node("personalize_learning", personalize_learning):
            yield event

    async for event in run_node("solve", solve):
        yield event
    async for event in run_node("verify", verify):
        yield event

    if should_retry_or_format(state) == "retry_solve":
        async for event in run_node("retry_solve", retry_solve):
            yield event
        async for event in run_node("verify", verify):
            yield event

    async for event in run_node("format_response", format_response):
        yield event
    async for event in run_node("record_learning", record_learning):
        yield event

    yield {"type": "result", "data": state["finalResponse"]}
