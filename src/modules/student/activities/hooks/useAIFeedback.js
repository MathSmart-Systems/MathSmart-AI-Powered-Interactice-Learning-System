"use client";

import { useCallback, useRef, useState } from "react";

import { encourageStudent, explainIncorrectAnswer } from "../services/ai-assistance.js";

/**
 * Optional advisory AI feedback for the activity player.
 *
 * Everything here is best-effort: results are shown as advisory in the UI with
 * their provenance, failures resolve to `null`, and no deterministic score,
 * verdict or pass decision depends on anything this hook returns.
 */
export function useAIFeedback(questionId, answer, outcome) {
  const [analysis, setAnalysis] = useState(null);
  const [practiceTip, setPracticeTip] = useState(null);

  const activeRequest = useRef(null);
  const isCurrentAnswer =
    analysis !== null && analysis.questionId === questionId && analysis.answer === answer;
  const currentTip = outcome && practiceTip?.outcome === outcome ? practiceTip : null;

  /**
   * Ask for an advisory explanation of one incorrect answer. `questionId` and
   * the original answer identify a unique analysis. For a multiple-choice
   * question, only the selected choice's display text is sent as evidence.
   */
  const analyze = useCallback(
    async ({ questionId, questionText, answer, submittedAnswer, competencyId }) => {
      if (!questionId) return null;
      const previous = activeRequest.current;
      if (previous?.questionId === questionId && previous.answer === answer) return null;

      const request = { questionId, answer };
      activeRequest.current = request;
      setAnalysis({ ...request, loading: true, explanation: null });
      const explanation = await explainIncorrectAnswer({
        questionText: questionText ?? "",
        submittedAnswer,
        competencyId,
      });
      if (activeRequest.current === request) {
        setAnalysis({ ...request, loading: false, explanation });
      }
      return explanation;
    },
    [],
  );

  const clearAnalysis = useCallback(() => {
    activeRequest.current = null;
    setAnalysis(null);
  }, []);

  const encourage = useCallback(
    async ({ competencyId, score, masteryBand, displayContext }) => {
      if (!outcome) return null;
      const request = { outcome, loading: true, advice: null };
      setPracticeTip(request);
      const advice = await encourageStudent({
        competencyId,
        score,
        masteryBand,
        displayContext,
      }).catch(() => null);
      setPracticeTip((current) =>
        current === request ? { ...request, loading: false, advice } : current,
      );
      return advice;
    },
    [outcome],
  );

  return {
    explanation: isCurrentAnswer ? analysis.explanation : null,
    explanationLoading: isCurrentAnswer && analysis.loading,
    encouragement: currentTip?.advice ?? null,
    encouragementLoading: currentTip?.loading ?? false,
    analyze,
    clearAnalysis,
    encourage,
  };
}
