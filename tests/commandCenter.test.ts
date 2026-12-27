import { expect, it } from "vitest";
import { validateResponse } from "../src/app/validation";
import { validateDates } from "../src/app/dateValidation";
import type { SheetCharacter, SheetPlayer } from "../shared/campaign";
import {
  commandRoster,
  findCharacters,
  rosterSummary,
} from "../src/app/services/commandCenter";

const actor: SheetPlayer = {
  playerId: "keeper",
  displayName: "Keeper",
  role: "dm",
  active: true,
  territoriesEnabled: true,
  retainersEnabled: true,
};
const owner: SheetPlayer = {
  ...actor,
  role: "player",
  displayName: "Erin",
  playerId: "one",
};
const person: SheetCharacter = {
  characterId: "red",
  name: "Ash",
  playerId: "one",
  class: "Fighter",
  level: 2,
  discordThreadId: "private",
  availability: { missingMask: 0, review: null },
};
it("06.9 rejects a misdirected reminder, a future item in Due or blocked and repeated pages", () => {
  const entry = {
    key: "reminder:a",
    kind: "reminder",
    at: 150,
    reminder: { id: "a", title: "Council", note: "", version: 1, dueMs: 150 },
  };
  const page = { asOf: 100, attention: 0, items: [entry], more: false };
  const query = { filter: "all" };
  expect(() => validateDates("dates.list", page, query)).not.toThrow();
  expect(() =>
    validateDates("dates.list", page, { filter: "attention" }),
  ).toThrow();
  expect(() => validateDates("dates.list", page, { filter: "mail" })).toThrow();
  expect(() =>
    validateDates("dates.list", page, {
      ...query,
      after: { at: 150, key: entry.key },
    }),
  ).toThrow();
  expect(() =>
    validateDates("dates.list", { ...page, items: [entry, entry] }, query),
  ).toThrow();
  expect(() =>
    validateDates(
      "dates.list",
      { ...page, items: [{ ...entry, key: "reminder:b" }] },
      query,
    ),
  ).toThrow();
  expect(() =>
    validateDates(
      "dates.reminder",
      { id: "a", version: 2 },
      { id: "b", expectedVersion: 1 },
    ),
  ).toThrow();
});
it("06.3 refuses a false empty queue, misdirected decision, malformed time or repeated row", () => {
  const row = {
    key: "training:course1",
    at: 150,
    kind: "training",
    courseId: "course1",
    label: "Fighter",
    level: 2,
    characterId: "red",
    name: "Ash",
    playerId: "one",
    owner: "Erin",
  };
  const counts = {
    training: 1,
    ruling: 0,
    review: 0,
    waiting: 3,
    replies: 2,
    correction: 0,
  };
  const check = (change: object, filter = "all") =>
    validateResponse(
      "decisions.list",
      { ok: true, asOf: 160, counts, items: [row], more: false, ...change },
      undefined,
      { filter },
    );
  expect(() => check({})).not.toThrow();
  expect(() => check({ items: [] })).toThrow();
  expect(() => check({ items: [{ ...row, courseId: "course2" }] })).toThrow();
  expect(() =>
    check({ items: [{ ...row, at: Number.MAX_SAFE_INTEGER }] }),
  ).toThrow();
  expect(() =>
    check({ counts: { ...counts, training: 2 }, items: [row, row] }),
  ).toThrow();
  expect(() => check({}, "review")).toThrow();
  expect(() => check({ items: [] }, "review")).not.toThrow();
});
it("06.2 exposes no command targets to players, disabled accounts or guests", () => {
  for (const user of [owner, { ...actor, active: false }, null])
    expect(commandRoster(user, [owner], [person])).toEqual([]);
  expect(rosterSummary(commandRoster(actor, [], []))).toEqual({
    training: [],
    unknown: 0,
    deadlines: [],
  });
});
it("06.2 searches the verified roster while keeping actor, owner and duplicate PCs distinct", () => {
  const rows = commandRoster(
    actor,
    [owner],
    [
      person,
      { ...person, characterId: "blue", level: 3 },
      { ...person, characterId: "gold", playerId: "another", class: "Ranger" },
    ],
  );
  expect(findCharacters(rows, " ash ")).toHaveLength(3);
  expect(findCharacters(rows, "ERIN").map((r) => r.characterId)).toEqual([
    "blue",
    "red",
  ]);
  expect(findCharacters(rows, "Ranger")[0]).toMatchObject({
    actorId: "keeper",
    ownerId: "another",
    characterId: "gold",
  });
  expect(JSON.stringify(rows)).not.toContain("private");
});
it("06.2 orders real deadlines, keeps training requests separate and reports incomplete availability", () => {
  const rows = commandRoster(
    actor,
    [owner],
    [
      {
        ...person,
        availability: { missingMask: 0, review: null, trainingRequests: 2 },
      },
      { ...person, characterId: "unknown", availability: undefined },
      {
        ...person,
        characterId: "later",
        availability: {
          missingMask: 0,
          review: null,
          commitment: { kind: "training", dueAt: "2027-02-02T10:00:00Z" },
        },
      },
      {
        ...person,
        characterId: "first",
        availability: {
          missingMask: 0,
          review: null,
          commitment: { kind: "adventure", dueAt: "2027-02-01T10:00:00Z" },
        },
      },
      {
        ...person,
        characterId: "undated",
        availability: {
          missingMask: 0,
          review: null,
          commitment: { kind: "adventure", dueAt: null },
        },
      },
    ],
  );
  const summary = rosterSummary(rows);
  expect(summary.unknown).toBe(1);
  expect(summary.training.map((r) => r.requests)).toEqual([2]);
  expect(summary.deadlines.map((r) => r.characterId)).toEqual([
    "first",
    "later",
  ]);
});
