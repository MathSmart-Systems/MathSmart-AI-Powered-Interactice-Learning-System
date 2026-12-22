"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AchievementIcon, readAchievements } from "@/modules/shared/achievements";
import { AchievementForm } from "./AchievementForm";

export function AchievementManagement() {
  const [result, setResult] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const createButton = useRef(null);
  const version = useRef(0);

  const load = useCallback(async () => {
    const current = ++version.current;
    const next = await readAchievements("/teacher-admin/achievements");
    if (current === version.current) setResult(next);
  }, []);

  useEffect(() => {
    load();
    return () => { version.current += 1; };
  }, [load]);

  function closeForm(unconfirmed = false) {
    setFormOpen(false);
    if (unconfirmed) {
      setNotice("Publication could not be confirmed. Check the published achievements before trying again.");
      load();
    }
    requestAnimationFrame(() => createButton.current?.focus());
  }

  function published(rule) {
    setResult((current) => current?.ok
      ? { ok: true, data: [...current.data.filter((item) => item.achievement_id !== rule.achievement_id), rule] }
      : current);
    setNotice(`${rule.name} published. Students earn it when they meet the rule.`);
    closeForm();
    load();
  }

  return (
    <div className="flex flex-col gap-6 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">Teacher / Administrator workspace</p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Achievement management
          </h1>
          <p className="mt-2 max-w-prose text-sm text-muted-foreground">
            Set clear milestones that celebrate progress across Grade 6 mathematics.
          </p>
        </div>
        <Button ref={createButton} onClick={() => { setFormOpen(true); setNotice(""); }} disabled={formOpen}>
          <Plus aria-hidden="true" /> Create achievement
        </Button>
      </header>

      {notice && (
        <p role="status" className="rounded-md border border-primary/25 bg-primary/5 px-4 py-3 text-sm text-primary">
          {notice}
        </p>
      )}

      <div className={`grid items-start gap-5 ${formOpen ? "xl:grid-cols-[1.08fr_1fr]" : ""}`}>
        <Card className="min-w-0 gap-4 border-border shadow-none">
          <CardHeader className="px-4 sm:px-6">
            <CardTitle as="h2" className="font-display text-xl font-semibold">Published achievements</CardTitle>
            <CardDescription>Students earn these automatically when their learning records meet the rule.</CardDescription>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            {!result ? (
              <div role="status" className="flex flex-col gap-3">
                <span className="sr-only">Loading achievements</span>
                {Array.from({ length: 5 }, (_, index) => <div key={index} className="h-12 animate-pulse rounded-md bg-secondary motion-reduce:animate-none" />)}
              </div>
            ) : !result.ok ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="alert" className="text-sm text-muted-foreground">Achievements could not be loaded.</p>
                <Button type="button" size="sm" variant="outline" onClick={() => { setResult(null); load(); }}>Try again</Button>
              </div>
            ) : !result.data.length ? (
              <p className="rounded-md border border-dashed border-border bg-background p-4 text-center text-sm text-muted-foreground">No achievements have been published yet.</p>
            ) : (
              <ul className="divide-y divide-border border-t border-border">
                {result.data.map((rule) => (
                  <li className="flex flex-wrap items-center gap-3 py-3" key={rule.achievement_id}>
                    <AchievementIcon achievement={rule} />
                    <div className="min-w-0 flex-1 break-words">
                      <p className="text-sm font-semibold text-foreground">{rule.name}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{rule.description}</p>
                    </div>
                    <Badge variant="ghost" className="text-primary">Published</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        {formOpen && <AchievementForm onClose={closeForm} onPublished={published} />}
      </div>
    </div>
  );
}
