from app.marking_plan import _default_steps, detect_question_type


def test_detect_mcq_question_type():
    question = "Choose the correct option:\n(a) x=1\n(b) x=2\n(c) x=3\n(d) x=4"
    assert detect_question_type(question, 1) == "MCQ"


def test_default_steps_sum_to_max_marks():
    for max_marks in (1, 2, 3, 4, 5, 6):
        steps = _default_steps("LONG_ANSWER", max_marks)
        total = round(sum(step.marks for step in steps), 2)
        assert total == max_marks
