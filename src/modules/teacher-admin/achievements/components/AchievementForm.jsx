"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ImagePlus, Shapes, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FormField } from "@/modules/shared";
import { AchievementIcon, BUILTIN_ICONS } from "@/modules/shared/achievements";
import { NATIVE_SELECT_CLASS } from "@/modules/shared/utils/native-select";
import { METRICS, criterionSentence, rulePayload, validateRule } from "../services/rules";
import { prepareImage, publishAchievement, uploadAchievementImage } from "../services/publish";

const INITIAL_DRAFT = {
  name: "",
  description: "",
  iconType: "builtin",
  iconKey: "flag",
  metric: "diagnostic_completed",
  target: "1",
};

export function AchievementForm({ onClose, onPublished }) {
  const [draft, setDraft] = useState(INITIAL_DRAFT);
  const [image, setImage] = useState(null);
  const [imageError, setImageError] = useState(null);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [pendingPayload, setPendingPayload] = useState(null);
  const inputRef = useRef(null);
  const nameRef = useRef(null);
  const submitting = useRef(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    nameRef.current?.focus();
    return () => { active.current = false; };
  }, []);

  useEffect(() => {
    const url = image?.url;
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [image]);

  function update(patch) {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  }

  async function chooseImage(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setReading(true);
    setImageError(null);
    const next = await prepareImage(file);
    if (!active.current) {
      if (next.url) URL.revokeObjectURL(next.url);
      return;
    }
    setReading(false);
    if (next.error) setImageError(next.error);
    else setImage(next);
  }

  const frozen = Boolean(pendingPayload);
  const busy = saving || reading;
  const limit = METRICS[draft.metric].max;

  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting.current || reading) return;
    const refusal = validateRule({ ...draft, image });
    if (refusal) {
      setError(refusal);
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError(null);
    let payload = pendingPayload;
    if (!payload) {
      let path = null;
      if (draft.iconType === "image") {
        const uploaded = await uploadAchievementImage(image.file);
        if (uploaded.error) {
          setError(uploaded.error);
          setSaving(false);
          submitting.current = false;
          return;
        }
        path = uploaded.path;
      }
      payload = rulePayload(draft, crypto.randomUUID(), path);
    }
    const result = await publishAchievement(payload);
    setSaving(false);
    submitting.current = false;
    if (result.ok) {
      onPublished(result.data);
    } else {
      setError(result.error);
      setPendingPayload(result.uncertain ? payload : null);
    }
  }

  return (
    <Card className="min-w-0 gap-4 border-border shadow-none">
      <CardHeader className="flex items-start justify-between gap-3 px-4 sm:px-6">
        <div>
          <CardTitle as="h2" className="font-display text-xl font-semibold">Create achievement</CardTitle>
          <CardDescription className="mt-1">Choose a rule based on learner records.</CardDescription>
        </div>
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Close creation form" onClick={() => onClose(Boolean(pendingPayload))} disabled={busy}>
          <X aria-hidden="true" />
        </Button>
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" aria-busy={busy}>
          <fieldset disabled={busy || frozen} className="flex min-w-0 flex-col gap-4">
            <FormField id="achievement-name" label="Achievement name" required>
              <Input ref={nameRef} required maxLength={80} value={draft.name} onChange={(event) => update({ name: event.target.value })} placeholder="e.g. Lesson Explorer" className="bg-background" />
            </FormField>
            <FormField id="achievement-description" label="Description" required>
              <Textarea required maxLength={300} value={draft.description} onChange={(event) => update({ description: event.target.value })} placeholder="e.g. Complete 3 lessons" rows={2} className="bg-background" />
            </FormField>
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-2 text-sm font-medium">Achievement icon</legend>
              <div className="grid grid-cols-1 gap-2 min-[480px]:grid-cols-2">
                <Button
                  type="button" variant="outline" aria-pressed={draft.iconType === "builtin"}
                  className={draft.iconType === "builtin" ? "border-primary bg-primary/10 text-primary" : ""}
                  onClick={() => { update({ iconType: "builtin" }); setImageError(null); }}
                >
                  <Shapes aria-hidden="true" /> Built-in icons
                </Button>
                <Button
                  type="button" variant="outline" aria-pressed={draft.iconType === "image"}
                  className={draft.iconType === "image" ? "border-primary bg-primary/10 text-primary" : ""}
                  onClick={() => update({ iconType: "image" })}
                >
                  <ImagePlus aria-hidden="true" /> Upload image
                </Button>
              </div>
              {draft.iconType === "builtin" ? (
                <>
                  <fieldset className="grid grid-cols-2 gap-1.5 min-[360px]:grid-cols-4">
                    <legend className="sr-only">Choose a built-in icon</legend>
                    {BUILTIN_ICONS.map(({ key, label, Icon }) => (
                      <label key={key} className="relative min-w-0 cursor-pointer">
                        <input
                          type="radio"
                          name="achievement-icon"
                          value={key}
                          checked={draft.iconKey === key}
                          onChange={() => update({ iconKey: key })}
                          className="peer sr-only"
                        />
                        <span className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border border-border bg-background px-1 py-2 text-xs font-medium peer-checked:border-primary peer-checked:bg-primary/10 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-60">
                          <Icon aria-hidden="true" className="size-5" /> {label}
                        </span>
                        {draft.iconKey === key && <Check aria-hidden="true" className="absolute right-1 top-1 size-3 text-primary" />}
                      </label>
                    ))}
                  </fieldset>
                  <div className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-background p-2">
                    <AchievementIcon achievement={{ icon_type: "builtin", icon_key: draft.iconKey }} />
                    <div className="min-w-0 flex-1 break-words">
                      <p className="text-sm font-semibold">{draft.name || "Achievement name"}</p>
                      <p className="text-xs text-muted-foreground">{draft.description || "Achievement description"}</p>
                    </div>
                    <span className="text-xs text-muted-foreground">Student badge preview</span>
                  </div>
                </>
              ) : (
                <>
                  <input ref={inputRef} type="file" className="sr-only" tabIndex={-1} aria-label="Achievement image file" accept="image/jpeg,image/png" onChange={chooseImage} />
                  <div className="rounded-md border border-dashed border-primary/50 bg-background p-3">
                    {image ? (
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="rounded-md border border-border bg-card p-1">
                          <AchievementIcon achievement={{ icon_type: "image" }} previewUrl={image.url} large />
                        </span>
                        <div className="min-w-0 flex-1 break-words">
                          <p className="text-sm font-semibold">{image.file.name}</p>
                          <p className="text-xs text-muted-foreground">{image.file.type === "image/png" ? "PNG" : "JPG"} · {image.width} × {image.height} px</p>
                          <div className="flex flex-wrap gap-3">
                            <Button type="button" variant="link" size="xs" className="px-0 underline" onClick={() => inputRef.current?.click()}>Replace image</Button>
                            <Button type="button" variant="link" size="xs" className="px-0 text-muted-foreground underline" onClick={() => { setImage(null); setImageError(null); }}>Remove</Button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <Button type="button" variant="outline" onClick={() => inputRef.current?.click()}>
                        <Upload aria-hidden="true" /> Choose image
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">JPG or PNG up to 2 MB. Square images look best.</p>
                  {reading && <p role="status" className="text-xs text-muted-foreground">Checking image…</p>}
                  {imageError && <p role="alert" className="text-sm text-destructive">{imageError}</p>}
                </>
              )}
            </fieldset>
            <FormField id="achievement-metric" label="Milestone type" required>
              <select className={NATIVE_SELECT_CLASS + " bg-background"} value={draft.metric} onChange={(event) => update({ metric: event.target.value, target: "1" })}>
                {Object.entries(METRICS).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </FormField>
            <FormField id="achievement-target" label="Required value" required>
              <Input type="number" min={1} max={limit} step={1} required readOnly={limit === 1} value={draft.target} onChange={(event) => update({ target: event.target.value })} className="bg-background" />
            </FormField>
          </fieldset>
          <div className="rounded-md bg-secondary p-3 text-sm">
            <p className="font-medium">Automatic awarding</p>
            <p className="mt-1 text-muted-foreground">{criterionSentence(draft.metric, Number(draft.target) || 1)}</p>
          </div>
          {error && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => onClose(Boolean(pendingPayload))}>Cancel</Button>
            <Button type="submit" disabled={busy}>{saving ? "Publishing…" : pendingPayload ? "Retry publication" : "Publish achievement"}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
