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
var client_1 = require("@prisma/client");
var bcrypt = require("bcrypt");
var unit_enum_1 = require("../src/common/enums/unit.enum");
var seed_steps_1 = require("./seed-steps");
var seed_concepts_1 = require("./seed-concepts");
var backfill_problem_lessons_1 = require("./lib/backfill-problem-lessons");
var seed_ncert_practice_1 = require("./seed-ncert-practice");
var prisma = new client_1.PrismaClient();
/**
 * PoC seed — NCERT Class 7~12 units + English sample problems for Class 8~11.
 * Seed user: Arjun Sharma (ankukumarsingh82@gmail.com / password1234) — Class 11 / JEE prep.
 */
function main() {
    return __awaiter(this, void 0, void 0, function () {
        var units, i, name_1, grades, unit, subs, subList, j, sub, examDate, user, _a, _b, featured, general, problemsSpec, _i, problemsSpec_1, spec, FORMULA_KO, CONCEPT_KO, LEGACY_UNIT_ALIAS, UNIT_EN_TO_KO, resolveUnitName, problems, _c, problemsSpec_2, p, unitName, u, subUnitId, created, systemMockExams, _d, systemMockExams_1, m, exists;
        var _e, _f;
        var _g, _h, _j, _k;
        return __generator(this, function (_l) {
            switch (_l.label) {
                case 0:
                    // Guard: includes demo users and demo wrong-notes, so never run in production.
                    // To override, set ALLOW_PROD_SEED=1.
                    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== '1') {
                        console.error('Refusing to seed in production. Set ALLOW_PROD_SEED=1 to override.');
                        process.exit(1);
                    }
                    console.log('🌱 Seeding...');
                    units = {};
                    i = 0;
                    _l.label = 1;
                case 1:
                    if (!(i < unit_enum_1.UNIT_NAMES.length)) return [3 /*break*/, 8];
                    name_1 = unit_enum_1.UNIT_NAMES[i];
                    grades = (_g = unit_enum_1.UNIT_TO_GRADES[name_1]) !== null && _g !== void 0 ? _g : [];
                    return [4 /*yield*/, prisma.unit.upsert({
                            where: { name: name_1 },
                            update: { order: i, gradeLevels: grades },
                            create: { name: name_1, order: i, gradeLevels: grades },
                        })];
                case 2:
                    unit = _l.sent();
                    subs = {};
                    subList = (_h = unit_enum_1.SUB_UNIT_MAP[name_1]) !== null && _h !== void 0 ? _h : [];
                    j = 0;
                    _l.label = 3;
                case 3:
                    if (!(j < subList.length)) return [3 /*break*/, 6];
                    return [4 /*yield*/, prisma.subUnit.upsert({
                            where: { unitId_name: { unitId: unit.id, name: subList[j] } },
                            update: { order: j },
                            create: { unitId: unit.id, name: subList[j], order: j },
                        })];
                case 4:
                    sub = _l.sent();
                    subs[subList[j]] = sub.id;
                    _l.label = 5;
                case 5:
                    j++;
                    return [3 /*break*/, 3];
                case 6:
                    units[name_1] = { id: unit.id, subs: subs };
                    _l.label = 7;
                case 7:
                    i++;
                    return [3 /*break*/, 1];
                case 8:
                    examDate = new Date();
                    examDate.setDate(examDate.getDate() + 150);
                    _b = (_a = prisma.user).upsert;
                    _e = {
                        where: { email: 'ankukumarsingh82@gmail.com' },
                        update: { gradeLevel: 'CLASS_11', country: 'IN', name: 'Arjun Sharma' }
                    };
                    _f = {
                        email: 'ankukumarsingh82@gmail.com'
                    };
                    return [4 /*yield*/, bcrypt.hash('password1234', 10)];
                case 9: return [4 /*yield*/, _b.apply(_a, [(_e.create = (_f.passwordHash = _l.sent(),
                            _f.name = 'Arjun Sharma',
                            _f.examDate = examDate,
                            _f.targetGrade = 1,
                            _f.gradeLevel = 'CLASS_11',
                            _f.country = 'IN',
                            _f),
                            _e)])];
                case 10:
                    user = _l.sent();
                    // ===== Sample Problems =====
                    return [4 /*yield*/, prisma.attempt.deleteMany({ where: { userId: user.id } })];
                case 11:
                    // ===== Sample Problems =====
                    _l.sent();
                    return [4 /*yield*/, prisma.wrongNote.deleteMany({ where: { userId: user.id } })];
                case 12:
                    _l.sent();
                    featured = [];
                    general = [
                        // Sets
                        { source: 'Class 11 · Sets · Q1', unit: 'Sets', difficulty: 'MIDDLE',
                            body: 'If |A|=30, |B|=20, |A∩B|=10, find |A∪B|.', answer: '40' },
                        { source: 'Class 11 · Sets · Q2', unit: 'Sets', difficulty: 'UPPER_MIDDLE',
                            body: 'In a class of 60 students, 38 like Math and 27 like Physics, with 18 liking both. How many like neither?', answer: '13' },
                        // Relations and Functions
                        { source: 'Class 11 · Functions · Q1', unit: 'Relations and Functions', difficulty: 'MIDDLE',
                            body: 'For f(x) = 2x + 1, evaluate f(3).', answer: '7' },
                        { source: 'Class 11 · Functions · Q2', unit: 'Relations and Functions', difficulty: 'UPPER_MIDDLE',
                            body: 'State the range of f: ℝ → ℝ, f(x) = x² + 1.', answer: '[1, ∞)' },
                        // Trigonometric Functions
                        { source: 'Class 11 · Trig · Q1', unit: 'Trigonometric Functions', difficulty: 'UPPER_MIDDLE',
                            body: 'Evaluate sin(120°).', answer: '√3/2' },
                        { source: 'Class 11 · Trig · Q2', unit: 'Trigonometric Functions', difficulty: 'SEMI_KILLER',
                            body: 'Solve for x in [0, 2π): 2 sin x = 1.', answer: 'π/6, 5π/6' },
                        // Complex Numbers
                        { source: 'Class 11 · Complex · Q1', unit: 'Complex Numbers and Quadratic Equations', difficulty: 'UPPER_MIDDLE',
                            body: 'Compute (2 + 3i)(1 − i).', answer: '5 + i' },
                        // Linear Inequalities
                        { source: 'Class 11 · Inequalities · Q1', unit: 'Linear Inequalities', difficulty: 'MIDDLE',
                            body: 'Solve: −2x + 5 < 11.', answer: 'x > −3' },
                        // Permutations & Combinations
                        { source: 'Class 11 · Permutations · Q1', unit: 'Permutations and Combinations', difficulty: 'UPPER_MIDDLE',
                            body: 'How many ways can 5 books be arranged on a shelf?', answer: '120' },
                        { source: 'Class 11 · Combinations · Q1', unit: 'Permutations and Combinations', difficulty: 'UPPER_MIDDLE',
                            body: 'Evaluate ⁶C₂.', answer: '15' },
                        // Sequences and Series
                        { source: 'Class 11 · Sequences · Q1', unit: 'Sequences and Series', difficulty: 'UPPER_MIDDLE',
                            body: 'Sum the A.P. 3, 7, 11, … up to the 10th term.', answer: '210' },
                        // Limits and Derivatives
                        { source: 'Class 11 · Limits · Q1', unit: 'Limits and Derivatives', difficulty: 'SEMI_KILLER',
                            body: 'Find d/dx of x³.', answer: '3x²' },
                        // ============ Class 8 NCERT (4) — prerequisite review ============
                        { source: 'Class 8 · Rational Numbers · Q1', unit: 'Rational Numbers and Repeating Decimals', sub: 'Repeating Decimals and Fractions', difficulty: 'MIDDLE',
                            body: 'Express 0.\\overline{3} (0.3 repeating) as a fraction in lowest terms.', answer: '1/3' },
                        { source: 'Class 8 · Algebraic Identities · Q1', unit: 'Calculations with Expressions', sub: 'Multiplication Formulas', difficulty: 'UPPER_MIDDLE',
                            body: 'Use an identity to expand (x + 5)².', answer: 'x² + 10x + 25' },
                        { source: 'Class 8 · Linear Equations · Q1', unit: 'Calculations with Expressions', sub: 'Combining Like Terms', difficulty: 'MIDDLE',
                            body: 'Solve for x:  2x − 3 = 5x + 9.', answer: 'x = -4' },
                        { source: 'Class 8 · Graphs · Q1', unit: 'Linear Functions', sub: 'Slope and Intercept', difficulty: 'MIDDLE',
                            body: 'A line passes through (0, 2) and (3, 8). Find its slope.', answer: '2' },
                        // ============ Class 9 NCERT (4) ============
                        { source: 'Class 9 · Number Systems · Q1', unit: 'Square Roots and Real Numbers', sub: 'Operations with Radicals', difficulty: 'MIDDLE',
                            body: 'Simplify √50 + √8.', answer: '7√2' },
                        { source: 'Class 9 · Polynomials · Q1', unit: 'Factorisation', sub: 'Factorisation Formulas', difficulty: 'UPPER_MIDDLE',
                            body: 'Factorise x² + 7x + 12.', answer: '(x + 3)(x + 4)' },
                        { source: 'Class 9 · Coordinate Geometry · Q1', unit: 'Coordinate Plane and Graphs', sub: 'Ordered Pairs and Coordinates', difficulty: 'MIDDLE',
                            body: 'Find the distance between A(2, 3) and B(5, 7).', answer: '5' },
                        { source: 'Class 9 · Polynomials · Q2', unit: 'Quadratic Functions', sub: 'Graph of a Quadratic Function', difficulty: 'UPPER_MIDDLE',
                            body: 'For p(x) = 2x² − 3x − 2, find p(2).', answer: '0' },
                        // ============ Class 10 NCERT (4) ============
                        { source: 'Class 10 · Polynomials · Q1', unit: 'Polynomials', sub: 'Remainder Theorem', difficulty: 'UPPER_MIDDLE',
                            body: 'Find the remainder when p(x) = x³ − 3x² + 4 is divided by (x − 2).', answer: '0' },
                        { source: 'Class 10 · Quadratic Equations · Q1', unit: 'Quadratic Equations', sub: 'Quadratic Formula', difficulty: 'UPPER_MIDDLE',
                            body: 'Solve x² − 4x − 5 = 0 using factorisation.', answer: 'x = 5 or x = -1' },
                        { source: 'Class 10 · Coordinate Geometry · Q1', unit: 'Equations of Figures', sub: 'Equation of a Line', difficulty: 'UPPER_MIDDLE',
                            body: 'Find the midpoint of the segment joining A(-2, 4) and B(6, -2).', answer: '(2, 1)' },
                        { source: 'Class 10 · Trigonometry · Q1', unit: 'Equations of Figures', sub: 'Equation of a Line', difficulty: 'UPPER_MIDDLE',
                            body: 'In a right triangle, sin θ = 3/5. Find cos θ.', answer: '4/5' },
                    ];
                    problemsSpec = __spreadArray(__spreadArray([], featured, true), general, true);
                    _i = 0, problemsSpec_1 = problemsSpec;
                    _l.label = 13;
                case 13:
                    if (!(_i < problemsSpec_1.length)) return [3 /*break*/, 16];
                    spec = problemsSpec_1[_i];
                    return [4 /*yield*/, prisma.problem.deleteMany({ where: { source: spec.source } })];
                case 14:
                    _l.sent();
                    _l.label = 15;
                case 15:
                    _i++;
                    return [3 /*break*/, 13];
                case 16:
                    FORMULA_KO = {
                        // Class 8
                        'Class 8 · Rational Numbers · Q1': 'x = 0.\\overline{abc...n}  ⇒  10ⁿx − x = (integer part) ⇒ x = (integer part)/(10ⁿ − 1)',
                        'Class 8 · Algebraic Identities · Q1': '(a + b)² = a² + 2ab + b²',
                        'Class 8 · Linear Equations · Q1': 'ax + b = cx + d  ⇒  (a − c)x = d − b  ⇒  x = (d − b)/(a − c)',
                        'Class 8 · Graphs · Q1': 'slope m = (y₂ − y₁)/(x₂ − x₁)',
                        // Class 9
                        'Class 9 · Number Systems · Q1': '√(a²·b) = a√b ;  √m + √n can be combined only when they are like surds',
                        'Class 9 · Polynomials · Q1': 'x² + (p+q)x + pq = (x + p)(x + q)',
                        'Class 9 · Coordinate Geometry · Q1': 'd = √[(x₂ − x₁)² + (y₂ − y₁)²]',
                        'Class 9 · Polynomials · Q2': 'p(c) = value of the polynomial with c substituted for the variable (function evaluation)',
                        // Class 10
                        'Class 10 · Polynomials · Q1': 'remainder on division by (x − c) = p(c)  (Remainder Theorem)',
                        'Class 10 · Quadratic Equations · Q1': 'x² − (sum)x + (product) = 0  ⇒  factor as (x − r₁)(x − r₂) = 0',
                        'Class 10 · Coordinate Geometry · Q1': 'midpoint M = ((x₁ + x₂)/2, (y₁ + y₂)/2)',
                        'Class 10 · Trigonometry · Q1': 'sin²θ + cos²θ = 1  ⇒  cos θ = √(1 − sin²θ) (acute angle)',
                    };
                    CONCEPT_KO = {
                        // Class 8 NCERT
                        'Class 8 · Rational Numbers · Q1': 'Repeating decimals: multiply by 10ⁿ (n = repeating block length), subtract original, solve for x. Every repeating decimal is rational.',
                        'Class 8 · Algebraic Identities · Q1': 'Square of a binomial identity: (a + b)² = a² + 2ab + b². Always check the cross-term 2ab — most-missed step.',
                        'Class 8 · Linear Equations · Q1': 'Linear equation in one variable: collect x terms on one side, constants on the other (transposition flips signs), then divide.',
                        'Class 8 · Graphs · Q1': 'Slope (gradient) of a line through two points = rise / run = (Δy)/(Δx). Sign of slope tells direction.',
                        // Class 9 NCERT
                        'Class 9 · Number Systems · Q1': 'Surds: √(a²·b) simplifies to a√b. Only like surds (same b) can be added or subtracted directly.',
                        'Class 9 · Polynomials · Q1': 'Factorising a quadratic x² + bx + c: find two numbers p, q with p + q = b and pq = c. Then split bx and group.',
                        'Class 9 · Coordinate Geometry · Q1': 'Distance formula derives from the Pythagorean theorem applied to the horizontal and vertical legs of the segment.',
                        'Class 9 · Polynomials · Q2': 'Evaluating a polynomial at x = c means substituting and computing — a building block for the Remainder Theorem (Class 10).',
                        // Class 10 NCERT
                        'Class 10 · Polynomials · Q1': 'Remainder Theorem: when polynomial p(x) is divided by (x − c), the remainder equals p(c). If p(c) = 0, then (x − c) is a factor (Factor Theorem).',
                        'Class 10 · Quadratic Equations · Q1': 'Solving by factorisation: write as (x − r₁)(x − r₂) = 0. Look for two numbers that multiply to the constant term and add to the linear coefficient (with sign).',
                        'Class 10 · Coordinate Geometry · Q1': 'Midpoint formula: average of x-coordinates and average of y-coordinates. Section formula generalises to any ratio.',
                        'Class 10 · Trigonometry · Q1': 'Pythagorean identity sin²θ + cos²θ = 1. Given one ratio, the others can be derived (mind the sign by quadrant for general angles).',
                    };
                    LEGACY_UNIT_ALIAS = {
                        'Integers and Rational Numbers': 'Integers',
                        'Letters and Expressions': 'Algebraic Expressions',
                        'Linear Equations in One Variable': 'Simple Equations',
                        'Coordinate Plane and Graphs': 'Coordinate Geometry (Introduction)',
                        'Rational Numbers and Repeating Decimals': 'Rational Numbers',
                        'Calculations with Expressions': 'Algebraic Expressions and Identities',
                        'Linear Functions': 'Introduction to Graphs',
                        'Square Roots and Real Numbers': 'Number Systems',
                        'Factorisation': 'Polynomials',
                        'Quadratic Functions': 'Polynomials',
                        'Equations of Figures': 'Coordinate Geometry (Analytic)',
                        'Equations and Inequalities': 'Pair of Linear Equations in Two Variables',
                        'Calculus I': 'Continuity and Differentiability',
                        'Calculus II': 'Integrals',
                        'Probability and Statistics': 'Probability (Conditional and Bayes)',
                        'Geometry and Vectors': 'Vector Algebra',
                        'Functions and Graphs': 'Relations and Functions',
                        'Exponents and Logarithms': 'Relations and Functions',
                        'Trigonometric Functions': 'Trigonometric Functions',
                        'Sequences': 'Sequences and Series',
                        'Limits of Functions': 'Limits and Derivatives',
                        'Linear Inequalities': 'Linear Inequalities',
                        'Polynomials': 'Polynomials (Zeros and Coefficient Relations)',
                        'Quadratic Equations': 'Quadratic Equations',
                    };
                    UNIT_EN_TO_KO = {
                        'Sets': '집합',
                        'Complex Numbers and Quadratic Equations': '복소수와 이차방정식',
                        'Permutations and Combinations': '순열과 조합',
                        'Integers': '정수',
                        'Algebraic Expressions': '대수식',
                        'Simple Equations': '간단한 방정식',
                        'Coordinate Geometry (Introduction)': '좌표기하 입문',
                        'Rational Numbers': '유리수의 성질',
                        'Algebraic Expressions and Identities': '대수식과 항등식',
                        'Introduction to Graphs': '그래프 입문',
                        'Number Systems': '수의 체계 (실수)',
                        'Polynomials': '다항식',
                        'Coordinate Geometry (Analytic)': '좌표기하 II (분점·넓이)',
                        'Pair of Linear Equations in Two Variables': '두 변수 일차연립방정식',
                        'Continuity and Differentiability': '연속과 미분가능성',
                        'Integrals': '적분',
                        'Probability (Conditional and Bayes)': '확률 III (조건부·베이즈)',
                        'Vector Algebra': '벡터대수',
                        'Relations and Functions': '관계와 함수',
                        'Trigonometric Functions': '삼각함수 (일반각)',
                        'Sequences and Series': '수열과 급수',
                        'Limits and Derivatives': '극한과 미분 입문',
                        'Linear Inequalities': '일차부등식',
                        'Polynomials (Zeros and Coefficient Relations)': '다항식 II (영점·계수 관계)',
                        'Quadratic Equations': '이차방정식',
                    };
                    resolveUnitName = function (raw) {
                        var _a, _b;
                        var en = (_a = LEGACY_UNIT_ALIAS[raw]) !== null && _a !== void 0 ? _a : raw;
                        return (_b = UNIT_EN_TO_KO[en]) !== null && _b !== void 0 ? _b : en;
                    };
                    problems = {};
                    _c = 0, problemsSpec_2 = problemsSpec;
                    _l.label = 17;
                case 17:
                    if (!(_c < problemsSpec_2.length)) return [3 /*break*/, 20];
                    p = problemsSpec_2[_c];
                    unitName = resolveUnitName(p.unit);
                    u = units[unitName];
                    if (!u) {
                        console.warn("Unit not found: ".concat(p.unit, " \u2192 ").concat(unitName, " (skipping ").concat(p.source, ")"));
                        return [3 /*break*/, 19];
                    }
                    subUnitId = p.sub ? u.subs[p.sub] : null;
                    return [4 /*yield*/, prisma.problem.create({
                            data: {
                                source: p.source, unitId: u.id,
                                subUnitId: subUnitId,
                                difficulty: p.difficulty, body: p.body, answer: p.answer,
                                concept: (_j = CONCEPT_KO[p.source]) !== null && _j !== void 0 ? _j : null,
                                formula: (_k = FORMULA_KO[p.source]) !== null && _k !== void 0 ? _k : null,
                                hint: 'Open the AI Guide panel on the study page for step-by-step coaching.',
                            },
                        })];
                case 18:
                    created = _l.sent();
                    problems[p.source] = created.id;
                    _l.label = 19;
                case 19:
                    _c++;
                    return [3 /*break*/, 17];
                case 20:
                    // ===== 3-step MC (CONCEPT → PROCESS → ANSWER) — applied to the 7 featured problems only =====
                    console.log('🪜 Seeding problem steps + choices for featured problems...');
                    return [4 /*yield*/, (0, seed_steps_1.seedSteps)(prisma, problems)];
                case 21:
                    _l.sent();
                    // ===== Concept Lessons — preparatory concept lessons per NCERT 7~12 grade and chapter =====
                    console.log('📚 Seeding NCERT concept lessons (Class 7~12)...');
                    return [4 /*yield*/, (0, seed_concepts_1.seedConceptLessons)(prisma, units)];
                case 22:
                    _l.sent();
                    // Link legacy sample problems (Class 8/11) to chapters by source title match.
                    return [4 /*yield*/, (0, backfill_problem_lessons_1.backfillProblemLessons)(prisma)];
                case 23:
                    // Link legacy sample problems (Class 8/11) to chapters by source title match.
                    _l.sent();
                    // Per-chapter practice (3-step MC) from pre-extracted NCERT JSON — no LLM required.
                    return [4 /*yield*/, (0, seed_ncert_practice_1.seedNcertPracticeFromMmd)(prisma)];
                case 24:
                    // Per-chapter practice (3-step MC) from pre-extracted NCERT JSON — no LLM required.
                    _l.sent();
                    // =============================================================
                    //  Per-user cumulative data is NOT seeded.
                    //
                    //  Previously we pre-seeded demo attempts / wrongNotes / dailyActivity /
                    //  masterySnapshot / mockExamResult / weeklyReport so the dashboard would
                    //  not look empty — but that meant the seed user saw fake history they
                    //  never produced (hallucinated stats like "Accuracy 73%" or "Predicted
                    //  rank band 2").
                    //
                    //  Production policy:
                    //  - All user cumulative data must come from real usage only.
                    //  - The seed creates content only (Unit / SubUnit / Problem /
                    //    ProblemChoice / MockExam / ConceptLesson / ConceptStep).
                    //  - The seed user exists for the dev quick-login and starts with an empty account.
                    //
                    //  Idempotency — on re-seed, wipe any past fake data.
                    // =============================================================
                    return [4 /*yield*/, prisma.attempt.deleteMany({ where: { userId: user.id } })];
                case 25:
                    // =============================================================
                    //  Per-user cumulative data is NOT seeded.
                    //
                    //  Previously we pre-seeded demo attempts / wrongNotes / dailyActivity /
                    //  masterySnapshot / mockExamResult / weeklyReport so the dashboard would
                    //  not look empty — but that meant the seed user saw fake history they
                    //  never produced (hallucinated stats like "Accuracy 73%" or "Predicted
                    //  rank band 2").
                    //
                    //  Production policy:
                    //  - All user cumulative data must come from real usage only.
                    //  - The seed creates content only (Unit / SubUnit / Problem /
                    //    ProblemChoice / MockExam / ConceptLesson / ConceptStep).
                    //  - The seed user exists for the dev quick-login and starts with an empty account.
                    //
                    //  Idempotency — on re-seed, wipe any past fake data.
                    // =============================================================
                    _l.sent();
                    return [4 /*yield*/, prisma.wrongNote.deleteMany({ where: { userId: user.id } })];
                case 26:
                    _l.sent();
                    return [4 /*yield*/, prisma.dailyActivity.deleteMany({ where: { userId: user.id } })];
                case 27:
                    _l.sent();
                    return [4 /*yield*/, prisma.masterySnapshot.deleteMany({ where: { userId: user.id } })];
                case 28:
                    _l.sent();
                    return [4 /*yield*/, prisma.mockExamResult.deleteMany({ where: { userId: user.id } })];
                case 29:
                    _l.sent();
                    return [4 /*yield*/, prisma.weeklyReport.deleteMany({ where: { userId: user.id } })];
                case 30:
                    _l.sent();
                    return [4 /*yield*/, prisma.conceptProgress.deleteMany({ where: { userId: user.id } })];
                case 31:
                    _l.sent();
                    systemMockExams = [
                        { name: 'AI Diagnostic Mock', type: 'RECOMMENDED', totalProblems: 30, totalMinutes: 100 },
                        { name: 'Mini · per unit (Class 11)', type: 'MINI', totalProblems: 10, totalMinutes: 25 },
                        { name: 'Mini · per unit (Class 12)', type: 'MINI', totalProblems: 10, totalMinutes: 25 },
                        { name: 'Wrong-note Redo', type: 'WRONG_REDO', totalProblems: 15, totalMinutes: 40 },
                        { name: 'Board Simulation · Class 10', type: 'REAL', totalProblems: 30, totalMinutes: 100 },
                        { name: 'Board Simulation · Class 12', type: 'REAL', totalProblems: 30, totalMinutes: 100 },
                    ];
                    _d = 0, systemMockExams_1 = systemMockExams;
                    _l.label = 32;
                case 32:
                    if (!(_d < systemMockExams_1.length)) return [3 /*break*/, 36];
                    m = systemMockExams_1[_d];
                    return [4 /*yield*/, prisma.mockExam.findFirst({ where: { name: m.name } })];
                case 33:
                    exists = _l.sent();
                    if (!!exists) return [3 /*break*/, 35];
                    return [4 /*yield*/, prisma.mockExam.create({ data: m })];
                case 34:
                    _l.sent();
                    _l.label = 35;
                case 35:
                    _d++;
                    return [3 /*break*/, 32];
                case 36:
                    console.log("\u2705 Seed completed \u2014 ".concat(unit_enum_1.UNIT_NAMES.length, " units, ").concat(problemsSpec.length, " problems, ").concat(systemMockExams.length, " mock exams."));
                    console.log("\uD83D\uDC64 Seed user (empty account): ".concat(user.email));
                    console.log("\uD83D\uDCCA Grades: ".concat(Object.entries(unit_enum_1.GRADE_TO_UNITS).map(function (_a) {
                        var g = _a[0], u = _a[1];
                        return "".concat(g, "=").concat(u.length, " units");
                    }).join(', ')));
                    return [2 /*return*/];
            }
        });
    });
}
main().catch(function (e) { console.error(e); process.exit(1); }).finally(function () { return prisma.$disconnect(); });
