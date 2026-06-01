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
exports.backfillProblemLessons = backfillProblemLessons;
/**
 * Link legacy seed problems to ConceptLessons by matching the chapter token in
 * Problem.source (e.g. "Class 11 · Sets · Q1" → titleEn "Sets").
 */
function backfillProblemLessons(prisma, opts) {
    return __awaiter(this, void 0, void 0, function () {
        function findLesson(source) {
            var parts = source.split('·').map(function (s) { return s.trim(); });
            var raw = (parts[1] || '').toLowerCase();
            if (!raw)
                return undefined;
            if (/[가-힣]/.test(raw))
                return undefined;
            if (titleToId.has(raw))
                return titleToId.get(raw);
            for (var _i = 0, lessons_2 = lessons; _i < lessons_2.length; _i++) {
                var l = lessons_2[_i];
                var t = l.titleEn.toLowerCase();
                if (t.includes(raw) || raw.includes(t))
                    return l.id;
            }
            var firstWord = raw.split(/\s+/)[0];
            for (var _a = 0, lessons_3 = lessons; _a < lessons_3.length; _a++) {
                var l = lessons_3[_a];
                var t = l.titleEn.toLowerCase();
                if (t.startsWith(firstWord))
                    return l.id;
            }
            return undefined;
        }
        var problems, lessons, titleToId, _i, lessons_1, l, linked, skipped, _a, problems_1, p, lessonId;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0:
                    console.log('🔗 Backfilling Problem.conceptLessonId by chapter name...');
                    return [4 /*yield*/, prisma.problem.findMany({
                            where: { conceptLessonId: null },
                            select: { id: true, source: true },
                        })];
                case 1:
                    problems = _b.sent();
                    return [4 /*yield*/, prisma.conceptLesson.findMany({
                            select: { id: true, titleEn: true, titleKo: true, chapterCode: true },
                        })];
                case 2:
                    lessons = _b.sent();
                    titleToId = new Map();
                    for (_i = 0, lessons_1 = lessons; _i < lessons_1.length; _i++) {
                        l = lessons_1[_i];
                        titleToId.set(l.titleEn.toLowerCase(), l.id);
                        titleToId.set(l.titleKo.toLowerCase(), l.id);
                    }
                    linked = 0;
                    skipped = 0;
                    _a = 0, problems_1 = problems;
                    _b.label = 3;
                case 3:
                    if (!(_a < problems_1.length)) return [3 /*break*/, 7];
                    p = problems_1[_a];
                    lessonId = findLesson(p.source || '');
                    if (!lessonId) return [3 /*break*/, 5];
                    return [4 /*yield*/, prisma.problem.update({
                            where: { id: p.id },
                            data: { conceptLessonId: lessonId },
                        })];
                case 4:
                    _b.sent();
                    linked++;
                    return [3 /*break*/, 6];
                case 5:
                    skipped++;
                    if (opts === null || opts === void 0 ? void 0 : opts.verbose)
                        console.log("  \u00B7 skip: ".concat(p.source));
                    _b.label = 6;
                case 6:
                    _a++;
                    return [3 /*break*/, 3];
                case 7:
                    console.log("\u2705 Backfill: ".concat(linked, " linked \u00B7 ").concat(skipped, " skipped (of ").concat(problems.length, ")"));
                    return [2 /*return*/, { linked: linked, skipped: skipped, total: problems.length }];
            }
        });
    });
}
