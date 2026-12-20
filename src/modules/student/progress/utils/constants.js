/**
 * Identifiers and static configuration for the Student Progress module.
 */

export const STUDENT_ROUTE = Object.freeze({
  DASHBOARD: "/student/dashboard",
  MY_LEARNING: "/student/my-learning",
  ACTIVITIES: "/student/activities",
  ASSESSMENTS: "/student/assessments",
  PROGRESS: "/student/progress",
  DIAGNOSTIC: "/student/assessments/diagnostic",
});

export const HISTORY_TAB_LIST = Object.freeze([
  { value: "all", label: "All" },
  { value: "lessons", label: "Lessons" },
  { value: "quizzes", label: "Quizzes" },
  { value: "activities", label: "Activities" },
  { value: "assessments", label: "Assessments" },
]);

export const HISTORY_PAGE_SIZE = 8;

export const FIELD_IDS = Object.freeze({
  HISTORY_PANEL: "progress-history-panel",
  RECOMMENDED_ACTION_BTN: "progress-recommended-action-btn",
  START_DIAGNOSTIC_BTN: "progress-start-diagnostic-btn",
  RETRY_PROGRESS_BTN: "progress-retry-btn",
  COMPETENCY_TABLE: "progress-competency-table",
});

/** The button id for a history tab, so the panel can point back at its tab. */
export function historyTabId(value) {
  return `tab-history-${value}-btn`;
}
