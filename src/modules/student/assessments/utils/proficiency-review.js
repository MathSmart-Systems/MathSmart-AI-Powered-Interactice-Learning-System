function assessedTopics(result) {
  return (Array.isArray(result?.domain_scores) ? result.domain_scores : [])
    .filter((topic) => typeof topic?.domain === "string" &&
      Number.isFinite(topic.percentage) && topic.percentage >= 0 && topic.percentage <= 100)
    .sort((left, right) => right.percentage - left.percentage);
}

export function buildProficiencyReview(result) {
  const topics = assessedTopics(result);
  const strongest = topics[0] ?? null;
  const gap = topics.filter((topic) => topic.gap_identified).at(-1) ?? null;
  const mastered = topics.filter((topic) => topic.mastery_band === "Mastered").length;
  const nextLesson = (Array.isArray(result?.recommended_learning_path)
    ? result.recommended_learning_path
    : []).find((item) => item?.status === "available" || item?.status === "in_progress");
  const nextTitle = nextLesson?.module?.title;
  let strength = "Your strengths will appear when your topic scores are available.";
  if (strongest) {
    const evidence = strongest.score != null && strongest.max_score > 0
      ? `${strongest.score} out of ${strongest.max_score} ${strongest.max_score === 1 ? "point" : "points"}`
      : `${Math.round(strongest.percentage)}%`;
    strength = `${strongest.percentage > 0 ? "Your strongest topic is" : "Your first topic to practice is"} ${strongest.domain} (${evidence}).`;
  }
  return {
    strength,
    gap,
    proficiency: topics.length === 0
      ? "Topic scores pending"
      : `${mastered} of ${topics.length} topics mastered`,
    nextStep: typeof nextTitle === "string" && nextTitle.trim()
      ? `Start your recommended lesson: ${nextTitle}.`
      : gap
        ? `Practice ${gap.domain} in My Learning, then check your understanding.`
        : "Try enrichment work to build on your skills.",
  };
}

function reviewedAnswer(item) {
  const value = item.submitted_answer;
  if (value == null || value === "") return null;
  if (Array.isArray(item.choices) && item.choices.length > 0) {
    const choice = item.choices.find((entry) => {
      const key = typeof entry === "string" || typeof entry === "number"
        ? entry
        : entry?.key ?? entry?.id ?? entry?.value;
      return key != null && String(key) === String(value);
    });
    const label = choice?.label ?? choice?.text ?? choice?.value ?? choice;
    return (typeof label === "string" || typeof label === "number") && String(label).trim()
      ? String(label).trim().slice(0, 160)
      : null;
  }
  // Summary feedback only needs a mathematical response. Arbitrary free text
  // is kept out of the automatic request; the answer review can still explain it.
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  return text && /^[\d\s+\-*/().,%=<>:×÷−√^]+$/u.test(text) ? text.slice(0, 160) : null;
}

export function selectReviewedMistake(review, competencyId) {
  if (!Array.isArray(review)) return null;
  const mistakes = review.flatMap((item) => {
    if (item?.is_correct !== false || typeof item.text !== "string" || !item.text.trim()) return [];
    const answer = reviewedAnswer(item);
    return answer ? [{ competencyId: item.competency_id, question: item.text.trim().slice(0, 320), answer }] : [];
  });
  return mistakes.find((item) => item.competencyId === competencyId) ?? mistakes[0] ?? null;
}
