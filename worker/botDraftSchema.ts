const id = { type: "string", minLength: 1, maxLength: 120 };
const title = { ...id, maxLength: 240 };
const body = { ...id, maxLength: 16000 };
const int = { type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER };
const positive = { ...int, minimum: 1 };
const object = (
  properties: Record<string, unknown>,
  required = Object.keys(properties),
) => ({ type: "object", additionalProperties: false, properties, required });
const fee = object({
  coins: object({ pp: int, gp: int, sp: int, cp: int }),
  destination: {
    oneOf: [id, { type: "null" }],
    description:
      "Receiving character purse account ID or null to remove payment from play.",
  },
  payee: {
    ...title,
    description:
      "Receiving character name, or Remove from play when destination is null.",
  },
});
const effect = object({
  hp: { type: "integer" },
  xp: { type: "integer" },
  slot: {
    type: "integer",
    minimum: 1,
    maximum: 3,
    description: "Class slot for XP loss. Use 1 otherwise.",
  },
});
const recipient = object(
  {
    characterId: id,
    playerId: id,
    outcome: { ...body, maxLength: 4000 },
    fee: { oneOf: [fee, { type: "null" }] },
    effect,
  },
  ["characterId", "playerId", "outcome", "fee"],
);
export const draftTool = {
  name: "prepareDraft",
  description:
    "Prepare one private proposal for the paired DM to edit and approve. Use only on their verified instruction. No delivery or game changes. Never include private source notes, hidden context or unsolicited actions. Use the current grantRevision and a unique commandId per proposal. Copy the matter id, revision, answerId, title and participants when resolving an existing ruling. Include every intended consequence explicitly. Use the latest incoming letter for a reply.",
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: object({
    grantRevision: positive,
    commandId: id,
    draft: {
      oneOf: [
        object({
          kind: { const: "letter" },
          characterId: id,
          playerId: id,
          subject: title,
          body,
          from: {
            oneOf: [
              object({ voice: { const: "dm" } }),
              object({ voice: { const: "npc" }, npcId: id }),
              object(
                {
                  voice: { const: "mask" },
                  name: id,
                  title: { ...title, maxLength: 160 },
                },
                ["voice", "name"],
              ),
            ],
          },
        }),
        object({
          kind: { const: "reply" },
          threadId: id,
          replyTo: positive,
          body,
        }),
        object({
          kind: { const: "announcement" },
          audience: {
            oneOf: [
              object({ all: { const: true } }),
              object({
                playerIds: {
                  type: "array",
                  items: id,
                  minItems: 1,
                  uniqueItems: true,
                },
              }),
            ],
          },
          subject: title,
          body,
        }),
        object(
          {
            kind: { const: "ruling" },
            title,
            matter: object({
              id,
              revision: int,
              answerId: { oneOf: [positive, { type: "null" }] },
            }),
            recipients: {
              type: "array",
              minItems: 1,
              maxItems: 12,
              items: recipient,
            },
          },
          ["kind", "title", "recipients"],
        ),
      ],
    },
  }),
};
