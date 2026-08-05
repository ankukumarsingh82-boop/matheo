// Vedora curriculum graph scaffold (Class 11)
// Import after loading public IDs from seeds. No student data in Neo4j.

// Constraints
CREATE CONSTRAINT concept_id IF NOT EXISTS FOR (c:Concept) REQUIRE c.conceptId IS UNIQUE;
CREATE CONSTRAINT skill_id IF NOT EXISTS FOR (s:Skill) REQUIRE s.skillId IS UNIQUE;
CREATE CONSTRAINT misc_id IF NOT EXISTS FOR (m:Misconception) REQUIRE m.misconceptionId IS UNIQUE;
CREATE CONSTRAINT lo_id IF NOT EXISTS FOR (l:LearningOutcome) REQUIRE l.loId IS UNIQUE;
CREATE CONSTRAINT chapter_code IF NOT EXISTS FOR (ch:Chapter) REQUIRE ch.chapterCode IS UNIQUE;

// Example pattern (load via neo4j-admin or LOAD CSV):
// LOAD CSV WITH HEADERS FROM 'file:///concepts.csv' AS row
// MERGE (c:Concept {conceptId: row.concept_id})
// SET c.code = row.concept_code, c.name = row.concept_name, c.bloom = row.bloom_level;

// Relationships:
// (Chapter)-[:CONTAINS {weight}]->(Concept)
// (Concept)-[:HAS_OUTCOME]->(LearningOutcome)
// (LearningOutcome)-[:HAS_SKILL]->(Skill)
// (Skill)-[:CAUSES]->(Misconception)
// (Skill)-[:BUILDS]->(Strength)
// (Concept)-[:PREREQUISITE_OF]->(Concept)
// (Chapter)-[:PREREQUISITE_OF]->(Chapter)
