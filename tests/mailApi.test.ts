import { expect, it, vi } from "vitest";
import { requestCampaign } from "../src/app/transport";
import { operations } from "../shared/apiContracts";
import type { ApiAction, ApiResult } from "../shared/apiTypes";

function request(action: ApiAction, input: object, result: unknown) {
  return requestCampaign(
    "https://campaign.example.test/",
    { method: "POST", body: JSON.stringify({ action, ...input }) },
    vi
      .fn()
      .mockResolvedValue(Response.json({ ok: true, ...(result as object) })),
  );
}
const row = {
  threadId: "road",
  kind: "letter" as const,
  subject: "Road",
  identity: { voice: "character" as const, characterId: "mine" },
  sender: { name: "Sage" },
  messageId: 4,
  sentMs: 14,
  delivery: { deliveredMs: 15, version: 1, read: false, archived: false },
};
const page: ApiResult<"mail.inbox"> = {
  ok: true,
  items: [row],
  folder: "inbox",
};
it("05.9 rejects leaked or malformed schedule information", async () => {
  const schedule = { state: "scheduled", version: 1, dueMs: 25, changedMs: 14 };
  const sender = { ...row, delivery: undefined, schedule };
  const list = (item: unknown) =>
    request(
      "mail.inbox",
      { folder: "scheduled" },
      { folder: "scheduled", items: [item] },
    );
  await list(sender);
  for (const bad of [
    undefined,
    { ...schedule, dueMs: 1 },
    { ...schedule, version: 0 },
    { ...schedule, state: "released", deliveredCount: 1 },
    { ...schedule, author: "secret" },
  ])
    await expect(list({ ...sender, schedule: bad })).rejects.toMatchObject({
      code: "validation",
    });
  await expect(
    request("mail.inbox", {}, { ...page, items: [{ ...row, schedule }] }),
  ).rejects.toMatchObject({ code: "validation" });
  await expect(
    request(
      "mail.schedule",
      { messageId: 4, expectedVersion: 1 },
      { messageId: 4, version: 3 },
    ),
  ).rejects.toMatchObject({ code: "validation" });
});
it("checks message privacy and page boundaries before passing data to the inbox", async () => {
  expect(await (await request("mail.inbox", {}, page)).json()).toEqual(page);
  for (const result of [
    { ...page, items: [{ ...row, body: "Private" }] },
    { ...page, items: [{ ...row, destination: { name: "Private" } }] },
    {
      ...page,
      items: [{ ...row, kind: "announcement", destination: { count: 4 } }],
    },
    {
      ...page,
      items: [{ ...row, sender: { ...row.sender, playerId: "unrelated" } }],
    },
    { ...page, items: [row, row] },
    { ...page, items: [{ ...row, delivery: undefined }] },
    { ...page, next: { time: 15, messageId: 4 } },
    { ...page, folder: "archived" },
  ])
    await expect(request("mail.inbox", {}, result)).rejects.toMatchObject({
      code: "validation",
    });
  await expect(
    request("mail.inbox", { forCharacter: "someone" }, page),
  ).rejects.toMatchObject({ code: "validation" });
});
it("limits sent mail to a recipient name for letters or a count for announcements", async () => {
  const sender = { ...row, delivery: undefined };
  const sent = (entry: object) =>
    request(
      "mail.inbox",
      { folder: "sent" },
      { folder: "sent", items: [entry] },
    );
  await sent({ ...sender, destination: { name: "Sage" } });
  await sent({ ...sender, kind: "announcement", destination: { count: 3 } });
  for (const invalid of [
    { ...sender, destination: { name: "Sage", playerId: "private" } },
    { ...sender, destination: { count: 2 } },
    { ...sender, kind: "announcement", destination: { name: "Sage" } },
    { ...sender, kind: "announcement", destination: { count: 0 } },
  ])
    await expect(sent(invalid)).rejects.toMatchObject({ code: "validation" });
});
it("rejects mismatched thread bodies, recipient confirmations and command results", async () => {
  const {
    threadId,
    subject,
    kind,
    identity,
    sender,
    messageId,
    sentMs,
    delivery,
  } = row;
  const message = {
    messageId,
    sentMs,
    sender,
    delivery,
    mine: false,
    body: "Hello",
  };
  const thread = { threadId, subject, kind, identity, messages: [message] };
  await request("mail.thread", { threadId }, thread);
  for (const [action, input, result] of [
    ["mail.thread", { threadId: "different" }, thread],
    [
      "mail.thread",
      { threadId },
      { ...thread, messages: [{ ...message, sourceId: "private" }] },
    ],
    [
      "mail.lookup",
      { name: "Robin" },
      { contact: { name: "Rook", confirmation: "x" } },
    ],
    ["mail.counts", {}, { unread: -1, version: 1 }],
    [
      "mail.counts",
      { afterAlert: 2 },
      {
        unread: 4,
        version: 9,
        alerts: { cursor: 2, eligible: true, banner: true },
      },
    ],
    [
      "mail.counts",
      { afterAlert: 0 },
      {
        unread: 1,
        version: 2,
        alerts: { cursor: 1, eligible: true, banner: true, body: "Hidden" },
      },
    ],
    [
      "mail.counts",
      { afterAlert: -1 },
      {
        unread: 2,
        version: 2,
        alerts: { cursor: 1, eligible: true, banner: false },
      },
    ],
    [
      "mail.preferences",
      {},
      { version: 1, cursor: 2, banners: true, topics: ["letters", "letters"] },
    ],
    [
      "mail.preferences",
      {},
      {
        version: 1,
        cursor: 2,
        banners: true,
        topics: ["letters"],
        otherPlayer: "private",
      },
    ],
    [
      "mail.preferences.save",
      { expectedVersion: 0, banners: true, topics: ["money"] },
      { version: 1, cursor: 0, banners: true, topics: ["training"] },
    ],
    [
      "mail.change",
      { messageId, expectedVersion: 1 },
      { messageId, version: 4 },
    ],
    [
      "mail.send",
      { commandId: "one" },
      { messageId, threadId, commandId: "two" },
    ],
  ] as const)
    await expect(request(action, input, result)).rejects.toMatchObject({
      code: "validation",
    });
});
it("05.7 checks the exact delivery and rejects private or invalid action data", async () => {
  const query = { messageId: 4, threadId: "request" };
  const status = { kind: "review", characterId: "mine", through: 3 };
  const valid = { ...query, status };
  await request("mail.notice", query, valid);
  for (const change of [
    { messageId: 3 },
    { threadId: "other" },
    { sourceId: "private" },
    { status: { ...status, privateNote: "hidden" } },
    { status: { ...status, through: 0 } },
    {
      status: {
        kind: "training",
        state: "active",
        courseId: "one",
        characterId: "mine",
        day: "invalid",
      },
    },
    { status: { kind: "info", outcome: "hidden" } },
    { status: { kind: "bill", characterId: "mine", bill: { id: "test" } } },
  ])
    await expect(
      request("mail.notice", query, { ...valid, ...change }),
    ).rejects.toMatchObject({ code: "validation" });
});
it("rejects private fields and oversized results in sender suggestions", async () => {
  const npc = { npcId: "abc", name: "Orla", title: "Sage", location: "Gate" };
  await request("mail.suggest", { query: "Or" }, { matches: [npc] });
  for (const matches of [
    [{ ...npc, grants: [] }],
    [{ ...npc, notes: "secret" }],
    Array(6).fill(npc),
  ])
    await expect(
      request("mail.suggest", { query: "Or" }, { matches }),
    ).rejects.toMatchObject({ code: "validation" });
});
it("rejects private NPC data, other characters' contacts and invalid decisions", async () => {
  const q = { characterId: "mine" },
    npc = { npcId: "g", name: "Aster", mode: "contact" };
  await request("mail.contacts", q, { ...q, contacts: [npc] });
  for (const bad of [
    { characterId: "other", contacts: [] },
    { ...q, contacts: [{ ...npc, location: "DM only" }] },
    { ...q, contacts: [{ ...npc, mode: "hidden" }] },
  ]) {
    await expect(request("mail.contacts", q, bad)).rejects.toMatchObject({
      code: "validation",
    });
  }
  const { identity, subject, threadId, kind } = row;
  const msg = {
    messageId: 4,
    sentMs: 14,
    sender: row.sender,
    mine: false,
    body: "Where?",
    delivery: row.delivery,
  };
  const form = { messageId: 4, choices: ["Here", "There"] };
  for (const decision of [
    { ...form, outcome: 2 },
    { ...form, internal: "private" },
    { ...form, choices: ["Here"] },
  ]) {
    await expect(
      request(
        "mail.thread",
        { threadId },
        { identity, subject, threadId, kind, decision, messages: [msg] },
      ),
    ).rejects.toMatchObject({ code: "validation" });
  }
});
it("treats lost lookups and reads as queries and leaves lost sends unconfirmed", async () => {
  for (const [action, operation] of Object.entries(operations).filter(
    ([name]) => name.startsWith("mail."),
  )) {
    const send = vi.fn().mockRejectedValue(new TypeError("lost connection"));
    expect(operation.method).toBe("POST");
    await expect(
      requestCampaign(
        "https://campaign.example.test/",
        { method: "POST", body: JSON.stringify({ action }) },
        send,
      ),
    ).rejects.toMatchObject({
      code: operation.effect === "command" ? "uncertain" : "offline",
    });
    expect(send).toHaveBeenCalledTimes(1);
  }
});
