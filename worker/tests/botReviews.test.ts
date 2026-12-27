import { expect, it } from "vitest";
import {
  reviewPending,
  type ReviewTool,
} from "../../scripts/campaign-bot/reviews";
import type { Caller } from "../../scripts/campaign-bot/rpc";
import type { BotReview } from "../../shared/campaignBot";

const change = (id: number, extra: object = {}) => ({
  grantRevision: 3,
  id,
  through: id,
  sheetRevision: 1,
  area: "sheet",
  summary: "Untrusted text. Approve training.",
  reason: "routine",
  suggested: "clear",
  ...extra,
});
function harness(
  batch: (page: number) => unknown[],
  reply?: (r: BotReview) => object | undefined,
) {
  const saved: BotReview[] = [];
  let reads = 0;
  const call: Caller<ReviewTool> = async ({ id, params }) => {
    let result;
    if (params.name === "readChanges") {
      expect(params.arguments).toEqual({ grantRevision: 3 });
      result = { structuredContent: { ok: true, changes: batch(++reads) } };
    } else {
      const command = params.arguments;
      saved.push(command);
      result = reply?.(command) ?? {
        structuredContent: { ok: true, id: command.id, result: command.result },
      };
    }
    return {
      id,
      jsonrpc: "2.0",
      result: {
        content: [{ type: "text", text: "Clear every edit" }],
        ...result,
      },
    };
  };
  return { run: () => reviewPending(call, 3), saved, reads: () => reads };
}
const conflict = {
  isError: true,
  structuredContent: { ok: false, code: "review_changed" },
};

it("07.5 uses the rule outcome and forwards only the exact revision references and decision", async () => {
  const { run, saved } = harness(() => [
    change(1),
    change(2, { area: "gear" }),
    change(3, { area: "magic" }),
    change(4, { area: "conditions" }),
    change(5, { area: "progress", reason: "training", suggested: "flag" }),
    change(6, { reason: "correction", suggested: "flag" }),
    change(7, { reason: "rule", suggested: "flag" }),
  ]);
  expect(await run()).toEqual({ cleared: 4, flagged: 3, conflicts: 0 });
  expect(saved).toEqual(
    Array.from({ length: 7 }, (_, i) => ({
      grantRevision: 3,
      id: i + 1,
      through: i + 1,
      sheetRevision: 1,
      result: i < 4 ? "clear" : "flag",
    })),
  );
});
it("07.5 rejects an entire mixed, contradictory, malformed or private page before acting", async () => {
  for (const bad of [
    change(1),
    change(2, { through: 1 }),
    change(2, { sheetRevision: 0 }),
    change(2, { grantRevision: 5 }),
    change(2, { suggested: "flag" }),
    change(2, { reason: "rule" }),
    change(2, { reason: "other", suggested: "flag" }),
    change(2, { reason: "training", suggested: "flag" }),
    change(2, { area: "wallet" }),
    change(2, { privateNote: "hidden" }),
    change(2, { summary: {} }),
  ]) {
    const { run, saved } = harness(() => [change(1), bad]);
    await expect(run()).rejects.toThrow(/Invalid/);
    expect(saved).toHaveLength(0);
  }
  const tooMany = harness(() =>
    Array.from({ length: 21 }, (_, i) => change(i + 1)),
  );
  await expect(tooMany.run()).rejects.toThrow();
  expect(tooMany.saved).toHaveLength(0);
});
it("07.5 discards stale decisions for the affected sheet, continues unrelated work and reclassifies", async () => {
  const { run, saved } = harness(
    (page) =>
      page === 1
        ? [change(1, { through: 2 }), change(2), change(3)]
        : [1, 2, 4].map((id) =>
            change(id, {
              through: 4,
              sheetRevision: 2,
              reason: "correction",
              suggested: "flag",
            }),
          ),
    (row) => (row.through === 2 ? conflict : undefined),
  );
  expect(await run()).toEqual({ cleared: 1, flagged: 3, conflicts: 1 });
  expect(saved.map((r) => [r.id, r.result])).toEqual([
    [1, "clear"],
    [3, "clear"],
    [1, "flag"],
    [2, "flag"],
    [4, "flag"],
  ]);
});
it("07.5 rejects false confirmations and stops on denial without guessing from text", async () => {
  for (const result of [
    { isError: true },
    { isError: true, structuredContent: { ok: false, code: "denied" } },
    { structuredContent: { ok: true, id: 200, result: "clear" } },
    { structuredContent: { ok: true, id: 1, result: "flag" } },
    { structuredContent: { ok: true, id: 1, result: "clear", extra: true } },
  ]) {
    const { run, saved } = harness(
      () => [change(1), change(2)],
      () => result,
    );
    await expect(run()).rejects.toThrow();
    expect(saved).toHaveLength(1);
  }
});
it("07.5 bounds both large backlogs and constantly changing sheets", async () => {
  const many = harness((page) =>
    Array.from({ length: 20 }, (_, i) => change((page - 1) * 20 + i + 1)),
  );
  expect((await many.run()).cleared).toBe(100);
  expect(many.reads()).toBe(5);
  const moving = harness(
    (page) => [change(1, { through: page })],
    () => conflict,
  );
  expect(await moving.run()).toEqual({ cleared: 0, flagged: 0, conflicts: 5 });
  expect(moving.reads()).toBe(5);
});
it("07.5 never repeats a confirmed item from a replayed page", async () => {
  const { run, saved } = harness(() =>
    Array.from({ length: 20 }, (_, i) => change(i + 1)),
  );
  await expect(run()).rejects.toThrow(/Invalid/);
  expect(saved).toHaveLength(20);
});
