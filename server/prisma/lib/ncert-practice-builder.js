"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NCERT_MMD_SOURCE_PREFIX = void 0;
exports.categoryFor = categoryFor;
exports.createNcertMmdProblem = createNcertMmdProblem;
exports.NCERT_MMD_SOURCE_PREFIX = 'NCERT MMD';
function categoryFor(titleEn) {
    var t = titleEn.toLowerCase();
    if (/integral|differen|derivativ|continuity|limit/.test(t))
        return 'calculus';
    if (/matrix|matrices|determin|vector|three[ -]dimensional|linear program/.test(t))
        return 'linear_algebra';
    if (/trigon|inverse trig/.test(t))
        return 'trig';
    if (/probab/.test(t))
        return 'probability';
    if (/statist|data handling/.test(t))
        return 'statistics';
    if (/triangle|circle|quadrilat|polygon|euclid|geometr|line|angle|conic|symmetr|visualis/.test(t))
        return 'geometry';
    if (/mensuration|surface|volume|area|perimeter/.test(t))
        return 'mensuration';
    if (/equation|polynomial|expression|identit|factor|exponen|square|cube|progression|sequence|binomial|complex|inequa|permutation|combination|relation|function|set/.test(t))
        return 'algebra';
    if (/integer|fraction|decimal|rational|real number|proportion|compar/.test(t))
        return 'arithmetic';
    return 'algebra';
}
var PROCESS_BY_CAT = {
    arithmetic: {
        prompt: 'Which procedure best fits this arithmetic problem?',
        correct: 'Apply place-value/operation rules step by step, then simplify',
        distractors: [
            { text: 'Apply geometric construction with compass and ruler', type: 'CONCEPT_CONFUSION', rationale: 'Tried to solve an arithmetic problem by construction' },
            { text: 'Differentiate w.r.t. x and find critical points', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a calculus procedure' },
            { text: 'Set up a probability tree and apply addition rule', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a probability procedure' },
            { text: 'Substitute a value without checking sign of operation', type: 'PROCESS_SKIP', rationale: 'Skipped a procedural step (sign check)' },
        ],
    },
    algebra: {
        prompt: 'Which procedure is the right first move?',
        correct: 'Identify the structure, manipulate algebraically (factor / substitute), then solve',
        distractors: [
            { text: 'Compute the area via integration', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for an integration procedure' },
            { text: 'Use a coordinate axis to plot every term and read intersections', type: 'PROCESS_SKIP', rationale: 'Skipped the algebraic manipulation step (graphical estimation)' },
            { text: 'Apply Pythagoras theorem on the variables', type: 'CONCEPT_CONFUSION', rationale: 'Misapplied a geometric theorem' },
            { text: 'Take the mean of the coefficients', type: 'CALC_ERROR', rationale: 'Misapplied a statistical procedure' },
        ],
    },
    geometry: {
        prompt: 'Which procedure is the geometric approach?',
        correct: 'Identify the figure, apply the relevant theorem (Pythagoras / congruence / similarity), then conclude',
        distractors: [
            { text: 'Treat the figure as an equation in x and y and solve simultaneously', type: 'CONCEPT_CONFUSION', rationale: 'Wrongly tried to reduce a geometry problem to algebra' },
            { text: 'Compute the derivative of the perimeter', type: 'CONCEPT_CONFUSION', rationale: 'Detoured through calculus' },
            { text: 'Use probability of intersection of segments', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a probability question' },
            { text: 'Skip naming the figure and guess from a diagram', type: 'PROCESS_SKIP', rationale: 'Skipped the figure-identification step' },
        ],
    },
    trig: {
        prompt: 'Which procedure suits a trigonometric problem?',
        correct: 'Pick an identity (Pythagorean / sum-difference / double angle), substitute and simplify',
        distractors: [
            { text: 'Differentiate sin and cos with respect to time', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a differentiation / phase question' },
            { text: 'Apply Heron’s formula for area', type: 'CONCEPT_CONFUSION', rationale: 'Confused trigonometry with Heron’s formula' },
            { text: 'Set up a probability sample space of angles', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a probability procedure' },
            { text: 'Use only degrees regardless of context', type: 'PROCESS_SKIP', rationale: 'Skipped the unit conversion (radians) step' },
        ],
    },
    calculus: {
        prompt: 'Which procedure is correct here?',
        correct: 'Recognise the form (limit / derivative / integral), choose technique (substitution / by-parts / chain rule), evaluate',
        distractors: [
            { text: 'Treat the integrand as a constant and multiply by the interval', type: 'PROCESS_SKIP', rationale: 'Skipped the integration step' },
            { text: 'Apply Pythagoras between f(x) and x', type: 'CONCEPT_CONFUSION', rationale: 'Detoured through algebra / geometry' },
            { text: 'Set up a probability density and find P(X=a)', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a probability density' },
            { text: 'Square both sides and rearrange', type: 'CONCEPT_CONFUSION', rationale: 'Detoured through equation solving' },
        ],
    },
    probability: {
        prompt: 'Which procedure fits a probability problem?',
        correct: 'List the sample space, count favourable outcomes, apply P = favourable / total',
        distractors: [
            { text: 'Differentiate w.r.t. the random variable', type: 'CONCEPT_CONFUSION', rationale: 'Detoured through differentiation' },
            { text: 'Apply Pythagoras to outcomes', type: 'CONCEPT_CONFUSION', rationale: 'Misapplied a geometric theorem' },
            { text: 'Pick the mode of the listed outcomes', type: 'CALC_ERROR', rationale: 'Wrongly reduced to a statistical measure' },
            { text: 'Add the probabilities of disjoint events ignoring the total', type: 'PROCESS_SKIP', rationale: 'Skipped the denominator (total) step' },
        ],
    },
    sets_functions: {
        prompt: 'Which procedure is correct?',
        correct: 'Specify the set/function, use definitions (subset / image / inverse), apply operations',
        distractors: [
            { text: 'Differentiate the indicator function', type: 'CONCEPT_CONFUSION', rationale: 'Detoured the set/function definition through calculus' },
            { text: 'Compute Pythagorean distance between elements', type: 'CONCEPT_CONFUSION', rationale: 'Misapplied a geometric theorem' },
            { text: 'Take probability of a random element', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a probability procedure' },
            { text: 'Skip checking domain/codomain before mapping', type: 'PROCESS_SKIP', rationale: 'Skipped the domain/codomain check' },
        ],
    },
    linear_algebra: {
        prompt: 'Which procedure suits the matrix / vector setup?',
        correct: 'Form the matrix/vector, apply the right operation (determinant / row ops / dot product), conclude',
        distractors: [
            { text: 'Differentiate each entry', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a calculus procedure' },
            { text: 'Apply Pythagoras between rows', type: 'CONCEPT_CONFUSION', rationale: 'Misapplied a geometric theorem' },
            { text: 'Compute the mean of all entries', type: 'CALC_ERROR', rationale: 'Reduced to a statistical measure' },
            { text: 'Transpose and re-multiply without checking dimensions', type: 'PROCESS_SKIP', rationale: 'Skipped the dimension check' },
        ],
    },
    mensuration: {
        prompt: 'Which procedure measures the figure correctly?',
        correct: 'Identify the shape, pick the area/perimeter/volume formula, substitute given dimensions',
        distractors: [
            { text: 'Differentiate the area formula', type: 'CONCEPT_CONFUSION', rationale: 'Detoured through differentiation' },
            { text: 'Use probability of points lying inside', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a probability procedure' },
            { text: 'Square the perimeter to get the area', type: 'CALC_ERROR', rationale: 'Confused formulas' },
            { text: 'Skip unit conversion before substituting', type: 'PROCESS_SKIP', rationale: 'Skipped the unit conversion step' },
        ],
    },
    statistics: {
        prompt: 'Which procedure handles the statistical question?',
        correct: 'Tabulate data, choose the right measure (mean / median / mode / sd), compute',
        distractors: [
            { text: 'Differentiate the frequency function', type: 'CONCEPT_CONFUSION', rationale: 'Mistook for a differentiation procedure' },
            { text: 'Apply Pythagoras across class intervals', type: 'CONCEPT_CONFUSION', rationale: 'Misapplied a geometric theorem' },
            { text: 'Treat every value as equally probable without weighting frequencies', type: 'PROCESS_SKIP', rationale: 'Ignored frequency (weighting)' },
            { text: 'Add all class marks and divide by 2', type: 'CALC_ERROR', rationale: 'Confused the mean formula' },
        ],
    },
    data_handling: {
        prompt: 'Which procedure organises the data correctly?',
        correct: 'Read the chart/table carefully, identify the right quantity, then compute or compare',
        distractors: [
            { text: 'Differentiate the bar height', type: 'CONCEPT_CONFUSION', rationale: 'Mistook a data visual for a calculus question' },
            { text: 'Apply Pythagoras between bars', type: 'CONCEPT_CONFUSION', rationale: 'Misapplied a geometric theorem' },
            { text: 'Pick the tallest bar as the answer regardless of question', type: 'TIME_PRESSURE_GUESS', rationale: 'Time-pressure guess' },
            { text: 'Skip reading the legend / units', type: 'PROCESS_SKIP', rationale: 'Skipped reading the legend / units' },
        ],
    },
};
var ANSWER_SPEC = {
    prompt: 'After working on paper and comparing with the NCERT solution, mark how this went:',
    correct: 'Reached the same answer on the first attempt',
    distractors: [
        { text: 'Reached the same answer after re-checking my working', type: 'TIME_PRESSURE_GUESS', rationale: 'First-pass slip under time pressure or inattention' },
        { text: 'Approach was right but I made a calculation slip', type: 'CALC_ERROR', rationale: 'Calculation step slip' },
        { text: 'Missed a step in the procedure', type: 'PROCESS_SKIP', rationale: 'Skipped a procedural step' },
        { text: 'I picked the wrong concept and went the wrong way', type: 'CONCEPT_CONFUSION', rationale: 'Concept misunderstanding' },
    ],
};
function difficultyFor(exerciseId) {
    var minor = parseInt(exerciseId.split('.')[1] || '1', 10);
    if (minor >= 4)
        return { diff: 'KILLER', level: 5 };
    if (minor === 3)
        return { diff: 'SEMI_KILLER', level: 4 };
    if (minor === 2)
        return { diff: 'UPPER_MIDDLE', level: 3 };
    return { diff: 'MIDDLE', level: 2 };
}
function pickConceptDistractors(myTitle, sameClassTitles) {
    var _a;
    var others = sameClassTitles.filter(function (t) { return t !== myTitle; });
    var shuffled = __spreadArray([], others, true);
    var seed = myTitle.length * 31;
    for (var i = shuffled.length - 1; i > 0; i--) {
        seed = (seed * 9301 + 49297) % 233280;
        var j = Math.floor((seed / 233280) * (i + 1));
        _a = [shuffled[j], shuffled[i]], shuffled[i] = _a[0], shuffled[j] = _a[1];
    }
    return shuffled.slice(0, 4);
}
function seededShuffle(arr, seedKey) {
    var _a;
    var result = __spreadArray([], arr, true);
    var seed = (seedKey.length * 17) % 1000;
    for (var i = result.length - 1; i > 0; i--) {
        seed = (seed * 9301 + 49297) % 233280;
        var j = Math.floor((seed / 233280) * (i + 1));
        _a = [result[j], result[i]], result[i] = _a[0], result[j] = _a[1];
    }
    return result;
}
function createNcertMmdProblem(prisma, lesson, item, sameClassTitles) {
    return __awaiter(this, void 0, void 0, function () {
        var category, procSpec, _a, diff, level, source, conceptDistractors, conceptChoices, shuffleConcept, processChoices, shuffleProcess, answerChoices;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    if (!lesson.unitId)
                        return [2 /*return*/, false];
                    category = categoryFor(lesson.titleEn);
                    procSpec = PROCESS_BY_CAT[category];
                    _a = difficultyFor(item.exerciseId), diff = _a.diff, level = _a.level;
                    source = "".concat(exports.NCERT_MMD_SOURCE_PREFIX, " \u00B7 ").concat(lesson.ncertClass, " \u00B7 Ch").concat(lesson.chapterNumber, " ").concat(lesson.titleEn, " \u00B7 Ex").concat(item.exerciseId, " \u00B7 Q").concat(item.qIndex);
                    conceptDistractors = pickConceptDistractors(lesson.titleEn, sameClassTitles);
                    conceptChoices = __spreadArray([
                        { text: lesson.titleEn, isCorrect: true, distractorType: null, rationale: null }
                    ], conceptDistractors.map(function (t) { return ({
                        text: t,
                        isCorrect: false,
                        distractorType: 'CONCEPT_CONFUSION',
                        rationale: "May have classified this under a different chapter (".concat(t, ")"),
                    }); }), true);
                    shuffleConcept = seededShuffle(conceptChoices, source);
                    processChoices = __spreadArray([
                        { text: procSpec.correct, isCorrect: true, distractorType: null, rationale: null }
                    ], procSpec.distractors.map(function (d) { return ({ text: d.text, isCorrect: false, distractorType: d.type, rationale: d.rationale }); }), true);
                    shuffleProcess = seededShuffle(processChoices, "".concat(source, ":process"));
                    answerChoices = __spreadArray([
                        { text: ANSWER_SPEC.correct, isCorrect: true, distractorType: null, rationale: null }
                    ], ANSWER_SPEC.distractors.map(function (d) { return ({ text: d.text, isCorrect: false, distractorType: d.type, rationale: d.rationale }); }), true);
                    return [4 /*yield*/, prisma.problem.create({
                            data: {
                                source: source,
                                unitId: lesson.unitId,
                                subUnitId: lesson.subUnitId,
                                conceptLessonId: lesson.id,
                                difficulty: diff,
                                difficultyLevel: level,
                                body: item.text,
                                answer: 'See NCERT solution',
                                concept: "Concept area: ".concat(lesson.titleEn),
                                hint: "Read the problem carefully, identify what's given, decide which definition / theorem / formula from \"".concat(lesson.titleEn, "\" applies, then work step by step."),
                                expectedTimeSec: 90 + level * 60,
                                steps: {
                                    create: [
                                        {
                                            stepIndex: 1,
                                            stepType: 'CONCEPT',
                                            prompt: 'Which concept area does this problem belong to?',
                                            choices: {
                                                create: shuffleConcept.map(function (c, i) { return ({
                                                    choiceIndex: i + 1,
                                                    text: c.text,
                                                    isCorrect: c.isCorrect,
                                                    distractorType: c.distractorType,
                                                    rationale: c.rationale,
                                                }); }),
                                            },
                                        },
                                        {
                                            stepIndex: 2,
                                            stepType: 'PROCESS',
                                            prompt: procSpec.prompt,
                                            choices: {
                                                create: shuffleProcess.map(function (c, i) { return ({
                                                    choiceIndex: i + 1,
                                                    text: c.text,
                                                    isCorrect: c.isCorrect,
                                                    distractorType: c.distractorType,
                                                    rationale: c.rationale,
                                                }); }),
                                            },
                                        },
                                        {
                                            stepIndex: 3,
                                            stepType: 'ANSWER',
                                            prompt: ANSWER_SPEC.prompt,
                                            choices: {
                                                create: answerChoices.map(function (c, i) { return ({
                                                    choiceIndex: i + 1,
                                                    text: c.text,
                                                    isCorrect: c.isCorrect,
                                                    distractorType: c.distractorType,
                                                    rationale: c.rationale,
                                                }); }),
                                            },
                                        },
                                    ],
                                },
                            },
                        })];
                case 1:
                    _b.sent();
                    return [2 /*return*/, true];
            }
        });
    });
}
