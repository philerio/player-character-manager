import { fieldNames, requiredSheetFields, type Review } from "./characterSheet";

// Stable v1 bit order for compact roster responses. Never send the underlying
// scores, HP or other sheet values in the roster.
const labels = [
  "Character name",
  "Class",
  "Level",
  ...requiredSheetFields.map((k) => fieldNames[k]),
];
export type Commitment = {
  kind: "training" | "adventure";
  dueAt: string | null;
};
export type TimeLock = { until: number; day: string; label: string };
export function timeLockMessage(lock: TimeLock) {
  return (
    "Ahead of campaign time. Available again on " +
    lock.label +
    " (" +
    lock.day +
    ", midnight Eastern). You can view records and edit the character sheet."
  );
}
export type Availability = {
  researchUntil?: string;
  timeLock?: TimeLock;
  travelling?: boolean;
  missingMask: number;
  rulesPending?: boolean;
  review: Review | null;
  commitment?: Commitment;
  trainingNotice?: string;
  conditionBlock?: string;
  trainingRequests?: number;
};
export type CharacterAccess = {
  wallet: true;
  journal: true;
  sheet: true;
  messages: true;
  mapAdventure: boolean;
  missing: string[];
  blockers: string[];
};
export function missingMask(missing: string[]) {
  return labels.reduce(
    (bits, label, i) => (missing.includes(label) ? bits | (1 << i) : bits),
    0,
  );
}
export function validAvailability(input: unknown): input is Availability {
  const state = input as Availability;
  if (
    !state ||
    (state.researchUntil !== undefined &&
      (typeof state.researchUntil !== "string" || !state.researchUntil)) ||
    (state.timeLock !== undefined &&
      (!state.timeLock ||
        !Number.isSafeInteger(state.timeLock.until) ||
        typeof state.timeLock.label !== "string" ||
        !state.timeLock.label ||
        typeof state.timeLock.day !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(state.timeLock.day))) ||
    (state.travelling !== undefined && typeof state.travelling !== "boolean") ||
    (state.conditionBlock !== undefined &&
      (typeof state.conditionBlock !== "string" || !state.conditionBlock)) ||
    (state.trainingNotice !== undefined &&
      typeof state.trainingNotice !== "string") ||
    (state.trainingRequests !== undefined &&
      (!Number.isInteger(state.trainingRequests) ||
        state.trainingRequests < 0 ||
        state.trainingRequests > 3)) ||
    (state.rulesPending !== undefined &&
      typeof state.rulesPending !== "boolean") ||
    !Number.isSafeInteger(state.missingMask) ||
    state.missingMask < 0 ||
    state.missingMask >= 2 ** labels.length ||
    ![null, "correction", "approved"].includes(state.review)
  )
    return false;
  const c = state.commitment;
  return (
    c === undefined ||
    (!!c &&
      ["training", "adventure"].includes(c.kind) &&
      (c.dueAt === null ||
        (typeof c.dueAt === "string" && Number.isFinite(Date.parse(c.dueAt)))))
  );
}
// Activity restrictions are evaluated *after* owner/DM authorization. A review
// is independent of both completeness and a current commitment.
export function characterAccessFor(
  name: string,
  state: Availability,
): CharacterAccess {
  const missing = labels.filter((_, i) => state.missingMask & (1 << i));
  const blockers: string[] = [];
  if (state.timeLock) blockers.push(timeLockMessage(state.timeLock));
  if (state.researchUntil)
    blockers.push(
      name +
        " is researching at the library until " +
        state.researchUntil +
        ".",
    );
  if (state.travelling)
    blockers.push(
      name + " is travelling. Record arrival before starting another journey.",
    );
  if (missing.length)
    blockers.push(
      (name || "Unnamed character") + " needs " + missing.join(", ") + ".",
    );
  if (state.rulesPending)
    blockers.push(
      name +
        " needs a rule check. Open Character Sheet to correct the entries or ask the DM for an exception.",
    );
  if (state.conditionBlock)
    blockers.push(
      name +
        " cannot join a map adventure while affected by " +
        state.conditionBlock +
        ". Check Conditions on the sheet.",
    );
  if (state.commitment?.kind === "training")
    blockers.push(
      name +
        " is in training. Wait for completion or cancel training before starting a map adventure.",
    );
  if (state.commitment?.kind === "adventure")
    blockers.push(
      name +
        " is already on an adventure. Finish that adventure before starting another.",
    );
  return {
    wallet: true,
    journal: true,
    sheet: true,
    messages: true,
    mapAdventure: !blockers.length,
    missing,
    blockers,
  };
}
