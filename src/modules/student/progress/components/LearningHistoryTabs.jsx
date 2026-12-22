"use client";

import { useRef, useState } from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

import { loadHistoryPage } from "../services/history-action.js";
import { FIELD_IDS, HISTORY_PAGE_SIZE, HISTORY_TAB_LIST, historyTabId } from "../utils/constants.js";
import { formatDate } from "../utils/progress-model.js";

const TYPE_LABELS = {
  lesson: "Lesson", unit_quiz: "Quiz", activity: "Activity",
  diagnostic: "Diagnostic", reassessment: "Reassessment",
};
const STATUS_LABELS = { submitted: "Submitted", scored: "Scored", completed: "Completed" };
const badgeStyle = "rounded-md border-primary/30 bg-primary/5 py-1 text-primary";

function HistoryTabList({ category, counts, select }) {
  const buttons = useRef([]);
  function moveFocus(event, index) {
    const length = HISTORY_TAB_LIST.length;
    const next = {
      ArrowLeft: (index + length - 1) % length, ArrowRight: (index + 1) % length,
      Home: 0, End: length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    buttons.current[next]?.focus();
    select(HISTORY_TAB_LIST[next].value);
  }
  return (
    <div role="tablist" aria-label="Learning history record type" className="flex flex-wrap gap-2">
      {HISTORY_TAB_LIST.map(({ value, label }, index) => (
        <Button key={value} type="button" role="tab" size="sm"
          variant={category === value ? "default" : "outline"}
          id={historyTabId(value)} aria-selected={category === value}
          aria-controls={FIELD_IDS.HISTORY_PANEL} tabIndex={category === value ? 0 : -1}
          ref={(node) => { buttons.current[index] = node; }}
          onKeyDown={(event) => moveFocus(event, index)} onClick={() => select(value)}>
          {label}{counts ? ` (${counts[value]})` : ""}
        </Button>
      ))}
    </div>
  );
}

function RecordList({ records }) {
  return (
    <table className="w-full border-collapse text-left text-sm">
      <caption className="sr-only">Learning records, newest first</caption>
      <thead className="sr-only bg-muted/55 text-xs text-muted-foreground sm:not-sr-only">
        <tr>
          {["Learning record", "Type", "Date", "Score", "Status"].map((heading) => (
            <th key={heading} scope="col" className="px-2.5 py-3 font-semibold">{heading}</th>
          ))}
        </tr>
      </thead>
      <tbody className="block sm:table-row-group">
        {records.map((record) => {
          const type = TYPE_LABELS[record.kind] ?? "Assessment";
          const status = record.kind === "activity" && record.status === "scored"
            ? "Completed" : STATUS_LABELS[record.status];
          const title = record.title || `${type} (title unavailable)`;
          const reportHref = record.status === "scored" &&
            (record.category === "assessments" || record.category === "quizzes")
            ? `/student/assessments/${encodeURIComponent(record.resource_id)}?attempt=${encodeURIComponent(record.id)}`
            : null;
          return (
            <tr key={`${record.category}-${record.id}`}
              className="grid grid-cols-2 gap-1.5 border-b border-border py-3 sm:table-row">
              <th scope="row" className="col-span-2 break-words text-left font-semibold sm:max-w-80 sm:px-2.5 sm:py-3">
                {reportHref ? (
                  <Link href={reportHref} className="text-primary underline-offset-4 hover:underline focus-visible:underline">
                    {title}
                  </Link>
                ) : title}
              </th>
              <td className="text-muted-foreground sm:px-2.5 sm:py-3 sm:text-foreground">{type}</td>
              <td className="sm:px-2.5 sm:py-3">
                <time dateTime={record.date}>{formatDate(record.date)}</time>
              </td>
              <td className="sm:px-2.5 sm:py-3">
                <span className="sm:hidden">Score </span>
                {record.score === null ? <><span aria-hidden="true">—</span><span className="sr-only">No score</span></> : `${record.score}%`}
              </td>
              <td className="sm:px-2.5 sm:py-3">
                <Badge variant="outline" className={badgeStyle}>{status}</Badge>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function PageControls({ page, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
  const startPage = Math.max(1, Math.min(page - 1, pages - 2));
  const visible = Array.from({ length: Math.min(pages, 3) }, (_, i) => startPage + i);
  const first = (page - 1) * HISTORY_PAGE_SIZE + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-xs text-muted-foreground">
        Showing {first}–{Math.min(page * HISTORY_PAGE_SIZE, total)} of {total} {total === 1 ? "record" : "records"}
      </p>
      <nav aria-label="Learning history pages" className="flex flex-wrap items-center gap-1.5">
        <Button type="button" size="sm" variant="outline" disabled={page === 1} onClick={() => onPage(page - 1)}>Previous</Button>
        {visible.map((number) => (
          <Button key={number} type="button" size="sm" variant={number === page ? "default" : "outline"}
            aria-label={`Page ${number}`} aria-current={number === page ? "page" : undefined}
            onClick={() => onPage(number)}>{number}</Button>
        ))}
        <Button type="button" size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next →</Button>
      </nav>
    </div>
  );
}

export function LearningHistoryTabs({ initialPage, studentId }) {
  const initial = initialPage?.student_id === studentId ? initialPage : null;
  const [result, setResult] = useState(initial);
  const [counts, setCounts] = useState(initial?.counts);
  const [category, setCategory] = useState("all");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);

  async function load(nextCategory, nextPage) {
    const id = ++requestId.current;
    setCategory(nextCategory);
    setPage(nextPage);
    setBusy(true);
    let answer = null;
    try {
      answer = await loadHistoryPage(nextCategory, nextPage);
    } catch {
      // A disconnected browser can fail before the server action is reached.
    }
    if (id !== requestId.current) return;
    const next = answer?.student_id === studentId ? answer : null;
    setResult(next);
    if (next) setCounts(next.counts);
    setBusy(false);
  }

  return (
    <section aria-labelledby="progress-history-heading" className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="progress-history-heading" className="font-display text-xl font-bold">Learning History</h2>
          <p className="mt-1 text-sm text-muted-foreground">All your completed lessons, practice activities, quizzes and assessments.</p>
        </div>
        {counts && <Badge variant="outline" className={badgeStyle}>{counts.all} {counts.all === 1 ? "record" : "records"}</Badge>}
      </header>
      <HistoryTabList category={category} counts={counts} select={(value) => { if (value !== category) load(value, 1); }} />
      <div id={FIELD_IDS.HISTORY_PANEL} role="tabpanel" aria-labelledby={historyTabId(category)}
        aria-busy={busy} tabIndex={0} className="min-w-0 space-y-3">
        {busy ? <p role="status" className="py-6 text-sm text-muted-foreground">Loading learning history…</p> :
          !result ? (
            <div className="space-y-2 py-4">
              <p role="alert" className="text-sm">Your learning history could not be loaded.</p>
              <Button type="button" size="sm" variant="outline" onClick={() => load(category, page)}>Try again</Button>
            </div>
          ) : result.records.length ? (
            <>
              <RecordList records={result.records} />
              <PageControls page={page} total={result.counts[category]} onPage={(number) => load(category, number)} />
            </>
          ) : (
            <div className="py-4 text-sm text-muted-foreground">
              <p role="status">{page > 1 ? "This page has no records." : category === "all" ? "Your completed work will appear here." : `No completed ${category} yet.`}</p>
              {page > 1 && <Button type="button" variant="outline" size="sm" onClick={() => load(category, 1)}>Back to page 1</Button>}
            </div>
          )}
      </div>
    </section>
  );
}
