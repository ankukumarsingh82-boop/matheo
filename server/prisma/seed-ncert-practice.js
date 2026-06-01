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
Object.defineProperty(exports, "__esModule", { value: true });
exports.NCERT_MMD_SOURCE_PREFIX = void 0;
exports.seedNcertPracticeFromMmd = seedNcertPracticeFromMmd;
/**
 * Deterministic NCERT practice problems from pre-extracted MMD JSON (no LLM).
 * Creates Problem + 3-step MC per chapter, linked via conceptLessonId.
 *
 * Skipped when SKIP_NCERT_PRACTICE=1 or JSON dir is missing.
 */
var fs = require("node:fs");
var path = require("node:path");
var ncert_practice_builder_1 = require("./lib/ncert-practice-builder");
var GRADES = [7, 8, 9, 10, 11, 12];
exports.NCERT_MMD_SOURCE_PREFIX = 'NCERT MMD';
var DEFAULT_PER_CHAPTER = 8;
var DEFAULT_CONCURRENCY = 4;
function runPool(items, concurrency, fn) {
    return __awaiter(this, void 0, void 0, function () {
        var cursor, workers;
        var _this = this;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    cursor = 0;
                    workers = Array.from({ length: Math.min(concurrency, items.length || 1) }, function () { return __awaiter(_this, void 0, void 0, function () {
                        var i;
                        return __generator(this, function (_a) {
                            switch (_a.label) {
                                case 0:
                                    i = cursor++;
                                    if (i >= items.length)
                                        return [2 /*return*/];
                                    return [4 /*yield*/, fn(items[i], i)];
                                case 1:
                                    _a.sent();
                                    _a.label = 2;
                                case 2: return [3 /*break*/, 0];
                                case 3: return [2 /*return*/];
                            }
                        });
                    }); });
                    return [4 /*yield*/, Promise.all(workers)];
                case 1:
                    _a.sent();
                    return [2 /*return*/];
            }
        });
    });
}
function mmdDir() {
    var _a;
    return ((_a = process.env.NCERT_MMD_DIR) !== null && _a !== void 0 ? _a : path.resolve(__dirname, '..', '..', 'scripts/ncert-pdf-extract/output/from_mmd'));
}
function loadGradeProblems(grade) {
    var _a;
    var filePath = path.join(mmdDir(), "grade-".concat(grade, ".problems.json"));
    if (!fs.existsSync(filePath)) {
        console.warn("  \u00B7 skip grade ".concat(grade, ": missing ").concat(filePath));
        return [];
    }
    var parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return (_a = parsed.problems) !== null && _a !== void 0 ? _a : [];
}
function seedNcertPracticeFromMmd(prisma, opts) {
    return __awaiter(this, void 0, void 0, function () {
        var dir, perChapter, wiped, batch, allRaw, _i, GRADES_1, g, byKey, _a, allRaw_1, r, k, lessons, titlesByClass, _b, lessons_1, l, created, skippedNoUnit, skippedNoRaw, tasks, _c, lessons_2, lesson, key, pool, sameClassTitles, _d, _e, item, concurrency, started, elapsed;
        var _this = this;
        var _f, _g, _h, _j, _k;
        return __generator(this, function (_l) {
            switch (_l.label) {
                case 0:
                    if (process.env.SKIP_NCERT_PRACTICE === '1') {
                        console.log('⏭️  SKIP_NCERT_PRACTICE=1 — skipping NCERT MMD practice seed');
                        return [2 /*return*/, { created: 0, skippedNoUnit: 0, skippedNoRaw: 0 }];
                    }
                    dir = mmdDir();
                    if (!fs.existsSync(dir)) {
                        console.warn("\u23ED\uFE0F  NCERT MMD dir not found (".concat(dir, ") \u2014 skipping practice seed"));
                        return [2 /*return*/, { created: 0, skippedNoUnit: 0, skippedNoRaw: 0 }];
                    }
                    perChapter = (_f = opts === null || opts === void 0 ? void 0 : opts.perChapter) !== null && _f !== void 0 ? _f : Number((_g = process.env.NCERT_PER_CHAPTER) !== null && _g !== void 0 ? _g : DEFAULT_PER_CHAPTER);
                    console.log("\uD83D\uDCD0 Seeding NCERT MMD practice (".concat(perChapter, "/chapter) from ").concat(dir, "..."));
                    wiped = 0;
                    _l.label = 1;
                case 1: return [4 /*yield*/, prisma.problem.findMany({
                        where: { source: { startsWith: exports.NCERT_MMD_SOURCE_PREFIX } },
                        select: { id: true },
                        take: 100,
                    })];
                case 2:
                    batch = _l.sent();
                    if (batch.length === 0)
                        return [3 /*break*/, 5];
                    return [4 /*yield*/, prisma.problem.deleteMany({ where: { id: { in: batch.map(function (b) { return b.id; }) } } })];
                case 3:
                    _l.sent();
                    wiped += batch.length;
                    if (wiped % 200 === 0)
                        console.log("  \u00B7 wipe progress: ".concat(wiped, "\u2026"));
                    _l.label = 4;
                case 4: return [3 /*break*/, 1];
                case 5:
                    console.log("  \u00B7 cleared ".concat(wiped, " prior ").concat(exports.NCERT_MMD_SOURCE_PREFIX, " problems"));
                    allRaw = [];
                    for (_i = 0, GRADES_1 = GRADES; _i < GRADES_1.length; _i++) {
                        g = GRADES_1[_i];
                        allRaw.push.apply(allRaw, loadGradeProblems(g));
                    }
                    console.log("  \u00B7 loaded ".concat(allRaw.length, " extracted problems"));
                    byKey = new Map();
                    for (_a = 0, allRaw_1 = allRaw; _a < allRaw_1.length; _a++) {
                        r = allRaw_1[_a];
                        k = "".concat(r.ncertClass, "__").concat(r.chapterNumber);
                        if (!byKey.has(k))
                            byKey.set(k, []);
                        byKey.get(k).push(r);
                    }
                    return [4 /*yield*/, prisma.conceptLesson.findMany({
                            select: {
                                id: true,
                                ncertClass: true,
                                chapterNumber: true,
                                titleEn: true,
                                unitId: true,
                                subUnitId: true,
                            },
                        })];
                case 6:
                    lessons = _l.sent();
                    titlesByClass = new Map();
                    for (_b = 0, lessons_1 = lessons; _b < lessons_1.length; _b++) {
                        l = lessons_1[_b];
                        if (!titlesByClass.has(l.ncertClass))
                            titlesByClass.set(l.ncertClass, []);
                        titlesByClass.get(l.ncertClass).push(l.titleEn);
                    }
                    created = 0;
                    skippedNoUnit = 0;
                    skippedNoRaw = 0;
                    tasks = [];
                    for (_c = 0, lessons_2 = lessons; _c < lessons_2.length; _c++) {
                        lesson = lessons_2[_c];
                        key = "".concat(lesson.ncertClass, "__").concat(lesson.chapterNumber);
                        pool = (_h = byKey.get(key)) !== null && _h !== void 0 ? _h : [];
                        if (pool.length === 0) {
                            skippedNoRaw++;
                            continue;
                        }
                        if (!lesson.unitId) {
                            skippedNoUnit++;
                            continue;
                        }
                        sameClassTitles = (_j = titlesByClass.get(lesson.ncertClass)) !== null && _j !== void 0 ? _j : [];
                        for (_d = 0, _e = pool.slice(0, perChapter); _d < _e.length; _d++) {
                            item = _e[_d];
                            tasks.push({ lesson: lesson, item: item, sameClassTitles: sameClassTitles });
                        }
                    }
                    concurrency = Number((_k = process.env.NCERT_SEED_CONCURRENCY) !== null && _k !== void 0 ? _k : DEFAULT_CONCURRENCY);
                    started = Date.now();
                    console.log("  \u00B7 inserting ".concat(tasks.length, " problems (concurrency=").concat(concurrency, ")..."));
                    return [4 /*yield*/, runPool(tasks, concurrency, function (task, index) { return __awaiter(_this, void 0, void 0, function () {
                            var ok, done, elapsed_1;
                            return __generator(this, function (_a) {
                                switch (_a.label) {
                                    case 0: return [4 /*yield*/, (0, ncert_practice_builder_1.createNcertMmdProblem)(prisma, task.lesson, task.item, task.sameClassTitles)];
                                    case 1:
                                        ok = _a.sent();
                                        if (ok)
                                            created++;
                                        else
                                            skippedNoUnit++;
                                        done = index + 1;
                                        if (done % 50 === 0 || done === tasks.length) {
                                            elapsed_1 = Math.round((Date.now() - started) / 1000);
                                            console.log("  \u00B7 progress ".concat(done, "/").concat(tasks.length, " (").concat(created, " created, ").concat(elapsed_1, "s)"));
                                        }
                                        return [2 /*return*/];
                                }
                            });
                        }); })];
                case 7:
                    _l.sent();
                    elapsed = Math.round((Date.now() - started) / 1000);
                    console.log("\u2705 NCERT MMD practice: ".concat(created, " problems in ").concat(elapsed, "s \u00B7 ").concat(skippedNoRaw, " chapters without JSON \u00B7 ").concat(skippedNoUnit, " skipped (no unitId)"));
                    return [2 /*return*/, { created: created, skippedNoUnit: skippedNoUnit, skippedNoRaw: skippedNoRaw }];
            }
        });
    });
}
