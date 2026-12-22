export const METRICS = {
  diagnostic_completed: { label: "Diagnostic completed", max: 1 },
  lessons_completed: { label: "Lessons completed", max: 10000 },
  topics_mastered: { label: "Topics mastered", max: 10000 },
  growth_points: { label: "Growth points", max: 100 },
  path_completed: { label: "Learning path completed", max: 1 },
};

export const IMAGE_TYPES = ["image/jpeg", "image/png"];
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

export function imageRejection(file) {
  if (!IMAGE_TYPES.includes(file?.type)) return "Choose a JPG or PNG image.";
  if (!file.size || file.size > MAX_IMAGE_BYTES) return "Choose an image between 1 byte and 2 MB.";
  return null;
}

export function criterionSentence(metric, target) {
  switch (metric) {
    case "diagnostic_completed": return "Students earn this achievement when they complete the diagnostic assessment.";
    case "lessons_completed": return `Students earn this achievement when they complete ${target} ${target === 1 ? "lesson" : "lessons"}.`;
    case "topics_mastered": return `Students earn this achievement when they master ${target} ${target === 1 ? "topic" : "topics"}.`;
    case "growth_points": return `Students earn this achievement when their mastery improves by ${target} ${target === 1 ? "point" : "points"}.`;
    case "path_completed": return "Students earn this achievement when they complete their learning path.";
    default: return "";
  }
}

export function validateRule({ name, description, metric, target, iconType, iconKey, image }) {
  if (!name.trim() || name.trim().length > 80) return "Enter an achievement name of 1 to 80 characters.";
  if (!description.trim() || description.trim().length > 300) return "Enter a description of 1 to 300 characters.";
  const limit = METRICS[metric]?.max;
  if (!limit || !Number.isInteger(Number(target)) || Number(target) < 1 || Number(target) > limit) {
    return `Enter a whole number between 1 and ${limit || 1}.`;
  }
  if (iconType === "image" && !image) return "Choose an achievement image.";
  if (iconType === "builtin" && !iconKey) return "Choose a built-in icon.";
  return null;
}

export function rulePayload(draft, id, path = null) {
  return {
    achievement_id: id,
    name: draft.name.trim(),
    description: draft.description.trim(),
    metric: draft.metric,
    target: Number(draft.target),
    icon_type: draft.iconType,
    icon_key: draft.iconType === "builtin" ? draft.iconKey : null,
    icon_path: draft.iconType === "image" ? path : null,
  };
}
