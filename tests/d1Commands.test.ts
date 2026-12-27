import { afterEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { AppError } from "../src/app/errors";
const state = vi.hoisted(() => ({
  values: new Map<string, string>(),
  write: vi.fn(),
}));
vi.mock("../src/app/storage", () => ({
  appStorage: {
    getItem: (key: string) => state.values.get(key) || null,
    setItemDurably: (key: string, value: string) => {
      state.write();
      state.values.set(key, value);
    },
    removeItem: (key: string) => state.values.delete(key),
  },
}));
import { withD1Command } from "../src/app/d1Commands";
afterEach(() => {
  state.values.clear();
  state.write.mockReset();
  vi.unstubAllGlobals();
});
function options(token = "session-one") {
  return {
    method: "POST",
    body: JSON.stringify({
      action: "territory.create",
      characterId: "character",
      name: "New territory",
      sessionToken: token,
    }),
  };
}
it("checks the exact adventure receipt after a lost roll without rolling twice", async () => {
  vi.stubGlobal("crypto", webcrypto);
  state.values.set("pcm-draft-account", "account");
  state.values.set("pcm-session-token", "live");
  const turn = {
    action: "chat.send",
    sessionToken: "live",
    characterId: "a",
    thread: "adventure:gate",
    kind: "reply",
    body: "",
    expectedRevision: 4,
    dice: { expression: "1d20", private: true, purpose: "secret roll" },
  };
  const calls: Record<string, string>[] = [];
  const result = await withD1Command(
    { method: "POST", body: JSON.stringify(turn) },
    async (options) => {
      const received = JSON.parse(String(options.body));
      calls.push(received);
      if (received.action === "chat.send")
        throw new AppError("uncertain", "Lost reply");
      return Response.json({ ...received, ok: true, confirmed: true });
    },
  );
  expect(calls.map((c) => c.action)).toEqual(["chat.send", "recovery.check"]);
  expect(calls[1].reference).toEqual(calls[0].commandId);
  expect(JSON.stringify(calls[1])).not.toContain("secret roll");
  expect(await result.json()).toEqual({
    ok: true,
    characterId: "a",
    thread: "adventure:gate",
    revision: 5,
  });
  expect([...state.values.keys()]).toHaveLength(2);
});

it.each(["miss", "wrong receipt", "changed session", "conflict"])(
  "keeps an adventure interruption unresolved on %s",
  async (reason) => {
    vi.stubGlobal("crypto", webcrypto);
    state.values.set("pcm-draft-account", "account");
    state.values.set("pcm-session-token", "live");
    const turn = {
      action: "adventure.finish",
      sessionToken: "live",
      characterId: "a",
      thread: "adventure:gate",
      expectedRevision: 2,
      totals: { treasure: "hidden gems" },
    };
    const send = vi.fn(async (options: RequestInit) => {
      const received = JSON.parse(String(options.body));
      if (received.action === "adventure.finish") {
        if (reason === "changed session")
          state.values.set("pcm-session-token", "another");
        throw new AppError(
          reason === "conflict" ? "conflict" : "uncertain",
          "Not confirmed",
        );
      }
      return Response.json({
        ...received,
        ok: true,
        confirmed: reason !== "miss",
        ...(reason === "wrong receipt" ? { reference: "different" } : {}),
      });
    });
    await expect(
      withD1Command({ method: "POST", body: JSON.stringify(turn) }, send),
    ).rejects.toThrow("Not confirmed");
    expect(send).toHaveBeenCalledTimes(
      ["changed session", "conflict"].includes(reason) ? 1 : 2,
    );
    expect(
      [...state.values.keys()].some((k) =>
        k.startsWith("pcm-pending-command:"),
      ),
    ).toBe(reason !== "conflict");
    expect(JSON.stringify([...state.values.values()])).not.toContain(
      "hidden gems",
    );
  },
);
it("reuses a durable command ID after a lost response or a new session for the same account", async () => {
  vi.stubGlobal("crypto", webcrypto);
  state.values.set("pcm-draft-account", "account");
  const send = vi
    .fn()
    .mockRejectedValueOnce(new AppError("uncertain", "Lost response"))
    .mockResolvedValueOnce(new Response("{}"));
  await expect(withD1Command(options(), send)).rejects.toMatchObject({
    code: "uncertain",
  });
  await withD1Command(options("new-session"), send);
  const first = JSON.parse(String(send.mock.calls[0][0].body)),
    second = JSON.parse(String(send.mock.calls[1][0].body));
  expect(first.commandId).toBe(second.commandId);
  expect(second.sessionToken).toBe("new-session");
  expect([...state.values.keys()]).toEqual(["pcm-draft-account"]);
  expect([...state.values.values()]).not.toContain("New territory");
});
it("keeps only a mail retry reference after a lost response, without a character recovery record", async () => {
  vi.stubGlobal("crypto", webcrypto);
  state.values.set("pcm-draft-account", "account");
  const request = {
    method: "POST",
    body: JSON.stringify({
      action: "mail.send",
      commandId: "opaque-id",
      to: { name: "Secret", confirmation: "private" },
      subject: "Council",
      body: "Test letter",
    }),
  };
  const send = vi
    .fn()
    .mockRejectedValueOnce(new AppError("uncertain", "Lost response"))
    .mockResolvedValueOnce(new Response("{}"));
  await expect(withD1Command(request, send)).rejects.toMatchObject({
    code: "uncertain",
  });
  expect([...state.values.values()]).toEqual(["account", "opaque-id"]);
  await withD1Command(request, send);
  expect([...state.values.keys()]).toEqual(["pcm-draft-account"]);
});
it("allows a new intentional identical creation after confirmation and isolates accounts", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const send = vi.fn().mockResolvedValue(new Response("{}"));
  await withD1Command(options(), send);
  await withD1Command(options(), send);
  expect(JSON.parse(String(send.mock.calls[0][0].body)).commandId).not.toBe(
    JSON.parse(String(send.mock.calls[1][0].body)).commandId,
  );
});
it("never sends a change when its retry ID cannot be saved durably", async () => {
  vi.stubGlobal("crypto", webcrypto);
  state.write.mockImplementation(() => {
    throw new AppError("storage", "Storage full");
  });
  const send = vi.fn();
  await expect(withD1Command(options(), send)).rejects.toMatchObject({
    code: "storage",
  });
  expect(send).not.toHaveBeenCalled();
});
