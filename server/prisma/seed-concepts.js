"use strict";
/**
 * Concept Lessons seed — seeds every NCERT 7~12 chapter as ConceptLesson + ConceptStep rows.
 *
 * Called at the end of main() in prisma/seed.ts:
 *   await seedConceptLessons(prisma, unitByName);
 *
 * Content sources:
 *   - Chapter metadata: src/common/curriculum/ncert-chapters.ts
 *   - Step content: src/common/curriculum/concept-content/*.ts
 *   - Sequencing policy: src/common/learning/concept-framework.ts (pickSequence)
 *
 * If a chapter has no matching content, a stub (HOOK + ABSTRACT + RETRIEVAL) is created
 * so the user can still navigate the full lesson tree.
 */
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
exports.seedConceptLessons = seedConceptLessons;
var ncert_chapters_1 = require("../src/common/curriculum/ncert-chapters");
var concept_content_1 = require("../src/common/curriculum/concept-content");
var concept_framework_1 = require("../src/common/learning/concept-framework");
// NCERT textbook excerpts — auto-extracted from the PDFs by scripts/extract-ncert-excerpts.py.
// Each chapter's introduction (10-18 lines) is stored as chapterCode → { excerpt, sourceLine, ... }.
// Appended to the abstract step's bodyEn so students see the original NCERT prose too.
// 54 of 79 chapters have excerpts (Class 9's 12 chapters are missing from the PDFs; a few others
// fail the extraction pattern). Missing chapters fall back to our own content only.
// eslint-disable-next-line @typescript-eslint/no-var-requires
var NCERT_EXCERPTS = require('../src/common/curriculum/concept-content/ncert-excerpts.json');
function seedConceptLessons(prisma, unitByName) {
    return __awaiter(this, void 0, void 0, function () {
        var lessons, steps, _i, NCERT_CHAPTERS_1, ch, content, unitKey, unitId, subUnitId, lesson, stepRecords, i, s;
        var _a, _b, _c, _d, _e, _f, _g, _h, _j;
        return __generator(this, function (_k) {
            switch (_k.label) {
                case 0:
                    lessons = 0;
                    steps = 0;
                    _i = 0, NCERT_CHAPTERS_1 = ncert_chapters_1.NCERT_CHAPTERS;
                    _k.label = 1;
                case 1:
                    if (!(_i < NCERT_CHAPTERS_1.length)) return [3 /*break*/, 8];
                    ch = NCERT_CHAPTERS_1[_i];
                    content = concept_content_1.CHAPTER_CONTENT[ch.chapterCode];
                    unitKey = unitByName[ch.titleKo] ? ch.titleKo : ((_a = ch.koUnit) !== null && _a !== void 0 ? _a : ch.titleKo);
                    unitId = (_c = (_b = unitByName[unitKey]) === null || _b === void 0 ? void 0 : _b.id) !== null && _c !== void 0 ? _c : null;
                    subUnitId = null;
                    return [4 /*yield*/, prisma.conceptLesson.upsert({
                            where: { chapterCode: ch.chapterCode },
                            update: {
                                ncertClass: ch.ncertClass,
                                chapterNumber: ch.chapterNumber,
                                titleKo: ch.titleKo, titleEn: ch.titleEn,
                                bigIdeaKo: ch.bigIdeaKo, bigIdeaEn: ch.bigIdeaEn,
                                estimatedMin: ch.estimatedMin,
                                cognitiveLoad: ch.cognitiveLoad,
                                prerequisiteCodes: ch.prerequisites,
                                unitId: unitId,
                                subUnitId: subUnitId,
                            },
                            create: {
                                ncertClass: ch.ncertClass,
                                chapterNumber: ch.chapterNumber,
                                chapterCode: ch.chapterCode,
                                titleKo: ch.titleKo, titleEn: ch.titleEn,
                                bigIdeaKo: ch.bigIdeaKo, bigIdeaEn: ch.bigIdeaEn,
                                estimatedMin: ch.estimatedMin,
                                cognitiveLoad: ch.cognitiveLoad,
                                prerequisiteCodes: ch.prerequisites,
                                unitId: unitId,
                                subUnitId: subUnitId,
                            },
                        })];
                case 2:
                    lesson = _k.sent();
                    lessons++;
                    return [4 /*yield*/, prisma.conceptStep.deleteMany({ where: { lessonId: lesson.id } })];
                case 3:
                    _k.sent();
                    stepRecords = buildSteps(content, ch.cognitiveLoad, ch.chapterCode);
                    i = 0;
                    _k.label = 4;
                case 4:
                    if (!(i < stepRecords.length)) return [3 /*break*/, 7];
                    s = stepRecords[i];
                    return [4 /*yield*/, prisma.conceptStep.create({
                            data: {
                                lessonId: lesson.id,
                                stepIndex: i + 1,
                                kind: s.kind,
                                titleKo: s.titleKo,
                                titleEn: s.titleEn,
                                bodyKo: s.bodyKo,
                                bodyEn: s.bodyEn,
                                visualType: (_d = s.visualType) !== null && _d !== void 0 ? _d : null,
                                visualUrl: (_e = s.visualUrl) !== null && _e !== void 0 ? _e : null,
                                misconception: (_f = s.misconception) !== null && _f !== void 0 ? _f : null,
                                workedSteps: (_g = s.workedSteps) !== null && _g !== void 0 ? _g : null,
                                retrievalCheck: (_h = s.retrievalCheck) !== null && _h !== void 0 ? _h : null,
                                reflectPrompts: (_j = s.reflectPrompts) !== null && _j !== void 0 ? _j : null,
                            },
                        })];
                case 5:
                    _k.sent();
                    steps++;
                    _k.label = 6;
                case 6:
                    i++;
                    return [3 /*break*/, 4];
                case 7:
                    _i++;
                    return [3 /*break*/, 1];
                case 8:
                    console.log("\uD83D\uDCDA ConceptLessons: ".concat(lessons, " lessons, ").concat(steps, " steps seeded."));
                    return [2 /*return*/];
            }
        });
    });
}
function buildSteps(content, cognitiveLoad, chapterCode) {
    var _a, _b, _c, _d, _e, _f;
    var ncert = NCERT_EXCERPTS[chapterCode];
    var seq = (0, concept_framework_1.pickSequence)(cognitiveLoad);
    var steps = [];
    for (var _i = 0, seq_1 = seq; _i < seq_1.length; _i++) {
        var bp = seq_1[_i];
        var labelKo = bp.labelKo;
        var labelEn = bp.labelEn;
        switch (bp.kind) {
            case 'HOOK': {
                var h = content === null || content === void 0 ? void 0 : content.hook;
                if (h)
                    steps.push(stepText(bp, h.ko, h.en));
                else
                    steps.push(stepText(bp, 'Motivation will be added soon.', 'Motivation will be added soon.'));
                break;
            }
            case 'CONCRETE': {
                var c = content === null || content === void 0 ? void 0 : content.concrete;
                if (c) {
                    steps.push(stepText(bp, c.ko, c.en, c.visual));
                }
                else if (content === null || content === void 0 ? void 0 : content.worked) {
                    // fallback: reuse the first line of the worked example as the concrete step,
                    // so every chapter has the same number of steps.
                    var first = content.worked.steps[0];
                    steps.push(stepText(bp, "Example: ".concat(content.worked.en, "\n\u2192 ").concat((_a = first === null || first === void 0 ? void 0 : first.math) !== null && _a !== void 0 ? _a : '', " ").concat((_b = first === null || first === void 0 ? void 0 : first.narrationEn) !== null && _b !== void 0 ? _b : ''), "Example: ".concat(content.worked.en, "\n\u2192 ").concat((_c = first === null || first === void 0 ? void 0 : first.math) !== null && _c !== void 0 ? _c : '', " ").concat((_d = first === null || first === void 0 ? void 0 : first.narrationEn) !== null && _d !== void 0 ? _d : '')));
                }
                else {
                    steps.push(stepText(bp, 'A concrete example will be added soon.', 'A concrete example will be added soon.'));
                }
                break;
            }
            case 'PICTORIAL': {
                var p = content === null || content === void 0 ? void 0 : content.pictorial;
                if (p) {
                    steps.push(stepText(bp, p.ko, p.en, p.visual));
                }
                else {
                    // Visualisation fallback — nudge the student to re-imagine abstract / worked content visually.
                    steps.push(stepText(bp, 'Picture this in your head — a diagram, number line, or graph. Sketching it makes the abstract step stick.', 'Picture this in your head — a diagram, number line, or graph. Sketching it makes the abstract step stick.'));
                }
                break;
            }
            case 'ABSTRACT': {
                var a = content === null || content === void 0 ? void 0 : content.abstract;
                // If a NCERT textbook excerpt exists, append it at the end of the abstract body so the
                // student sees the original alongside our explanation. Excerpts are English-only, so we
                // append the same English excerpt to the ko body too (labelled as the source text).
                var ncertBlock = (ncert === null || ncert === void 0 ? void 0 : ncert.excerpt)
                    ? "\n\n\uD83D\uDCD6 NCERT textbook \u00B7 Class ".concat(ncert.chapterNumber > 0 ? ncert.ncertClass.replace('CLASS_', '') : '', " \u00B7 \u00A7").concat(ncert.chapterNumber, ".1 Introduction\n").concat(ncert.excerpt)
                    : '';
                var koExtra = (ncert === null || ncert === void 0 ? void 0 : ncert.excerpt)
                    ? "\n\n\uD83D\uDCD6 NCERT textbook \u00A7".concat(ncert.chapterNumber, ".1 (source text)\n").concat(ncert.excerpt)
                    : '';
                if (a) {
                    steps.push(stepText(bp, a.ko + koExtra, a.en + ncertBlock));
                }
                else {
                    steps.push(stepText(bp, 'Formal definitions coming soon.' + koExtra, 'Formal definitions coming soon.' + ncertBlock));
                }
                break;
            }
            case 'WORKED_EXAMPLE': {
                var w = content === null || content === void 0 ? void 0 : content.worked;
                if (w) {
                    steps.push({
                        kind: 'WORKED_EXAMPLE',
                        titleKo: labelKo,
                        titleEn: labelEn,
                        bodyKo: w.ko,
                        bodyEn: w.en,
                        workedSteps: w.steps,
                    });
                }
                break;
            }
            case 'MISCONCEPTION': {
                var m = content === null || content === void 0 ? void 0 : content.misconception;
                if (m) {
                    steps.push({
                        kind: 'MISCONCEPTION',
                        titleKo: labelKo,
                        titleEn: labelEn,
                        bodyKo: "\u274C ".concat(m.wrongKo, "\n\n\uD83D\uDCA1 ").concat(m.whyKo, "\n\n\u2705 ").concat(m.correctKo),
                        bodyEn: "\u274C ".concat(m.wrongEn, "\n\n\uD83D\uDCA1 ").concat(m.whyEn, "\n\n\u2705 ").concat(m.correctEn),
                        misconception: m,
                    });
                }
                else {
                    // Fallback: generic meta-caution card. Keeps the step count consistent across chapters.
                    steps.push({
                        kind: 'MISCONCEPTION',
                        titleKo: labelKo,
                        titleEn: labelEn,
                        bodyKo: '🔍 Common pitfalls in this chapter\n' +
                            '\n' +
                            'Two failure modes show up the most:\n' +
                            '① memorising symbols without asking *why* they work,\n' +
                            '② grabbing the nearest-looking formula without checking its preconditions.\n' +
                            '\n' +
                            '💡 Take 30 seconds before solving: "Does this formula actually apply here?"',
                        bodyEn: '🔍 Common pitfalls in this chapter\n' +
                            '\n' +
                            'Two failure modes show up the most:\n' +
                            '① memorising symbols without asking *why* they work,\n' +
                            '② grabbing the nearest-looking formula without checking its preconditions.\n' +
                            '\n' +
                            '💡 Take 30 seconds before solving: "Does this formula actually apply here?"',
                        misconception: null,
                    });
                }
                break;
            }
            case 'RETRIEVAL': {
                var r = content === null || content === void 0 ? void 0 : content.retrieval;
                if (r) {
                    steps.push({
                        kind: 'RETRIEVAL',
                        titleKo: labelKo,
                        titleEn: labelEn,
                        bodyKo: r.promptKo,
                        bodyEn: r.promptEn,
                        retrievalCheck: {
                            prompt: { ko: r.promptKo, en: r.promptEn },
                            accept: r.accept,
                            hint: r.hintKo ? { ko: r.hintKo, en: (_e = r.hintEn) !== null && _e !== void 0 ? _e : r.hintKo } : null,
                            explain: r.explainKo
                                ? { ko: r.explainKo, en: (_f = r.explainEn) !== null && _f !== void 0 ? _f : r.explainKo }
                                : null,
                        },
                    });
                }
                else {
                    // Every lesson needs a RETRIEVAL step to be unlockable — fallback prompt.
                    steps.push({
                        kind: 'RETRIEVAL',
                        titleKo: labelKo,
                        titleEn: labelEn,
                        bodyKo: 'Write the core idea of this chapter in your own words.',
                        bodyEn: 'Write the core idea of this chapter in your own words.',
                        retrievalCheck: { prompt: { ko: '', en: '' }, accept: [], explain: null },
                    });
                }
                break;
            }
            case 'GUIDED_PRACTICE': {
                // Used only in DEEP_SEQUENCE. Fades a step out of the worked example as a fill-in.
                var w = content === null || content === void 0 ? void 0 : content.worked;
                if (w) {
                    steps.push({
                        kind: 'GUIDED_PRACTICE',
                        titleKo: labelKo,
                        titleEn: labelEn,
                        bodyKo: 'Fill the missing step below.',
                        bodyEn: 'Fill the missing step below.',
                        workedSteps: w.steps,
                    });
                }
                break;
            }
            case 'REFLECT': {
                var r = content === null || content === void 0 ? void 0 : content.reflect;
                steps.push({
                    kind: 'REFLECT',
                    titleKo: labelKo,
                    titleEn: labelEn,
                    bodyKo: 'Summarise today\'s big idea in one sentence.',
                    bodyEn: 'Summarise today\'s big idea in one sentence.',
                    reflectPrompts: r !== null && r !== void 0 ? r : {
                        promptsKo: ['How would you explain this to a friend?'],
                        promptsEn: ['How would you explain this to a friend?'],
                    },
                });
                break;
            }
        }
    }
    return steps;
}
function stepText(bp, ko, en, visual) {
    return {
        kind: bp.kind,
        titleKo: bp.labelKo,
        titleEn: bp.labelEn,
        bodyKo: ko,
        bodyEn: en,
        visualType: visual ? 'svg' : undefined,
        visualUrl: visual,
    };
}
