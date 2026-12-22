"use client";

import { useState } from "react";
import { Award, BookOpen, Flag, Medal, Star, Target, TrendingUp, Trophy } from "lucide-react";
import { cn } from "cn";
import { achievementImageUrl } from "./api";

export const BUILTIN_ICONS = [
  { key: "flag", label: "Flag", Icon: Flag },
  { key: "book", label: "Book", Icon: BookOpen },
  { key: "award", label: "Award", Icon: Award },
  { key: "growth", label: "Growth", Icon: TrendingUp },
  { key: "trophy", label: "Trophy", Icon: Trophy },
  { key: "target", label: "Target", Icon: Target },
  { key: "star", label: "Star", Icon: Star },
  { key: "medal", label: "Medal", Icon: Medal },
];

/** Artwork is redundant with the adjacent achievement name and status. */
export function AchievementIcon({ achievement, previewUrl, locked = false, large = false }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const Icon = BUILTIN_ICONS.find(({ key }) => key === achievement.icon_key)?.Icon ?? Award;
  const url = achievement.icon_type === "image"
    ? previewUrl ?? achievementImageUrl(achievement.icon_path)
    : null;
  const showImage = url && failedUrl !== url;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative flex shrink-0 items-center justify-center overflow-hidden",
        showImage ? "rounded-md" : "rounded-full",
        large ? "size-19" : "size-11",
        !showImage && (locked ? "bg-secondary text-muted-foreground" : "bg-primary/10 text-primary"),
        large && !showImage && (locked ? "border border-border" : "border border-primary/20"),
      )}
    >
      {showImage ? (
        // The URL is a local blob or a storage URL derived from a validated object path.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt=""
          onError={() => setFailedUrl(url)}
          className={cn("size-full object-contain", locked && "grayscale")}
        />
      ) : (
        <>
          {large && (
            <span className="absolute inset-1.5 rounded-full border border-dashed border-current opacity-25" />
          )}
          <Icon className={large ? "size-8" : "size-6"} />
        </>
      )}
    </span>
  );
}
