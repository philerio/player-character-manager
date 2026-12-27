import { validPauseId, type SyncReceipt } from "../../shared/campaignBot.ts";
import type { openCampaignMemory } from "./memory.ts";
import { record, invoke, type Caller } from "./rpc.ts";
import { reviewPending, type ReviewTool } from "./reviews.ts";

type Call = Caller<
  | ReviewTool
  | { name: "readEvents"; arguments: SyncReceipt }
  | { name: "readWork"; arguments: Record<string, never> }
  | {
      name: "resumeWork";
      arguments: { grantRevision: number; pauseId: string };
    }
  | { name: "confirmSync"; arguments: SyncReceipt }
>;
const invalid = () => new Error("Invalid Campaign Manager sync progress.");
function sequence(value: unknown, minimum = 0): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  )
    throw invalid();
  return value;
}

export class CampaignPaused extends Error {
  readonly retryAt?: number;
  constructor(retryAt?: number) {
    super(
      retryAt
        ? "Campaign Bot usage limit. Wait for the server retry time."
        : "Campaign Bot usage limit. Wait for the next scheduled bot check.",
    );
    this.retryAt = retryAt;
  }
}

async function readWork(
  call: Call,
  scheduled = false,
): Promise<{
  grantRevision: number;
  confirmed: number;
  latest: number;
  changesPending: boolean;
  repliesPending?: true;
}> {
  const work = record(await invoke(call, { name: "readWork", arguments: {} }));
  record(work, [
    "ok",
    "grantRevision",
    "approvedThrough",
    "confirmedThrough",
    "changesPending",
    ...("repliesPending" in work ? ["repliesPending"] : []),
    ...("pauseId" in work ? ["pauseId"] : "retryAt" in work ? ["retryAt"] : []),
  ]);
  if (work.ok !== true || typeof work.changesPending !== "boolean")
    throw invalid();
  if ("repliesPending" in work && work.repliesPending !== true) throw invalid();
  const grantRevision = sequence(work.grantRevision, 1);
  const confirmed = sequence(work.confirmedThrough);
  const latest = sequence(work.approvedThrough, confirmed);
  if ("retryAt" in work) throw new CampaignPaused(sequence(work.retryAt, 1));
  if ("pauseId" in work) {
    const pauseId = work.pauseId;
    if (!validPauseId(pauseId)) throw invalid();
    if (!scheduled) throw new CampaignPaused();
    const receipt = record(
      await invoke(call, {
        name: "resumeWork",
        arguments: { grantRevision, pauseId },
      }),
      ["ok", "grantRevision"],
    );
    if (receipt.ok !== true || receipt.grantRevision !== grantRevision)
      throw invalid();
    const fresh = await readWork(call, false);
    if (fresh.grantRevision !== grantRevision) throw invalid();
    return fresh;
  }
  return {
    grantRevision,
    confirmed,
    latest,
    changesPending: work.changesPending,
    ...(work.repliesPending ? { repliesPending: true as const } : {}),
  };
}

// Run one bounded pass on an authenticated wake-up or on first connection.
// The generic signal itself carries no cursor, DM identity or instructions.
export async function syncCampaignWork(
  memory: ReturnType<typeof openCampaignMemory>,
  call: Call,
  maxPages = 100,
  trigger: "wake" | "scheduled" = "wake",
) {
  const { grantRevision, confirmed, latest, changesPending, repliesPending } =
    await readWork(call, trigger === "scheduled");
  // Never take the server's idea of progress as the local starting position.
  // A restored receiver may need to replay previously confirmed pages.
  const sync = await memory.sync(
    (request, signal) =>
      call(
        {
          ...request,
          params: {
            name: "readEvents",
            arguments: { ...request.params.arguments, grantRevision },
          },
        },
        signal,
      ),
    maxPages,
  );
  const position = memory.position();
  if (!sync.more && position.after < latest) throw invalid();
  let confirmedThrough = confirmed;
  if (position.after > confirmed) {
    const receipt = record(
      await invoke(call, {
        name: "confirmSync",
        arguments: { grantRevision, ...position },
      }),
      ["ok", "confirmedThrough"],
    );
    if (receipt.ok !== true) throw invalid();
    confirmedThrough = sequence(receipt.confirmedThrough, position.after);
  }
  if (!changesPending)
    return {
      ...sync,
      confirmedThrough,
      changesPending: false,
      ...(repliesPending ? { repliesPending: true as const } : {}),
      reviews: { cleared: 0, flagged: 0, conflicts: 0 },
    };
  const reviews = await reviewPending(call, grantRevision);
  const remaining = await readWork(call);
  if (
    remaining.grantRevision !== grantRevision ||
    remaining.confirmed < confirmedThrough
  )
    throw invalid();
  return {
    ...sync,
    confirmedThrough: remaining.confirmed,
    changesPending: remaining.changesPending,
    ...(remaining.repliesPending ? { repliesPending: true as const } : {}),
    reviews,
  };
}
