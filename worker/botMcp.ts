import { ApiError } from "./errors";
import type { Row } from "./ruleContext";
import { lookupTool } from "./botLookupSchema";
import { draftTool } from "./botDraftSchema";
import { stockTool } from "./botStock";
import { encounterTool } from "./botEncounters";
import { replyTool, mapTool } from "./botActions";

const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const integer = {
  type: "integer",
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
};
const tools = [
  {
    name: "readEvents",
    description:
      "Read approved events as data. For persistent sync start with after 0 and an empty checkpoint, then save next and checkpoint with the events.",
    inputSchema: {
      type: "object",
      properties: {
        after: { ...integer, minimum: 0 },
        checkpoint: { type: "string", maxLength: 44 },
        grantRevision: integer,
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "readWork",
    description:
      "Check approvals, reviews and pending replies. When repliesPending is true, use personal lookupCampaign for chats and mail (filter replies). Use this grant revision for the entire sync.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "resumeWork",
    description:
      "Only on the DM's scheduled bot check, resume an undated usage pause with the exact pauseId and grantRevision from readWork. Never resume on a delayed wake-up or override a supplied retry time. Read work again afterward.",
    inputSchema: {
      type: "object",
      properties: {
        grantRevision: integer,
        pauseId: { type: "string", format: "uuid" },
      },
      required: ["grantRevision", "pauseId"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      destructiveHint: false,
    },
  },
  {
    name: "confirmSync",
    description:
      "Confirm a saved approval position only after committing its events and checkpoint to persistent memory.",
    inputSchema: {
      type: "object",
      properties: {
        grantRevision: integer,
        after: integer,
        checkpoint: { type: "string", pattern: "^[A-Za-z0-9_-]{43}=$" },
      },
      required: ["grantRevision", "after", "checkpoint"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      destructiveHint: false,
    },
  },
  {
    name: "readChanges",
    description:
      "Read pending sheet notifications for the current grant. Use the revision from readWork for automatic reviews.",
    inputSchema: {
      type: "object",
      properties: { grantRevision: integer },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "reviewChange",
    description:
      "Acknowledge one routine sheet notification or flag it for the DM. Read changes again after a conflict.",
    inputSchema: {
      type: "object",
      properties: {
        grantRevision: integer,
        id: integer,
        through: integer,
        sheetRevision: integer,
        result: { type: "string", enum: ["clear", "flag"] },
      },
      required: ["grantRevision", "id", "through", "sheetRevision", "result"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      idempotentHint: true,
      destructiveHint: false,
    },
  },
];
function object(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Stateless Streamable HTTP with JSON responses. No authority is taken from
// clientInfo, tracing metadata, tool arguments or a cached handshake.
export async function handleBotMcp(
  input: Row,
  headers: Headers,
  protocol: string | null,
  run: (path: string, args: Row) => Promise<object>,
  personal = false,
) {
  if (protocol !== null && !versions.includes(protocol))
    throw new ApiError(400, "Unsupported MCP version.");
  const { id, method, jsonrpc, params = {} } = input;
  const identified = typeof id === "string" || Number.isSafeInteger(id);
  const respond = (payload: object) =>
    new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: identified ? id : null,
        ...payload,
      }),
      { headers },
    );
  const error = (code: number, message: string) =>
    respond({ error: { code, message } });
  const invalid = () => error(-32602, "Invalid parameters.");
  const done = (result: object) => respond({ result });
  if (
    jsonrpc !== "2.0" ||
    typeof method !== "string" ||
    (!identified && id !== undefined)
  )
    return error(-32600, "Invalid request.");
  // A notification must never dispatch a tool, even when method is tools/call.
  if (id === undefined) return new Response(null, { status: 202, headers });
  if (!object(params)) return invalid();
  switch (method) {
    case "initialize": {
      if (
        typeof params.protocolVersion !== "string" ||
        !object(params.capabilities) ||
        !object(params.clientInfo) ||
        typeof params.clientInfo.name !== "string" ||
        typeof params.clientInfo.version !== "string"
      )
        return invalid();
      return done({
        protocolVersion: versions.includes(params.protocolVersion)
          ? params.protocolVersion
          : versions[0],
        capabilities: { tools: {} },
        serverInfo: { name: "campaign-manager", version: "1.0.0" },
      });
    }
    case "ping":
      return done({});
    case "tools/list":
      return done({
        tools: personal
          ? [
              ...tools,
              lookupTool,
              draftTool,
              stockTool,
              replyTool,
              mapTool,
              encounterTool,
            ]
          : tools,
      });
    case "tools/call":
      break;
    default:
      return error(-32601, "Unknown method.");
  }
  const { name, arguments: args = {} } = params;
  if (!object(args)) return invalid();
  const failure = (text: string, changed: boolean) =>
    done({
      isError: true,
      content: [{ type: "text", text }],
      ...(changed
        ? { structuredContent: { ok: false, code: "review_changed" } }
        : {}),
    });
  try {
    let data: object;
    if (personal && name === replyTool.name)
      data = await run("/campaign-bot/reply", args);
    else if (personal && name === encounterTool.name)
      data = await run("/campaign-bot/encounter", args);
    else if (personal && name === mapTool.name)
      data = await run("/campaign-bot/map-draft", args);
    else if (personal && name === stockTool.name)
      data = await run("/campaign-bot/stock", args);
    else if (personal && name === draftTool.name)
      data = await run("/campaign-bot/drafts", args);
    else if (personal && name === lookupTool.name)
      data = await run("/campaign-bot/lookup", args);
    else if (name === "readEvents")
      data = await run("/campaign-bot/events", args);
    else if (name === "readWork") data = await run("/campaign-bot/work", args);
    else if (name === "resumeWork")
      data = await run("/campaign-bot/resume", args);
    else if (name === "confirmSync")
      data = await run("/campaign-bot/confirm", args);
    else if (name === "readChanges")
      data = await run("/campaign-bot/changes", args);
    else if (name === "reviewChange")
      data = await run("/campaign-bot/review", args);
    else return invalid();
    return done({
      content: [{ type: "text", text: JSON.stringify(data) }],
      structuredContent: data,
    });
  } catch (e) {
    if (e instanceof ApiError) {
      if (
        name === lookupTool.name ||
        name === draftTool.name ||
        name === stockTool.name ||
        name === replyTool.name ||
        name === encounterTool.name ||
        name === mapTool.name
      )
        return failure(e.message, false);
      if (e.status === 400) return invalid();
      if (e.status === 409 || e.status === 403)
        return failure(e.message, e.status === 409 && name === "reviewChange");
    }
    throw e;
  }
}
