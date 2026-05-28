import json

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from dotenv import load_dotenv
from schemas import ChapterTestRequest, MarkSolutionRequest, WeeklyAssessmentRequest, AssessmentResponse, SolveRequest, SolveResponse
from graph import solve_math_problem
from assessment_generator import generate_chapter_test, generate_weekly_assessment
from marking_scheme import seed_pgvector_index
from mathpix_ocr import extract_mathpix
from ocr_workflow import extract_wrong_note_parts

load_dotenv()

app = FastAPI(title="Mathema Math Helper")


@app.exception_handler(RuntimeError)
async def runtime_error_handler(_, exc: RuntimeError):
    return JSONResponse(status_code=502, content={"detail": str(exc)})


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/solve", response_model=SolveResponse)
async def solve(req: SolveRequest):
    return await solve_math_problem(req)


@app.post("/mark-solution", response_model=SolveResponse)
async def mark_solution(req: MarkSolutionRequest):
    student_work = req.studentWork or req.studentAnswer
    return await solve_math_problem(SolveRequest(
        userId=req.userId,
        classLevel=req.classLevel,
        question=req.question,
        studentAnswer=student_work,
        studentProfile=req.studentProfile,
    ))


@app.post("/wrong-notes/ocr-mark")
async def wrong_note_ocr_mark(
    file: UploadFile = File(...),
    classLevel: int | None = Form(default=None),
    question: str | None = Form(default=None),
    studentAnswer: str | None = Form(default=None),
    studentProfileJson: str | None = Form(default=None),
):
    ocr = await extract_mathpix(file)
    extracted = await extract_wrong_note_parts(
        ocr_text=ocr["text"],
        supplied_question=question,
        supplied_student_answer=studentAnswer,
    )
    profile = json.loads(studentProfileJson) if studentProfileJson else None
    result = await solve_math_problem(SolveRequest(
        classLevel=classLevel,
        question=extracted["question"],
        studentAnswer=extracted["studentWork"],
        studentProfile=profile,
    ))
    return {"ocr": ocr, "extracted": extracted, "result": result}


@app.post("/marking-schemes/reindex")
async def reindex_marking_schemes():
    try:
        return await seed_pgvector_index()
    except RuntimeError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/assessments/chapter-test", response_model=AssessmentResponse)
async def chapter_test(req: ChapterTestRequest):
    try:
        return await generate_chapter_test(req)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@app.post("/assessments/weekly", response_model=AssessmentResponse)
async def weekly_assessment(req: WeeklyAssessmentRequest):
    return await generate_weekly_assessment(req)
