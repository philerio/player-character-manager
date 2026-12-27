import type {
  SceneTurn,
  SceneProgress,
  ResponseSummary,
  SceneInstruction,
} from "../shared/adventure";
import { ApiError } from "./errors";

export function turnStatement(
  db: D1Database,
  thread: string,
  revision: number,
  leaderId: string,
  turn: SceneInstruction,
) {
  const targets = turn.operation === "ask" || turn.askNext ? [leaderId] : [];
  return db
    .prepare(
      "INSERT INTO adventure_turns(thread,revision,operation,targets) VALUES(?,?,?,?)",
    )
    .bind(thread, revision, turn.operation, JSON.stringify(targets));
}

// Only the leader's login and the referee can see activity on the clock.
// A private post must never change a companion's view of the conversation.
const canSeeClock = `(?2 IS NULL OR (r.player_id=?2 AND EXISTS(
  SELECT 1 FROM notice_owners o WHERE o.character_id=r.character_id AND o.player_id=?2)))`;

export async function sceneProgress(
  db: D1Database,
  thread: string,
  viewer?: string,
): Promise<SceneProgress> {
  const row = await db
    .prepare(
      `SELECT l.character_id leaderId,1+(SELECT count(*) FROM adventure_turns
        WHERE thread=?1 AND operation='rule') number,
        r.question,r.due_ms due,r.last_post_ms lastPostAt
      FROM adventure_lines m JOIN adventure_leaders l ON l.opening=m.opening
      LEFT JOIN adventure_leader_clock r ON r.thread=m.thread AND ${canSeeClock}
      WHERE m.thread=?1 AND m.revision=1`,
    )
    .bind(thread, viewer ?? null)
    .first<{
      leaderId: string;
      number: number;
      question: string;
      due: number | null;
      lastPostAt: number | null;
    }>();
  if (!row) throw new ApiError(409, "The adventure leader is unavailable.");
  const { leaderId, number, question, due, lastPostAt } = row;
  return {
    leaderId,
    number,
    ...(due === null ? {} : { clock: { question, due, lastPostAt } }),
  };
}

export async function responseSummaries(
  db: D1Database,
  threads: string[],
  viewer?: string,
) {
  const summaries = new Map<string, ResponseSummary>();
  if (!threads.length) return summaries;
  const { results } = await db
    .prepare(
      `SELECT r.thread,r.due_ms due,r.last_post_ms lastPostAt FROM adventure_leader_clock r
   WHERE r.thread IN (SELECT value FROM json_each(?1)) AND ${canSeeClock}`,
    )
    .bind(JSON.stringify(threads), viewer ?? null)
    .all<ResponseSummary & { thread: string }>();
  for (const { thread, ...summary } of results) summaries.set(thread, summary);
  return summaries;
}

export function turnInfo(line: { operation?: string; targets?: string }) {
  return line.operation && line.targets
    ? {
        sceneTurn: {
          operation: line.operation as SceneTurn["operation"],
          targets: JSON.parse(line.targets) as string[],
        },
      }
    : {};
}

export async function nextTurn(
  db: D1Database,
  thread: string,
  revision: number,
  turn: SceneInstruction,
) {
  if (
    !turn ||
    !["ask", "rule"].includes(turn.operation) ||
    Object.keys(turn).some((key) => key !== "operation" && key !== "askNext") ||
    ("askNext" in turn &&
      turn.askNext !== undefined &&
      (turn.operation !== "rule" || typeof turn.askNext !== "boolean"))
  )
    throw new ApiError(400, "Choose a leader question or a ruling.");
  const scene = await sceneProgress(db, thread);
  const { clock } = scene;
  if (
    turn.operation === "rule" &&
    clock &&
    clock.lastPostAt === null &&
    clock.due > Date.now()
  )
    throw new ApiError(
      409,
      "Wait for the adventure leader to speak or for the 24 hours to pass.",
    );
  return turnStatement(db, thread, revision + 1, scene.leaderId, turn);
}
