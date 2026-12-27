import { canonicalCharacterClass } from "./characterClasses.ts";
import { assessCharacter, reviewRules } from "./characterRules.ts";
import {
  objectKeys,
  type CharacterSheet,
  type Career,
} from "./characterSheet.ts";

// PHB pp. 20-31 and 117. Upper bounds of completed levels, then the
// repeating increment where printed. Bard 20 follows the end of 19.
type ClassName = ReturnType<typeof canonicalCharacterClass>;
type Track = { end: number[]; step?: number };
const tracks: Partial<Record<ClassName, Track>> = {
  Cleric: {
    end: [
      1500, 3000, 6000, 13000, 27500, 55000, 110000, 225000, 450000, 675000,
      900000,
    ],
    step: 225000,
  },
  Druid: {
    end: [
      2000, 4000, 7500, 12500, 20000, 35000, 60000, 90000, 125000, 200000,
      300000, 750000, 1500000,
    ],
  },
  Fighter: {
    end: [
      2000, 4000, 8000, 18000, 35000, 70000, 125000, 250000, 500000, 750000,
      1000000,
    ],
    step: 250000,
  },
  Paladin: {
    end: [
      2750, 5500, 12000, 24000, 45000, 95000, 175000, 350000, 700000, 1050000,
      1400000,
    ],
    step: 350000,
  },
  Ranger: {
    end: [
      2250, 4500, 10000, 20000, 40000, 90000, 150000, 225000, 325000, 650000,
      975000, 1300000,
    ],
    step: 325000,
  },
  "Magic-User": {
    end: [
      2500, 5000, 10000, 22500, 40000, 60000, 90000, 135000, 250000, 375000,
      750000, 1125000, 1500000, 1875000, 2250000, 2625000, 3000000, 3375000,
    ],
    step: 375000,
  },
  Illusionist: {
    end: [
      2250, 4500, 9000, 18000, 35000, 60000, 95000, 145000, 220000, 440000,
      660000, 880000,
    ],
    step: 220000,
  },
  Thief: {
    end: [
      1250, 2500, 5000, 10000, 20000, 42500, 70000, 110000, 160000, 220000,
      440000, 660000,
    ],
    step: 220000,
  },
  Assassin: {
    end: [
      1500, 3000, 6000, 12000, 25000, 50000, 100000, 200000, 300000, 425000,
      575000, 750000, 1000000, 1500000,
    ],
  },
  Monk: {
    end: [
      2250, 4750, 10000, 22500, 47500, 98000, 200000, 350000, 500000, 700000,
      950000, 1250000, 1750000, 2250000, 2750000, 3250000,
    ],
  },
  Bard: {
    end: [
      2000, 4000, 8000, 16000, 25000, 40000, 60000, 85000, 110000, 150000,
      200000, 400000, 600000, 800000, 1000000, 1200000, 1400000, 1600000,
      1800000, 2000000, 2200000, 3000000,
    ],
  },
};
export function minimum(label: string, level: number): number | null {
  const t = tracks[canonicalCharacterClass(label)];
  if (!t || level < 1 || level > 100 || !Number.isInteger(level)) return null;
  if (level === 1) return 0;
  if (level - 2 < t.end.length) return t.end[level - 2] + 1;
  return t.step
    ? t.end.at(-1)! + 1 + (level - 1 - t.end.length) * t.step
    : null;
}
export type Course = {
  id: string;
  slot: number;
  level: number;
  trainer?: string;
  day?: string;
  approver?: string;
};
export const expenseId = "training:expense";
export const expenseName = "Remove from play";
export type Advancement = {
  // A manual correction must not consume a cap or turn it into a free level.
  locks: Record<number, number>;
  permissions: Record<number, string>;
  requests: Course[];
};
export const initialProgress = (): Advancement => ({
  locks: {},
  permissions: {},
  requests: [],
});
export type ProgressChange = { dmReason?: string } & (
  | { kind: "start"; slot: number; amount: number }
  | { kind: "remove"; slot: number; amount: number }
  | { kind: "adjust"; slot: number; amount: number }
  | { kind: "award"; amount: number }
  | {
      kind: "request";
      slot: number;
      trainer?: Omit<import("./provisioner").ShopVisit, "characterId"> & {
        label: string;
      };
    }
  | { kind: "permit"; slot: number }
  | { kind: "decline"; id: string; reason: string }
  | { kind: "approve"; id: string; day: string; fee: number; payee: string }
  | { kind: "cancel"; id: string; billRevision: number }
  | { kind: "waive"; id: string; billRevision: number; reason: string }
  | { kind: "complete"; id: string }
);
export function explainedChange(kind: string) {
  return ["start", "remove", "adjust", "award", "permit", "cancel"].includes(
    kind,
  );
}
export type Bill = {
  id: string;
  course: string;
  description: string;
  party: string;
  revision: number;
  fee: number;
  paid: number;
  due: number;
  waived: number;
  scheduled: string | null;
};
export type ProgressBook = {
  characterId: string;
  sheetRevision: number;
  revision: number;
  state: Advancement;
  today: string;
  zone: string;
  /** Actual saved instant, including courses approved before the shared clock. */
  trainingDueAt?: string;
  bills: Bill[];
  payees: { id: string; name: string }[];
  purse: boolean;
  history: { at: string; actor: string; message: string; dmReason?: string }[];
};
type Sheet = Pick<CharacterSheet, "name" | "classes" | "fields" | "exceptions">;
function issueFor(sheet: Sheet, slot: number, level: number) {
  const proposed = sheet.classes.map((c) =>
    c.slot === slot ? { ...c, level } : c,
  );
  return assessCharacter(sheet.fields, proposed, sheet.exceptions).issues.find(
    (i) =>
      i.code === "level-" + (slot - 1) ||
      (i.code === "branch" &&
        canonicalCharacterClass(proposed[slot - 1].label) === "Fighter"),
  );
}
export function progressRows(sheet: Sheet, state: Advancement) {
  const rules = assessCharacter(sheet.fields, sheet.classes, sheet.exceptions);
  return sheet.classes.map((c, i) => {
    const level = c.level ?? 0;
    const min = minimum(c.label, level),
      cap = minimum(c.label, level + 1);
    const prior = rules.progress[i].earlier;
    const problem =
      cap !== null && level ? issueFor(sheet, c.slot, level + 1) : undefined;
    const restricted = !!problem && state.permissions[c.slot] !== problem.id;
    const locked = state.locks[c.slot];
    const capped = cap !== null && c.xp !== null && c.xp >= cap;
    const mismatch =
      (c.xp !== null && min !== null && c.xp < min) ||
      (!!locked && locked !== level);
    const eligible = !prior && !restricted && capped && !mismatch;
    const request = state.requests.find((q) => q.slot === c.slot);
    return {
      ...c,
      min,
      cap,
      prior,
      restricted,
      problem,
      locked,
      capped,
      eligible,
      mismatch,
      request,
    };
  });
}
function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw Error(reason);
}
function integer(value: number, low = 1) {
  check(
    Number.isSafeInteger(value) && value >= low,
    "Enter a whole number of at least " + low + ".",
  );
}
function note(value: string) {
  check(
    typeof value === "string" && !!value.trim() && value.length <= 300,
    "Give a reason of up to 300 characters.",
  );
  return value.trim();
}
export const numberText = (n: number) => n.toLocaleString("en-US");
export function advance(
  sheet: Sheet,
  current: Advancement,
  operation: ProgressChange,
  actor: { id: string; role: "dm" | "player" | "scheduler" },
  eventId: string,
) {
  const { dmReason, ...change } = operation;
  const { kind } = change;
  const dm = actor.role === "dm";
  // Keep older recorded operations replayable. New DM writes require the
  // reason at the Worker boundary. It never enters a public event message.
  if (dmReason !== undefined) {
    check(
      dm && explainedChange(kind),
      "Only the DM can record an adjustment reason.",
    );
    note(dmReason);
  }
  const state: Advancement = {
    locks: { ...current.locks },
    permissions: { ...current.permissions },
    requests: current.requests.map((q) => ({ ...q })),
  };
  const classes = sheet.classes.map((c) => ({ ...c }));
  let exceptions = sheet.exceptions ?? [];
  const rows = progressRows(sheet, current);
  const training = current.requests.find((r) => r.day);
  const messages: string[] = [];
  const allocation: { label: string; gain: number; total: number }[] = [];
  let lost = 0,
    changed = false;
  let course: Course | undefined;
  let notice = false;
  const available = () =>
    check(
      !training,
      "In training. XP and level changes resume after completion or cancellation.",
    );
  function record(c: Career, xp: number) {
    changed = true;
    c.xp = xp;
    const level = c.level!;
    const cap = minimum(c.label, level + 1);
    if (cap != null && xp >= cap && !state.locks[c.slot]) {
      state.locks[c.slot] = level;
      notice = true;
      messages.push(
        c.label +
          " " +
          level +
          " reached the XP cap at " +
          numberText(xp) +
          " XP. Request training to advance.",
      );
    }
  }
  function setLevel(c: Career, level: number) {
    const issue = issueFor(sheet, c.slot, level);
    if (issue) {
      check(
        state.permissions[c.slot] === issue.id,
        "The DM must approve the next level limit exception first.",
      );
      exceptions = [...exceptions, issue.id];
    }
    delete state.permissions[c.slot];
    c.level = level;
    changed = true;
  }
  if (kind === "award") {
    objectKeys(change, ["kind", "amount"]);
    available();
    integer(change.amount);
    const earners = rows.filter((r) => !r.prior);
    const share = Math.floor(change.amount / earners.length);
    lost = change.amount;
    for (const r of earners) {
      check(
        r.xp !== null && r.min !== null,
        "Record starting XP for " + r.label + " first.",
      );
      const gain =
        r.cap === null || r.restricted || r.locked
          ? 0
          : Math.max(0, Math.min(share, r.cap - r.xp));
      lost -= gain;
      allocation.push({ label: r.label, gain, total: r.xp + gain });
      if (gain) record(classes[r.slot - 1], r.xp + gain);
    }
    messages.unshift(
      allocation
        .map(
          (a) =>
            a.label +
            " +" +
            numberText(a.gain) +
            " → " +
            numberText(a.total) +
            " XP",
        )
        .join(", ") +
        ". " +
        numberText(lost) +
        " XP lost.",
    );
  } else if (
    kind === "start" ||
    kind === "remove" ||
    kind === "adjust" ||
    kind === "request" ||
    kind === "permit"
  ) {
    const { slot } = change;
    integer(slot);
    const c = classes[slot - 1],
      r = rows[slot - 1];
    check(
      c && r.min !== null && c.level !== null,
      "Confirm a supported class and level first.",
    );
    const level = c.level;
    if (kind === "request" || kind === "permit") {
      objectKeys(
        change,
        kind === "permit" ? ["kind", "slot"] : ["kind", "slot", "trainer"],
      );
      if (kind === "permit") {
        check(
          dm && !!r.problem && r.restricted && !r.prior,
          "Only the DM may allow this next level.",
        );
        state.permissions[slot] = r.problem.id;
        messages.push(
          "DM allowed " + c.label + " to advance to level " + (level + 1) + ".",
        );
      } else {
        check(
          !training && !r.request && r.eligible,
          "Training requires an eligible capped class without another request.",
        );
        const trainer = change.trainer;
        if (trainer !== undefined) {
          objectKeys(trainer, ["hexId", "key", "visit", "serviceId", "label"]);
          check(
            actor.role === "player" &&
              typeof trainer.label === "string" &&
              !!trainer.label.trim(),
            "Choose a settlement trainer.",
          );
        }
        course = {
          slot,
          id: eventId,
          level,
          ...(trainer ? { trainer: trainer.label } : {}),
        };
        state.requests.push(course);
        messages.push(
          "Training requested for " +
            c.label +
            " " +
            level +
            " → " +
            (level + 1) +
            " at " +
            numberText(c.xp!) +
            " XP." +
            (trainer ? " " + trainer.label + "." : ""),
        );
      }
      notice = true;
    } else {
      objectKeys(change, ["kind", "slot", "amount"]);
      available();
      const { amount } = change;
      integer(amount, kind === "start" ? 0 : 1);
      if (kind === "start") {
        check(
          c.xp === null &&
            amount >= r.min &&
            (r.cap === null || amount <= r.cap),
          "Enter starting XP between the current minimum and the training threshold.",
        );
        record(c, amount);
        messages.unshift(c.label + " starting XP " + numberText(amount) + ".");
      } else {
        check(c.xp !== null, "Record starting XP first.");
        if (kind === "remove") {
          check(amount <= c.xp, "XP cannot fall below zero.");
          const xp = c.xp - amount;
          let lower = level;
          while (lower > 1 && xp < minimum(c.label, lower)!) lower--;
          if (level !== lower) setLevel(c, lower);
          if (!r.locked || xp < minimum(c.label, r.locked + 1)!)
            delete state.locks[slot];
          record(c, xp);
          messages.unshift(
            c.label +
              " −" +
              numberText(amount) +
              " → " +
              numberText(xp) +
              " XP. Level " +
              level +
              " → " +
              lower +
              ".",
          );
        } else {
          check(
            level !== amount && minimum(c.label, amount) !== null,
            "Choose a different level within the class progression.",
          );
          setLevel(c, amount);
          record(c, c.xp);
          messages.unshift(
            c.label +
              " corrected from level " +
              level +
              " to " +
              amount +
              ". XP stays at " +
              numberText(c.xp) +
              ".",
          );
        }
        if (r.request) {
          state.requests = state.requests.filter((q) => q.slot !== slot);
          messages.push(
            "Previous training request withdrawn after the correction.",
          );
          notice = true;
        }
      }
    }
  } else if (kind === "waive") {
    objectKeys(change, ["kind", "id", "billRevision", "reason"]);
    check(dm, "Only the DM can cancel a training bill.");
    messages.push(
      "DM canceled the remaining training balance. " + note(change.reason),
    );
    notice = true;
  } else {
    course = state.requests.find((q) => q.id === change.id);
    check(course, "This request has already ended or changed.");
    const { slot, level } = course,
      c = classes[slot - 1];
    const label = c.label + " " + (level + 1);
    if (kind === "approve") {
      objectKeys(change, ["kind", "id", "day", "fee", "payee"]);
      check(
        dm && !training && rows[slot - 1].eligible && level === c.level,
        "The DM must check current eligibility and commitments before approval.",
      );
      integer(change.fee, 0);
      check(Number.isSafeInteger(change.fee * 200), "Fee too large.");
      check(
        typeof change.day === "string" && typeof change.payee === "string",
        "Select a day and a payee.",
      );
      course.day = change.day;
      course.approver = actor.id;
      messages.push(
        "Training started for " +
          label +
          ". Completion " +
          change.day +
          ". Fee " +
          numberText(change.fee) +
          " gp.",
      );
    } else {
      if (kind === "decline") {
        objectKeys(change, ["kind", "id", "reason"]);
        check(dm && !course.day, "Only the DM can decline a pending request.");
        messages.push(
          "Training declined for " + label + ". " + note(change.reason),
        );
      } else if (kind === "cancel") {
        objectKeys(change, ["kind", "id", "billRevision"]);
        check(course.day, "Only active training can be canceled.");
        messages.push(
          "Training canceled for " +
            label +
            ". No advancement or refund. Any unpaid balance remains due.",
        );
      } else {
        objectKeys(change, ["kind", "id"]);
        check(
          kind === "complete" &&
            actor.role === "scheduler" &&
            course.day &&
            c.level === level &&
            rows[slot - 1].eligible,
          "The scheduled course and current eligibility must match.",
        );
        setLevel(c, level + 1);
        delete state.locks[slot];
        messages.push(
          "Training complete. " +
            c.label +
            " advanced to level " +
            (level + 1) +
            ".",
        );
      }
      state.requests = state.requests.filter((q) => q.id !== course!.id);
    }
    notice = true;
  }
  if (changed) exceptions = reviewRules(sheet.fields, classes, exceptions);
  return {
    state,
    classes,
    exceptions,
    changed,
    course,
    notice,
    message: messages.join(" "),
    allocation,
    lost,
  };
}
