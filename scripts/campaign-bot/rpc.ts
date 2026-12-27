import { withBotDeadline } from "../../shared/botDeadline.ts";

// The trusted host supplies a paired, initialized transport. Request only
// the tools used by this routine. Never interpret display text as a decision.
export type Caller<Params> = (
  request: {
    jsonrpc: "2.0";
    id: string;
    method: "tools/call";
    params: Params;
  },
  signal?: AbortSignal,
) => Promise<unknown>;

const invalid = () =>
  new Error(
    "Invalid Campaign Manager response. Check the connector before resuming.",
  );
export function record(
  value: unknown,
  fields?: string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw invalid();
  if (
    fields &&
    (Object.keys(value).length !== fields.length ||
      fields.some((k) => !Object.hasOwn(value, k)))
  )
    throw invalid();
  return value as Record<string, unknown>;
}

export class ReviewChanged extends Error {}
export async function invoke<P extends { name: string }>(
  call: Caller<P>,
  params: P,
) {
  const id = crypto.randomUUID();
  const reply = record(
    await withBotDeadline(30_000, (signal) =>
      call({ jsonrpc: "2.0", method: "tools/call", id, params }, signal),
    ),
  );
  if (reply.jsonrpc !== "2.0" || reply.id !== id || "error" in reply)
    throw invalid();
  const result = record(reply.result);
  if (result.isError === true) {
    if (
      params.name === "reviewChange" &&
      result.structuredContent !== undefined
    ) {
      const data = record(result.structuredContent, ["ok", "code"]);
      if (data.ok === false && data.code === "review_changed")
        throw new ReviewChanged("Review changed.");
    }
    throw new Error(
      "Campaign Manager declined the sync. Check the source and permissions before resuming.",
    );
  }
  if ("isError" in result && result.isError !== false) throw invalid();
  return result.structuredContent;
}
