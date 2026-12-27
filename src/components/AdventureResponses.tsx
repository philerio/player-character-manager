import { useEffect, useState } from "react";
import { deadlineLabel } from "../../shared/worldClock";
import type {
  Participant,
  ResponseSummary,
  SceneProgress,
} from "../../shared/adventure";
import "./AdventureResponses.css";

// These are elapsed real hours, independent of the fictional scene date.
export function useResponseClock(nextDue?: number | null) {
  const [, refresh] = useState(0);
  const now = Date.now();
  useEffect(() => {
    if (!nextDue || nextDue <= Date.now()) return;
    const timer = window.setTimeout(
      () => refresh((n) => n + 1),
      Math.min(86400000, nextDue - Date.now() + 1),
    );
    return () => window.clearTimeout(timer);
  }, [nextDue, now >= Number(nextDue)]);
  return now;
}

export function ResponseLabel({
  summary,
  dm,
}: {
  summary: ResponseSummary;
  dm: boolean;
}) {
  const now = useResponseClock(summary.due);
  if (summary.lastPostAt !== null)
    return (
      <>
        {dm ? "Leader posted" : "Last post"} ·{" "}
        {deadlineLabel(undefined, summary.lastPostAt)}
      </>
    );
  return now >= summary.due ? (
    <span className="scene-overdue">
      {dm ? "Leader overdue" : "24 hours elapsed"}
    </span>
  ) : (
    <>
      {dm ? "Leader reply due" : "Reply due"} ·{" "}
      {deadlineLabel(undefined, summary.due)}
    </>
  );
}

export function SceneTracker({
  scene,
  members,
  dm,
  now,
}: {
  scene: SceneProgress;
  members: Participant[];
  dm: boolean;
  now: number;
}) {
  const { clock, leaderId } = scene;
  if (!clock) return null;
  const name = members.find((p) => p.id === leaderId)?.name ?? "Leader";
  const overdue = clock.lastPostAt === null && clock.due <= now;
  return (
    <details className="scene-tracker">
      <summary>
        {clock.lastPostAt !== null ? (
          <>
            {name} last posted · {deadlineLabel(undefined, clock.lastPostAt)}
          </>
        ) : overdue ? (
          <span className="scene-overdue">{name} · 24 hours elapsed</span>
        ) : (
          <>
            {dm ? "Waiting for " : "Reply as "}
            {name} · {deadlineLabel(undefined, clock.due)}
          </>
        )}
      </summary>
      <div>
        <p>{clock.question}</p>
        {clock.lastPostAt !== null && (
          <small>
            24-hour deadline · {deadlineLabel(undefined, clock.due)}
          </small>
        )}
        {dm && (
          <small>
            {clock.lastPostAt !== null
              ? "Review the conversation and rule when you’re ready."
              : overdue
                ? "You can rule now or wait for the leader."
                : "Only " + name + " needs to reply."}
          </small>
        )}
      </div>
    </details>
  );
}
