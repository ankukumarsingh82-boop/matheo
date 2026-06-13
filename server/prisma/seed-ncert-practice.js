"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.NCERT_MMD_SOURCE_PREFIX = void 0;
exports.countNcertPracticeSeedTargets = countNcertPracticeSeedTargets;
exports.seedNcertPracticeFromMmd = seedNcertPracticeFromMmd;
/**
 * Deterministic NCERT practice problems from pre-extracted MMD JSON (no LLM).
 * Creates Problem + 3-step MC per chapter, linked via conceptLessonId.
 *
 * Skipped when SKIP_NCERT_PRACTICE=1 or JSON dir is missing.
 */
const fs = require("node:fs");
const path = require("node:path");
const ncert_chapters_1 = require("../src/common/curriculum/ncert-chapters");
const ncert_practice_builder_1 = require("./lib/ncert-practice-builder");
const GRADES = [7, 8, 9, 10, 11, 12];
exports.NCERT_MMD_SOURCE_PREFIX = 'NCERT MMD';
const DEFAULT_MMD_DIR = path.resolve(__dirname, '..', '..', 'scripts/ncert-pdf-extract/output/from_mmd');
const DEFAULT_GRADE9_MMD_DIR = path.resolve(__dirname, '..', '..', 'scripts/ncert-pdf-extract/output/from_mmd_llm');
// 0 = seed every extracted problem in the chapter.
const DEFAULT_PER_CHAPTER = 0;
const DEFAULT_CONCURRENCY = 4;
const CURRENT_CHAPTER_CODE_BY_SLOT = new Map(ncert_chapters_1.NCERT_CHAPTERS.map((chapter) => [`${chapter.ncertClass}__${chapter.chapterNumber}`, chapter.chapterCode]));
async function runPool(items, concurrency, fn) {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, items.length || 1) }, async () => {
        for (;;) {
            const i = cursor++;
            if (i >= items.length)
                return;
            await fn(items[i], i);
        }
    });
    await Promise.all(workers);
}
function problemFileCandidates(grade) {
    const fileName = `grade-${grade}.problems.json`;
    if (process.env.NCERT_MMD_DIR) {
        return [path.join(process.env.NCERT_MMD_DIR, fileName)];
    }
    if (grade === 9) {
        return [
            path.join(DEFAULT_GRADE9_MMD_DIR, fileName),
            path.join(DEFAULT_MMD_DIR, fileName),
        ];
    }
    return [path.join(DEFAULT_MMD_DIR, fileName)];
}
function problemSourceLabel() {
    if (process.env.NCERT_MMD_DIR)
        return process.env.NCERT_MMD_DIR;
    return `${DEFAULT_MMD_DIR} (+ grade-9 from ${DEFAULT_GRADE9_MMD_DIR})`;
}
function loadGradeProblems(grade) {
    var _a;
    const filePath = problemFileCandidates(grade).find((candidate) => fs.existsSync(candidate));
    if (!filePath) {
        console.warn(`  · skip grade ${grade}: missing ${problemFileCandidates(grade).join(' | ')}`);
        return [];
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return (_a = parsed.problems) !== null && _a !== void 0 ? _a : [];
}
function normalizePerChapter(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return Number.MAX_SAFE_INTEGER;
    }
    return Math.max(1, Math.floor(value));
}
function perChapterLabel(value) {
    return value === Number.MAX_SAFE_INTEGER ? 'all' : String(value);
}
function loadAllExtractedProblems() {
    const allRaw = [];
    for (const g of GRADES)
        allRaw.push(...loadGradeProblems(g));
    return allRaw;
}
function buildProblemPool(allRaw) {
    const byKey = new Map();
    for (const problem of allRaw) {
        const key = `${problem.ncertClass}__${problem.chapterNumber}`;
        if (!byKey.has(key))
            byKey.set(key, []);
        byKey.get(key).push(problem);
    }
    return byKey;
}
function dedupeLessons(lessons) {
    const byKey = new Map();
    for (const lesson of lessons) {
        const key = `${lesson.ncertClass}__${lesson.chapterNumber}`;
        if (!byKey.has(key))
            byKey.set(key, []);
        byKey.get(key).push(lesson);
    }
    return Array.from(byKey.values())
        .map((group) => [...group].sort((a, b) => {
        const preferred = CURRENT_CHAPTER_CODE_BY_SLOT.get(`${a.ncertClass}__${a.chapterNumber}`);
        const preferredA = a.chapterCode === preferred ? 1 : 0;
        const preferredB = b.chapterCode === preferred ? 1 : 0;
        if (preferredA !== preferredB)
            return preferredB - preferredA;
        const hasUnitA = a.unitId ? 1 : 0;
        const hasUnitB = b.unitId ? 1 : 0;
        if (hasUnitA !== hasUnitB)
            return hasUnitB - hasUnitA;
        return a.chapterCode.localeCompare(b.chapterCode);
    })[0])
        .filter((lesson) => !!lesson);
}
async function loadSeedLessons(prisma) {
    const lessons = await prisma.conceptLesson.findMany({
        select: {
            id: true,
            chapterCode: true,
            ncertClass: true,
            chapterNumber: true,
            titleEn: true,
            unitId: true,
            subUnitId: true,
        },
    });
    return dedupeLessons(lessons);
}
async function countNcertPracticeSeedTargets(prisma, opts) {
    var _a, _b, _c;
    const perChapter = normalizePerChapter((_a = opts === null || opts === void 0 ? void 0 : opts.perChapter) !== null && _a !== void 0 ? _a : Number((_b = process.env.NCERT_PER_CHAPTER) !== null && _b !== void 0 ? _b : DEFAULT_PER_CHAPTER));
    const allRaw = loadAllExtractedProblems();
    const byKey = buildProblemPool(allRaw);
    const lessons = await loadSeedLessons(prisma);
    let expected = 0;
    for (const lesson of lessons) {
        const pool = (_c = byKey.get(`${lesson.ncertClass}__${lesson.chapterNumber}`)) !== null && _c !== void 0 ? _c : [];
        if (!pool.length || !lesson.unitId)
            continue;
        expected += Math.min(pool.length, perChapter);
    }
    return {
        expected,
        perChapter,
        totalRaw: allRaw.length,
        lessonCount: lessons.length,
    };
}
async function seedNcertPracticeFromMmd(prisma, opts) {
    var _a, _b, _c, _d, _e;
    if (process.env.SKIP_NCERT_PRACTICE === '1') {
        console.log('⏭️  SKIP_NCERT_PRACTICE=1 — skipping NCERT MMD practice seed');
        return { created: 0, updated: 0, skippedNoUnit: 0, skippedNoRaw: 0 };
    }
    const perChapter = normalizePerChapter((_a = opts === null || opts === void 0 ? void 0 : opts.perChapter) !== null && _a !== void 0 ? _a : Number((_b = process.env.NCERT_PER_CHAPTER) !== null && _b !== void 0 ? _b : DEFAULT_PER_CHAPTER));
    console.log(`📐 Seeding NCERT MMD practice (${perChapterLabel(perChapter)}/chapter) from ${problemSourceLabel()}...`);
    const allRaw = loadAllExtractedProblems();
    if (allRaw.length === 0) {
        console.warn('⏭️  No extracted NCERT MMD problems found — skipping practice seed');
        return { created: 0, updated: 0, skippedNoUnit: 0, skippedNoRaw: 0 };
    }
    console.log(`  · loaded ${allRaw.length} extracted problems`);
    const existing = await prisma.problem.count({
        where: { source: { startsWith: exports.NCERT_MMD_SOURCE_PREFIX } },
    });
    console.log(`  · preserving ${existing} existing ${exports.NCERT_MMD_SOURCE_PREFIX} problems and filling gaps`);
    const byKey = buildProblemPool(allRaw);
    const lessons = await loadSeedLessons(prisma);
    const titlesByClass = new Map();
    for (const l of lessons) {
        if (!titlesByClass.has(l.ncertClass))
            titlesByClass.set(l.ncertClass, []);
        titlesByClass.get(l.ncertClass).push(l.titleEn);
    }
    let created = 0;
    let updated = 0;
    let skippedNoUnit = 0;
    let skippedNoRaw = 0;
    const tasks = [];
    for (const lesson of lessons) {
        const key = `${lesson.ncertClass}__${lesson.chapterNumber}`;
        const pool = (_c = byKey.get(key)) !== null && _c !== void 0 ? _c : [];
        if (pool.length === 0) {
            skippedNoRaw++;
            continue;
        }
        if (!lesson.unitId) {
            skippedNoUnit++;
            continue;
        }
        const sameClassTitles = (_d = titlesByClass.get(lesson.ncertClass)) !== null && _d !== void 0 ? _d : [];
        for (const item of pool.slice(0, perChapter === Number.MAX_SAFE_INTEGER ? pool.length : perChapter)) {
            tasks.push({ lesson, item, sameClassTitles });
        }
    }
    const concurrency = Number((_e = process.env.NCERT_SEED_CONCURRENCY) !== null && _e !== void 0 ? _e : DEFAULT_CONCURRENCY);
    const started = Date.now();
    console.log(`  · inserting ${tasks.length} problems (concurrency=${concurrency})...`);
    await runPool(tasks, concurrency, async (task, index) => {
        const result = await (0, ncert_practice_builder_1.createNcertMmdProblem)(prisma, task.lesson, task.item, task.sameClassTitles);
        if (result === 'created')
            created++;
        else if (result === 'updated')
            updated++;
        else
            skippedNoUnit++;
        const done = index + 1;
        if (done % 50 === 0 || done === tasks.length) {
            const elapsed = Math.round((Date.now() - started) / 1000);
            console.log(`  · progress ${done}/${tasks.length} (${created} created, ${updated} updated, ${elapsed}s)`);
        }
    });
    const elapsed = Math.round((Date.now() - started) / 1000);
    console.log(`✅ NCERT MMD practice: ${created} created, ${updated} updated in ${elapsed}s · ${skippedNoRaw} chapters without JSON · ${skippedNoUnit} skipped (no unitId)`);
    return { created, updated, skippedNoUnit, skippedNoRaw };
}
