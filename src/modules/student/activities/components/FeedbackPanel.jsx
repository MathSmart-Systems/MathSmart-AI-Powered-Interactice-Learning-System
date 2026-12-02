"use client";

import { CheckCircle2, XCircle } from "lucide-react";

/** One verdict and one piece of feedback for the answer that was just checked. */
export function FeedbackPanel({ check = null, explanation = null, explanationLoading = false }) {
  const isCorrect = check?.isCorrect === true;
  const verdict = check ? (isCorrect ? "Correct!" : "Not quite yet.") : "";
  const tip = check && !isCorrect ? explanation?.text : null;
  const feedback = check?.feedback?.trim() || null;
  const message = tip || feedback || (isCorrect ? null : "Try a different answer.");
  const VerdictIcon = isCorrect ? CheckCircle2 : XCircle;

  return (
    <>
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {verdict}
      </p>
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {check && message ? (tip ? `AI tip: ${tip}` : message) : ""}
      </p>

      {check && (
        <section
          aria-label="Answer feedback"
          className={`flex items-start gap-2.5 border-l-[3px] px-4 py-3 ${
            isCorrect ? "border-primary bg-primary/5" : "border-destructive bg-destructive/5"
          }`}
        >
          <VerdictIcon
            aria-hidden="true"
            className={`mt-0.5 size-4 shrink-0 ${isCorrect ? "text-primary" : "text-destructive"}`}
          />
          <div className="min-w-0 space-y-1">
            <h3 className={`text-sm font-semibold ${isCorrect ? "text-primary" : "text-destructive"}`}>
              {verdict}
            </h3>
            {message && (
              <p className="text-sm leading-relaxed wrap-break-word text-foreground">
                {tip && (
                  <span
                    className="font-semibold"
                    title={[explanation.provider, explanation.model].filter(Boolean).join(" · ") || undefined}
                  >
                    AI tip:{" "}
                  </span>
                )}
                {message}
              </p>
            )}
            {!isCorrect && !feedback && !tip && explanationLoading && (
              <p className="text-xs text-muted-foreground">Looking for a tip…</p>
            )}
          </div>
        </section>
      )}
    </>
  );
}
