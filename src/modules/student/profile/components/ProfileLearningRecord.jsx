import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileRetryButton } from "./ProfileRetryButton";
import { buildLearningRecord, formatLearningScore } from "../utils/learning-record";

function RecordCard({ children }) {
  return (
    <section aria-labelledby="profile-learning-record-heading">
      <Card>
        <CardHeader>
          <CardTitle as="h2" id="profile-learning-record-heading" className="font-display text-xl font-semibold">
            My mathematics proficiency
          </CardTitle>
          <CardDescription>Your current learning record, based on your completed work.</CardDescription>
        </CardHeader>
        {children}
      </Card>
    </section>
  );
}

function Metric({ label, value, detail }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-background p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>
        <p className="mt-1 font-display text-2xl font-semibold tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
      </dd>
    </div>
  );
}

export function ProfileLearningRecordSkeleton() {
  return (
    <RecordCard>
      <CardContent className="space-y-4" aria-busy="true">
        <p role="status" className="sr-only">Loading your mathematics progress</p>
        <div aria-hidden="true" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="h-24 rounded-xl bg-muted motion-safe:animate-pulse" />
          ))}
        </div>
      </CardContent>
    </RecordCard>
  );
}

export async function ProfileLearningRecord({ studentId, response }) {
  const result = await response;
  const record = result?.ok ? buildLearningRecord(result.data, studentId) : null;
  if (!record) {
    return (
      <RecordCard>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">Your mathematics progress could not be loaded.</p>
          <ProfileRetryButton />
        </CardContent>
      </RecordCard>
    );
  }

  return (
    <RecordCard>
      <CardContent className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Metric label="Diagnostic" value={record.diagnostic} detail="Starting score" />
          <Metric label="Current mastery" value={record.mastery} detail="Current score" />
          <Metric label="Growth" value={record.growth} detail="Percentage points" />
          <Metric label="Topics mastered" value={record.mastered} detail="Competencies" />
          <Metric label="Lessons complete" value={record.lessons} detail="Learning path" />
        </dl>
        <h3 className="text-sm font-semibold">Progress by topic</h3>
        {record.topics.length === 0 ? (
          <p className="text-sm text-muted-foreground">Your topic scores will appear after your first assessment.</p>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {record.topics.slice(0, 4).map((topic) => (
              <li key={topic.id} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_3rem_7.5rem]">
                <span className="min-w-0 break-words text-sm">{topic.name}</span>
                <span className="order-last col-span-2 h-2 overflow-hidden rounded-full bg-muted sm:order-none sm:col-span-1" aria-hidden="true">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${topic.score ?? 0}%` }} />
                </span>
                <span className="text-sm font-semibold tabular-nums">{formatLearningScore(topic.score)}</span>
                <span className="col-span-2 text-xs text-muted-foreground sm:col-span-1 sm:text-sm">{topic.band}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/student/progress" className="self-start text-sm font-semibold text-primary hover:underline">
          See full progress <span aria-hidden="true">→</span>
        </Link>
      </CardContent>
    </RecordCard>
  );
}
