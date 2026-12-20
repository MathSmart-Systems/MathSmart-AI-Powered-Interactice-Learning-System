import React, { Suspense } from "react";

import { LearningHistoryTabs } from "./LearningHistoryTabs.jsx";

import { PROGRESS_STATE, readHistory, readProgress } from "../services/progress-data.js";
import { StudentProgressView } from "./StudentProgressView.jsx";
import { ProgressNoProfile, ProgressServiceError } from "./ProgressStates.jsx";

async function LearningHistory({ studentId }) {
  const initialPage = await readHistory("all", 1);
  return <LearningHistoryTabs studentId={studentId} initialPage={initialPage} />;
}

/**
 * Async Server Component that loads the authenticated student's progress
 * and resolves appropriate state views.
 */
export async function StudentProgress() {
  const result = await readProgress();

  if (result.state === PROGRESS_STATE.NO_PROFILE) {
    return <ProgressNoProfile />;
  }

  if (result.state === PROGRESS_STATE.ERROR) {
    // The transport already knows whether the session lapsed, the service was
    // unreachable, or the answer was unusable. Dropping `reason` here is what
    // made an expired sign-in tell the learner to check their network.
    return <ProgressServiceError reason={result.reason} />;
  }

  return (
    <StudentProgressView
      model={result.model}
      pathUnavailable={result.pathUnavailable}
    >
      <Suspense fallback={<p role="status" className="p-5 text-sm">Loading learning history...</p>}>
        <LearningHistory studentId={result.model.studentId} />
      </Suspense>
    </StudentProgressView>
  );
}
