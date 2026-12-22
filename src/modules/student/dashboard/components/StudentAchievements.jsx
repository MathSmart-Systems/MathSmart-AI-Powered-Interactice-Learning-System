"use client";

import { useEffect, useState } from "react";
import { CircleCheck, LockKeyhole } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { AchievementIcon, readAchievements } from "@/modules/shared/achievements";
import { EmptyNote, Section } from "./Section";

export function AchievementsSkeleton() {
  return (
    <Section id="achievements-heading" title="My achievements" description="Milestones you earn as you learn.">
      <p role="status" className="sr-only">Loading your achievements</p>
      <div aria-hidden="true" className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="h-44 animate-pulse rounded-xl border border-border bg-secondary motion-reduce:animate-none" />
        ))}
      </div>
    </Section>
  );
}

export function StudentAchievements() {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let disposed = false;
    let version = 0;
    async function load() {
      const requestVersion = ++version;
      const next = await readAchievements("/achievements/me");
      if (!disposed && version === requestVersion) setResult(next);
    }
    load();
    function onVisible() {
      if (document.visibilityState === "visible") load();
    }
    // App Router navigation remounts this component on the dashboard. The
    // visibility and pageshow handlers also refresh after restoring a page.
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", load);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", load);
    };
  }, [attempt]);

  if (!result) return <AchievementsSkeleton />;
  const rules = result.ok ? result.data : [];
  const earned = rules.filter((rule) => rule.earned).length;

  const progress = rules.length > 0 && (
    <div className="flex flex-col items-end gap-1">
      <p id="achievements-count" className="text-xs font-semibold text-primary">{earned} of {rules.length} earned</p>
      <progress
        aria-labelledby="achievements-count"
        value={earned}
        max={rules.length}
        className="h-1.5 w-36 overflow-hidden rounded-full bg-secondary [&::-webkit-progress-bar]:bg-secondary [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary [&::-moz-progress-bar]:bg-primary"
      />
    </div>
  );

  return (
    <Section id="achievements-heading" title="My achievements" description="Milestones you earn as you learn." headerContent={progress}>
      {!result.ok ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
          <p role="alert">Your achievements could not be loaded right now.</p>
          <Button size="sm" variant="outline" onClick={() => { setResult(null); setAttempt((value) => value + 1); }}>Try again</Button>
        </div>
      ) : rules.length === 0 ? (
        <EmptyNote>There are no achievements available yet.</EmptyNote>
      ) : (
        <ul className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
            {rules.map((rule) => (
              <li
                key={rule.achievement_id}
                className={`flex min-h-44 min-w-0 flex-col items-center gap-1.5 rounded-xl border bg-background p-3 text-center ${rule.earned && rule.icon_type === "image" ? "border-primary/45" : "border-border"}`}
              >
                <AchievementIcon achievement={rule} locked={!rule.earned} large />
                <h3 className="w-full break-words text-sm font-semibold leading-tight text-foreground">{rule.name}</h3>
                <p className="mb-1 w-full break-words text-xs leading-relaxed text-muted-foreground">{rule.description}</p>
                <Badge
                  variant="secondary"
                  className={`mt-auto ${rule.earned ? "bg-primary/10 text-primary" : "text-muted-foreground"}`}
                >
                  {rule.earned ? <CircleCheck aria-hidden="true" /> : <LockKeyhole aria-hidden="true" />}
                  {rule.earned ? "Earned" : "Locked"}
                </Badge>
              </li>
            ))}
        </ul>
      )}
    </Section>
  );
}
