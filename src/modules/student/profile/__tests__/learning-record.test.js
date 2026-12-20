import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildLearningRecord } from "../utils/learning-record.js";

describe("learner mathematics record", () => {
  const progress = {
    student_id: "learner-1",
    diagnostic_score: 55,
    overall_mastery: 75,
    growth: 20,
    competencies_mastered_count: 2,
    total_competencies_count: 4,
    modules_completed_count: 2,
    total_modules_count: 6,
    competencies: [
      { competency_id: "fractions", competency_name: "Fractions", current_score: 60, mastery_band: "Developing" },
      { competency_id: "numbers", competency_name: "Whole numbers", current_score: 92, mastery_band: "Mastered" },
    ],
  };

  it("uses the API's scores, counts and individual bands", () => {
    assert.deepEqual(buildLearningRecord(progress, "learner-1"), {
      diagnostic: "55%",
      mastery: "75%",
      growth: "+20",
      mastered: "2 / 4",
      lessons: "2 / 6",
      topics: [
        { id: "fractions", name: "Fractions", score: 60, band: "Developing" },
        { id: "numbers", name: "Whole numbers", score: 92, band: "Mastered" },
      ],
    });
  });

  it("preserves zero scores and leaves missing or malformed evidence unanswered", () => {
    const record = buildLearningRecord({
      student_id: "learner-1",
      diagnostic_score: 0,
      overall_mastery: null,
      growth: -2.4,
      modules_completed_count: 3,
      total_modules_count: 2,
      competencies_mastered_count: 0,
      total_competencies_count: 0,
      competencies: [{ competency_id: "topic", competency_name: "Topic", current_score: null }],
    }, "learner-1");
    assert.equal(record.diagnostic, "0%");
    assert.equal(record.mastery, "—");
    assert.equal(record.growth, "-2");
    assert.equal(record.lessons, "—");
    assert.equal(record.mastered, "0 / 0");
    assert.equal(record.topics[0].band, "Not assessed");
  });

  it("rejects missing, foreign or malformed records", () => {
    assert.equal(buildLearningRecord(progress, "another-learner"), null);
    assert.equal(buildLearningRecord(progress, null), null);
    assert.equal(buildLearningRecord(null, "learner-1"), null);
    assert.equal(buildLearningRecord({ ...progress, competencies: null }, "learner-1"), null);
  });
});
