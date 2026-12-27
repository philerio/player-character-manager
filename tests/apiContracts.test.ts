import { expect, it, vi } from "vitest";
import {
  apiVersion,
  versionHeader,
  actionHeader,
  isApiAction,
  operations,
  acceptsMethod,
} from "../shared/apiContracts";
import type { ApiInput, ApiResult } from "../shared/apiTypes";
import { requestCampaign } from "../src/app/transport";
import { validateResponse } from "../src/app/validation";

const url = "https://campaign.example.test/";
const post = (action: string) => ({
  method: "POST",
  body: JSON.stringify({ action, characterId: "hero" }),
  headers: { [versionHeader]: apiVersion },
});

it("distinguishes a lost read from an unconfirmed command without replaying either POST", async () => {
  for (const [action, code] of [
    ["finance.snapshot", "offline"],
    ["finance.history", "offline"],
    ["finance.wallets", "offline"],
    ["finance.obligations", "offline"],
    ["finance.open", "uncertain"],
    ["finance.read", "uncertain"],
    ["finance.transfer", "uncertain"],
    ["scouting.view-results", "uncertain"],
    ["tab.push", "uncertain"],
  ]) {
    const send = vi.fn().mockRejectedValue(new TypeError("connection lost"));
    await expect(
      requestCampaign(url, post(action), send),
    ).rejects.toMatchObject({ code });
    expect(send).toHaveBeenCalledTimes(1);
  }
});
it("rejects mismatched response operations and versions before acknowledging a save", async () => {
  for (const [version, action] of [
    ["2", "campaign.update"],
    ["1", "auth.logout"],
    ["1", ""],
  ]) {
    const send = vi.fn().mockResolvedValue(
      Response.json(
        { ok: true, campaignName: "Campaign" },
        {
          headers: {
            [versionHeader]: version,
            ...(action ? { [actionHeader]: action } : {}),
          },
        },
      ),
    );
    await expect(
      requestCampaign(url, post("campaign.update"), send),
    ).rejects.toMatchObject({ code: "validation" });
    expect(send).toHaveBeenCalledTimes(1);
  }
  const requestId = crypto.randomUUID();
  const rejected = vi.fn().mockResolvedValue(
    Response.json(
      {
        ok: false,
        code: "unsupported_version",
        requestId,
        error: "Unsupported.",
      },
      { status: 400 },
    ),
  );
  await expect(
    requestCampaign(url, post("finance.post"), rejected),
  ).rejects.toMatchObject({ code: "unsupported", requestId });
  expect(rejected).toHaveBeenCalledTimes(1);
});

it("checks the wallet account, requested history page and confirmed revision centrally", () => {
  const balance = { pp: 0, gp: 0, sp: 0, cp: 0 };
  const response: ApiResult<"finance.snapshot"> = {
    ok: true,
    characterId: "hero",
    accountId: "a",
    balance,
    accounts: [
      {
        id: "a",
        kind: "character",
        slot: "primary",
        entityId: "hero",
        label: "",
        revision: 3,
        balance,
      },
    ],
    treasuries: {},
    page: 0,
    pageSize: 50,
    total: 0,
    transactions: [],
    recurringExpenses: [],
    version: 2,
  };
  const target: ApiInput<"finance.history"> = {
    characterId: "hero",
    accountId: "a",
    version: 2,
    page: 0,
  };
  expect(() =>
    validateResponse("finance.snapshot", response, "hero", target),
  ).not.toThrow();
  expect(() =>
    validateResponse("finance.snapshot", response, "hero", { accountId: "b" }),
  ).toThrow();
  expect(() =>
    validateResponse("finance.history", response, "hero", {
      ...target,
      page: 1,
    }),
  ).toThrow();
  expect(() =>
    validateResponse("finance.history", response, "hero", {
      ...target,
      version: 1,
    }),
  ).toThrow(/changed/);
  expect(() =>
    validateResponse("finance.post", response, "hero", target),
  ).toThrow();
});

it("uses explicit methods and replay rules even for public and historical compatibility actions", () => {
  expect(isApiAction("constructor")).toBe(false);
  expect(isApiAction(["health"])).toBe(false);
  expect(acceptsMethod("club.schedule.list", "DELETE")).toBe(false);
  expect(operations["journal.create"].identity).toBe("clientMutationId");
  expect(operations["journal.update"].identity).toBe("expectedUpdatedAt");
  expect(operations["character.delete"].identity).toBe("expectedVersion");
  expect(operations["retainer.create"].identity).toBe("commandId");
  expect(operations["tab.push"].identity).toBe("none");
  for (const [name, operation] of Object.entries(operations)) {
    if (operation.effect === "query")
      expect(operation.identity, name).toBe("none");
    if (operation.method !== "POST")
      expect(operation.effect, name).toBe("query");
  }
});
