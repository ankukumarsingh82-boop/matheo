-- Physics ontology extensions: subject on chapters, sub-concepts, formulas,
-- representations, relations, skill triggers, and misconception diagnostics.

ALTER TABLE "ontology_chapters" ADD COLUMN "subject" TEXT NOT NULL DEFAULT 'math';
CREATE INDEX "ontology_chapters_subject_grade_idx" ON "ontology_chapters"("subject", "grade");

ALTER TABLE "ontology_skills" ALTER COLUMN "lo_id" DROP NOT NULL;
ALTER TABLE "ontology_skills" ALTER COLUMN "lo_code" DROP NOT NULL;

ALTER TABLE "ontology_skills" ADD COLUMN "subconcept_id" TEXT;
ALTER TABLE "ontology_skills" ADD COLUMN "skill_type" TEXT;
ALTER TABLE "ontology_skills" ADD COLUMN "observable_action" TEXT;
ALTER TABLE "ontology_skills" ADD COLUMN "skill_triggers" JSONB;

CREATE TABLE "ontology_subconcepts" (
    "subconcept_id" TEXT NOT NULL,
    "subconcept_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "concept_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "ontology_subconcepts_pkey" PRIMARY KEY ("subconcept_id")
);

CREATE UNIQUE INDEX "ontology_subconcepts_subconcept_code_key" ON "ontology_subconcepts"("subconcept_code");
CREATE INDEX "ontology_subconcepts_concept_id_idx" ON "ontology_subconcepts"("concept_id");

ALTER TABLE "ontology_subconcepts" ADD CONSTRAINT "ontology_subconcepts_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "ontology_skills_subconcept_id_idx" ON "ontology_skills"("subconcept_id");
ALTER TABLE "ontology_skills" ADD CONSTRAINT "ontology_skills_subconcept_id_fkey" FOREIGN KEY ("subconcept_id") REFERENCES "ontology_subconcepts"("subconcept_id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ontology_misconceptions" ADD COLUMN "correct_principle" TEXT;
ALTER TABLE "ontology_misconceptions" ADD COLUMN "diagnostic_trigger" JSONB;
ALTER TABLE "ontology_misconceptions" ADD COLUMN "primary_concept_id" TEXT;
CREATE INDEX "ontology_misconceptions_primary_concept_id_idx" ON "ontology_misconceptions"("primary_concept_id");
ALTER TABLE "ontology_misconceptions" ADD CONSTRAINT "ontology_misconceptions_primary_concept_id_fkey" FOREIGN KEY ("primary_concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "ontology_formulas" (
    "formula_id" TEXT NOT NULL,
    "formula_code" TEXT NOT NULL,
    "concept_id" TEXT NOT NULL,
    "expression" TEXT NOT NULL,
    "variables" JSONB,
    "conditions" TEXT,
    "units" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "ontology_formulas_pkey" PRIMARY KEY ("formula_id")
);

CREATE UNIQUE INDEX "ontology_formulas_formula_code_key" ON "ontology_formulas"("formula_code");
CREATE INDEX "ontology_formulas_concept_id_idx" ON "ontology_formulas"("concept_id");
ALTER TABLE "ontology_formulas" ADD CONSTRAINT "ontology_formulas_concept_id_fkey" FOREIGN KEY ("concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ontology_representations" (
    "representation_id" TEXT NOT NULL,
    "representation_code" TEXT NOT NULL,
    "representation_type" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',

    CONSTRAINT "ontology_representations_pkey" PRIMARY KEY ("representation_id")
);

CREATE UNIQUE INDEX "ontology_representations_representation_code_key" ON "ontology_representations"("representation_code");

CREATE TABLE "ontology_skill_formulas" (
    "skill_id" TEXT NOT NULL,
    "formula_id" TEXT NOT NULL,

    CONSTRAINT "ontology_skill_formulas_pkey" PRIMARY KEY ("skill_id", "formula_id")
);

ALTER TABLE "ontology_skill_formulas" ADD CONSTRAINT "ontology_skill_formulas_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_formulas" ADD CONSTRAINT "ontology_skill_formulas_formula_id_fkey" FOREIGN KEY ("formula_id") REFERENCES "ontology_formulas"("formula_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ontology_skill_representations" (
    "skill_id" TEXT NOT NULL,
    "representation_id" TEXT NOT NULL,

    CONSTRAINT "ontology_skill_representations_pkey" PRIMARY KEY ("skill_id", "representation_id")
);

ALTER TABLE "ontology_skill_representations" ADD CONSTRAINT "ontology_skill_representations_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_representations" ADD CONSTRAINT "ontology_skill_representations_representation_id_fkey" FOREIGN KEY ("representation_id") REFERENCES "ontology_representations"("representation_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ontology_concept_relations" (
    "from_concept_id" TEXT NOT NULL,
    "to_concept_id" TEXT NOT NULL,
    "relation_type" TEXT NOT NULL,

    CONSTRAINT "ontology_concept_relations_pkey" PRIMARY KEY ("from_concept_id", "to_concept_id", "relation_type")
);

CREATE INDEX "ontology_concept_relations_to_concept_id_idx" ON "ontology_concept_relations"("to_concept_id");
ALTER TABLE "ontology_concept_relations" ADD CONSTRAINT "ontology_concept_relations_from_concept_id_fkey" FOREIGN KEY ("from_concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_concept_relations" ADD CONSTRAINT "ontology_concept_relations_to_concept_id_fkey" FOREIGN KEY ("to_concept_id") REFERENCES "ontology_concepts"("concept_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ontology_skill_relations" (
    "from_skill_id" TEXT NOT NULL,
    "to_skill_id" TEXT NOT NULL,
    "relation_type" TEXT NOT NULL,

    CONSTRAINT "ontology_skill_relations_pkey" PRIMARY KEY ("from_skill_id", "to_skill_id", "relation_type")
);

CREATE INDEX "ontology_skill_relations_to_skill_id_idx" ON "ontology_skill_relations"("to_skill_id");
ALTER TABLE "ontology_skill_relations" ADD CONSTRAINT "ontology_skill_relations_from_skill_id_fkey" FOREIGN KEY ("from_skill_id") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ontology_skill_relations" ADD CONSTRAINT "ontology_skill_relations_to_skill_id_fkey" FOREIGN KEY ("to_skill_id") REFERENCES "ontology_skills"("skill_id") ON DELETE CASCADE ON UPDATE CASCADE;
