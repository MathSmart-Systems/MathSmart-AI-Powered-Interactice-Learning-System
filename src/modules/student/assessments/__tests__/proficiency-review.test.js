import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildProficiencyReview, selectReviewedMistake } from "../utils/proficiency-review.js";
import { buildAssessmentFeedbackContext } from "../services/diagnostic-feedback.js";

describe("assessment proficiency review", () => {
  const result = {
    domain_scores: [
      { domain: "Whole numbers", competency_id: "numbers", percentage: 80, score: 4, max_score: 5, mastery_band: "Mastered" },
      { domain: "Fractions", competency_id: "fractions", percentage: 40, score: 2, max_score: 5, mastery_band: "Needs Improvement", gap_identified: true },
      { domain: "Decimals", competency_id: "decimals", percentage: 60, score: 3, max_score: 5, mastery_band: "Developing", gap_identified: true },
    ],
    recommended_learning_path: [
      { status: "locked", module: { title: "Decimals" } },
      { status: "available", module: { title: "Adding fractions" } },
    ],
  };

  it("identifies the strongest topic and weakest gap from official evidence", () => {
    const review = buildProficiencyReview(result);
    assert.equal(review.proficiency, "1 of 3 topics mastered");
    assert.match(review.strength, /Whole numbers \(4 out of 5 points\)/);
    assert.equal(review.gap.competency_id, "fractions");
    assert.match(review.nextStep, /Adding fractions/);
    assert.equal(result.domain_scores[1].percentage, 40);
  });

  it("does not invent a score or strength when evidence is missing", () => {
    assert.equal(buildProficiencyReview(null).proficiency, "Topic scores pending");
    assert.equal(buildProficiencyReview({ domain_scores: [] }).gap, null);
  });

  it("uses a marked incorrect choice from the weakest topic and preserves its wording", () => {
    const mistake = selectReviewedMistake([
      { competency_id: "numbers", is_correct: false, text: "Add 2 and 3", submitted_answer: "7" },
      { competency_id: "fractions", is_correct: false, text: "Add 1/2 and 1/4", submitted_answer: "b", choices: [{ key: "b", label: "2/6" }] },
      { competency_id: "fractions", is_correct: true, text: "Correct answer", submitted_answer: "4" },
    ], "fractions");
    assert.deepEqual(mistake, { competencyId: "fractions", question: "Add 1/2 and 1/4", answer: "2/6" });
    const context = buildAssessmentFeedbackContext({ domainScores: result.domain_scores, reviewedMistake: mistake });
    assert.match(context, /Recorded incorrect answer/);
    assert.match(context, /2\/6/);
    assert.ok(context.length <= 2000);
  });

  it("omits unanswered, unmarked and arbitrary free-text responses", () => {
    assert.equal(selectReviewedMistake([
      { is_correct: false, text: "Question", submitted_answer: null },
      { is_correct: null, text: "Question", submitted_answer: "4" },
      { is_correct: false, text: "Question", submitted_answer: "my personal details" },
    ], "fractions"), null);
  });

  it("recognizes plain-string and value-keyed choice formats", () => {
    assert.equal(selectReviewedMistake([
      { is_correct: false, text: "Choose a fraction", submitted_answer: "2/6", choices: ["2/6", "3/4"] },
    ]).answer, "2/6");
    assert.equal(selectReviewedMistake([
      { is_correct: false, text: "Choose the number", submitted_answer: "2", choices: [{ value: 2 }] },
    ]).answer, "2");
  });

  it("retains specific mistake evidence inside the context length limit", () => {
    const context = buildAssessmentFeedbackContext({
      domainScores: Array.from({ length: 50 }, (_, index) => ({ domain: `Topic ${index} ${"a".repeat(80)}`, percentage: 20 })),
      reviewedMistake: { question: "Add 1/2 and 1/4", answer: "2/6" },
    });
    assert.ok(context.length <= 2000);
    assert.match(context, /submitted answer "2\/6"/);
  });
});
