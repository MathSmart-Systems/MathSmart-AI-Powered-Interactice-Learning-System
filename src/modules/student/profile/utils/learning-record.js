const BANDS = new Set(["mastered", "developing", "needs improvement"]);

function score(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100
    ? value
    : null;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function fraction(completed, total) {
  const numerator = count(completed);
  const denominator = count(total);
  return numerator !== null && denominator !== null && numerator <= denominator
    ? `${numerator} / ${denominator}`
    : "—";
}

export function formatLearningScore(value) {
  return value === null ? "—" : `${Math.round(value)}%`;
}

export function buildLearningRecord(progress, studentId) {
  if (!studentId || progress?.student_id !== studentId || !Array.isArray(progress.competencies)) {
    return null;
  }

  const growth = typeof progress.growth === "number" && Number.isFinite(progress.growth)
    ? Math.round(progress.growth)
    : null;
  const topics = progress.competencies.flatMap((entry) => {
    const name = entry?.competency_name;
    if (!entry?.competency_id || typeof name !== "string" || !name.trim()) return [];
    const band = typeof entry.mastery_band === "string" ? entry.mastery_band.trim().toLowerCase() : "";
    return [{
      id: entry.competency_id,
      name: name.trim(),
      score: score(entry.current_score),
      band: BANDS.has(band) ? band[0].toUpperCase() + band.slice(1) : "Not assessed",
    }];
  });

  return {
    diagnostic: formatLearningScore(score(progress.diagnostic_score)),
    mastery: formatLearningScore(score(progress.overall_mastery)),
    growth: growth === null ? "—" : `${growth > 0 ? "+" : ""}${growth}`,
    mastered: fraction(progress.competencies_mastered_count, progress.total_competencies_count),
    lessons: fraction(progress.modules_completed_count, progress.total_modules_count),
    topics,
  };
}
