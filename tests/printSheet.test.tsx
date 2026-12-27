import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { it, expect, vi, beforeEach } from "vitest";
import { CharacterCombat } from "../src/components/CharacterCombat";
import { CharacterReference } from "../src/components/CharacterReference";
import { stageSheet } from "../src/app/services/characterSheet";
import { PrintSheet } from "../src/components/PrintSheet";
import { PrintableRecord } from "../src/components/PrintableRecord";
import { armorTypes, weapons } from "../shared/weaponCard";
import { sheetValues } from "../src/components/sheetValues";
import { printSnapshot } from "../src/app/services/sheetPrint";
import { type CharacterSheet } from "../shared/characterSheet";
import type { GearBook, GearItem } from "../shared/gear";
import type { ConditionBook } from "../shared/conditions";

const post = vi.hoisted(() => vi.fn());
vi.mock("../src/google-sheets-api", () => ({
  postSheetAction: post,
  getDraftScope: () => "dm",
  getSessionToken: () => "session",
  getAccessRevision: () => 1,
}));
const sheet: CharacterSheet = {
  characterId: "hero",
  revision: 3,
  rulesVersion: 1,
  name: "Reed",
  classes: [{ kind: "single", label: "Fighter", slot: 1, level: 4, xp: 8001 }],
  fields: {
    race: "Human",
    alignment: "Neutral Good",
    strength: 17,
    dexterity: 15,
    intelligence: 13,
    constitution: 16,
    wisdom: 12,
    charisma: 11,
    armorClass: 0,
    currentHp: 0,
    maximumHp: 20,
    weapons: "Dagger",
    weaponProficiencies: "Longsword",
  },
  scoresAdjusted: true,
  review: "approved",
  missing: [],
  reviewMessage: {
    decision: "approved",
    reviewedRevision: 2,
    feedback: "OK",
    privateNote: "DM ONLY REVIEW",
    at: "2026-01-02",
  },
};
function weapon(
  id: string,
  name: string,
  weapon: string,
  location: string,
  magic = 0,
): GearItem {
  return {
    id,
    name,
    weapon,
    location,
    magic,
    weight: 20,
    quantity: 1,
    kind: "Weapon",
    bulk: 0,
    notes: "",
  };
}
const gear: GearBook = {
  characterId: "hero",
  revision: 5,
  purse: 50,
  carried: 0,
  items: [
    weapon("w1", "Spare", "Longsword", "carried", 4),
    weapon("w2", "Dawn", "Longsword", "equipped", 2),
    weapon("w3", "Iron", "Footman’s mace", "equipped"),
    weapon("w4", "Dagger", "Dagger", "stored"),
  ],
};
const conditions: ConditionBook = {
  characterId: "hero",
  sheetRevision: 3,
  revision: 1,
  now: 2000,
  entries: [
    {
      id: "bless",
      name: "Blessing",
      by: "dm",
      start: 1000,
      ended: null,
      until: 4000,
      category: "Spell",
      notes: "Public",
      privateNote: "DM ONLY CONDITION",
      source: "Shrine",
      scope: "",
      blocks: false,
      adjustments: [
        { target: "attack", mode: "add", value: 1 },
        { target: "armorClass", mode: "add", value: -1 },
        { target: "damage", mode: "add", value: 1 },
      ],
    },
  ],
};
const progress = {
  characterId: "hero",
  sheetRevision: 3,
  revision: 1,
  state: { requests: [] },
  history: ["DM ONLY LOG"],
  payees: ["DM ONLY PAYEE"],
};
beforeEach(() => {
  post.mockReset();
  const responses = {
    "gear.read": gear,
    "conditions.read": conditions,
    "progress.read": progress,
  };
  post.mockImplementation(
    async (action: keyof typeof responses) => responses[action],
  );
});
it.each([
  [1, 20],
  [2, 19],
  [3, 18],
  [17, 4],
  [18, 4],
])(
  "shows the level %i Fighter's base THAC0 of %i and counts Blessing once until it expires",
  (level, base) => {
    const fighter = {
      ...sheet,
      classes: [{ ...sheet.classes[0], level, xp: null }],
    };
    const record = (now: number) => {
      const book = { ...conditions, now, ok: true as const };
      const model = sheetValues(fighter, book, gear);
      // Strength 17 and a +2 longsword give +3 on the roll, separately from Blessing.
      expect(model.attacks[0].modes[0].hit).toBe(3);
      return (
        <>
          <CharacterCombat model={model} preview={false} />
          <PrintableRecord
            data={{
              sheet: fighter,
              conditions: book,
              gear: { ...gear, ok: true },
              courses: [],
              spells: [],
              trainingRevision: 1,
              magicRevision: undefined,
            }}
            charts
          />
        </>
      );
    };
    const { container, rerender } = render(record(2000));
    fireEvent.click(screen.getByRole("button", { name: "THAC0 chart" }));
    const check = (need: number, label?: string) => {
      const content = (selector: string) =>
        container.querySelector(selector)?.textContent;
      expect(content(".attack-tools h5 b")).toBe(String(need));
      expect(content(".attack-tools h5 small")).toBe(label);
      expect(content(".attack-reference h5")).toContain("THAC0 " + need);
      expect(content(".zero-ac dd")).toBe(String(need));
      expect(content(".paper-stats div:nth-child(3) strong")).toBe(
        String(need),
      );
      expect(content(".paper-stats div:nth-child(3) strong + small")).toBe(
        label,
      );
      expect(content(".paper-charts h3")).toContain(
        "THAC0 " + need + (label ? " (" + label + ")" : "") + " ·",
      );
      expect(content(".paper-matrix tr:last-child td:last-child")).toBe(
        String(need),
      );
    };
    check(base - 1, "Base " + base);
    rerender(record(4000));
    check(base);
  },
);
it("04.13 uses only equipped copies and keeps active attack effects in the matrix exactly once", async () => {
  const model = sheetValues(sheet, conditions, gear);
  expect(model.combat.attack?.thac0).toBe(16);
  expect(model.attacks.map((a) => a.item.name)).toEqual(["Dawn", "Iron"]);
  expect(model.attacks[0].modes[0]).toMatchObject({
    hit: 3,
    proficient: true,
    damageText: "S/M 1–8 · L 1–12 · +4 damage",
  });
  const { container } = render(
    <CharacterCombat model={model} preview={false} />,
  );
  expect(container.querySelector(".attack-matrix")).toBeNull();
  const chart = screen.getByRole("button", { name: "THAC0 chart" });
  fireEvent.click(chart);
  expect(container.querySelectorAll(".attack-matrix dd")).toHaveLength(21);
  expect(container.querySelector(".zero-ac dd")?.textContent).toBe("16");
  fireEvent.click(screen.getByRole("dialog"));
  expect(document.activeElement).toBe(chart);
  const sword = screen.getByRole("button", { name: /Dawn/ });
  fireEvent.click(sword);
  fireEvent.click(
    await screen.findByRole("button", { name: /Full Plate.*-2/ }),
  );
  expect(container.querySelector(".attack-preview")?.textContent).toContain(
    "Roll modifier +1",
  );
  expect(screen.getByRole("combobox", { name: "Target AC" })).toHaveProperty(
    "value",
    "",
  );
  fireEvent.click(screen.getByRole("dialog"));
  expect(document.activeElement).toBe(sword);
  fireEvent.click(screen.getByRole("button", { name: /Iron/ }));
  expect(
    await screen.findByRole("button", { name: /Full Plate.*\+1/ }),
  ).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
});
it("04.13 maps every equipped attack to the same nine named columns in the popup and printout", async () => {
  // One physical weapon can supply multiple attacks, including thrown ones.
  const kit = {
    ...gear,
    items: weapons
      .filter((w) => !w.name.startsWith("Thrown "))
      .map((w, i) => weapon("item-" + i, w.name, w.name, "equipped")),
  };
  const model = sheetValues(sheet, conditions, kit);
  const { container } = render(
    <>
      <CharacterCombat model={model} preview={false} />
      <PrintableRecord
        data={{
          sheet,
          conditions: { ...conditions, ok: true },
          gear: { ...kit, ok: true },
          courses: [],
          spells: [],
          trainingRevision: 1,
          magicRevision: undefined,
        }}
        charts
      />
    </>,
  );
  const labels = (selector: string) =>
    [...container.querySelectorAll(selector)].map((e) => e.textContent);
  expect(labels(".paper-armor thead th")).toEqual(["Weapon", ...armorTypes]);
  const rows = [...container.querySelectorAll(".paper-armor tbody tr")];
  expect(rows).toHaveLength(59);
  const paper = new Map(
    rows.map((row) => [
      row.querySelector("small")?.textContent ??
        row.querySelector("th")?.textContent,
      [...row.querySelectorAll("td")].map((cell) => Number(cell.textContent)),
    ]),
  );
  fireEvent.click(screen.getByRole("button", { name: /Bo stick/ }));
  const select = await screen.findByRole("combobox", { name: "Weapon" });
  // Independently check every button against the PHB p. 38 Bo stick row.
  const reference = [-9, -7, -5, -3, -1, 0, 1, 0, 3];
  const buttons = [...container.querySelectorAll(".armor-buttons button")];
  expect(buttons).toHaveLength(9);
  buttons.forEach((button, i) => {
    fireEvent.click(button);
    const text = container.querySelector(".attack-preview strong")?.textContent;
    expect(text).toContain(armorTypes[i]);
    expect(Number(text?.split(" · ").at(-1))).toBe(reference[i]);
  });
  for (const w of weapons) {
    fireEvent.change(select, { target: { value: w.name } });
    expect(labels(".armor-buttons span")).toEqual(armorTypes);
    expect(labels(".armor-buttons b").map(Number), w.name).toEqual(w.values);
    expect(paper.get(w.name), w.name).toEqual(w.values);
  }
});
it("04.13 keeps separate melee and thrown rows and never assigns an ambiguous weapon a profile", () => {
  const result = sheetValues(sheet, conditions, {
    ...gear,
    items: [
      weapon("a", "Knife", "Dagger", "equipped"),
      weapon("b", "Mace", "Mace", "equipped"),
    ],
  });
  expect(result.attacks[0].modes.map((m) => m.weapon.name)).toEqual([
    "Dagger",
    "Thrown dagger",
  ]);
  expect(result.attacks[1].modes).toEqual([]);
});
it("04.13 strips DM-only material and rejects a stale character, equipment change or expired condition", async () => {
  const read = () => printSnapshot(sheet, gear, conditions);
  expect(JSON.stringify(await read())).not.toContain("DM ONLY");
  post.mockResolvedValueOnce({ ...gear, characterId: "someone-else" });
  await expect(read()).rejects.toThrow(/different character/);
  post.mockResolvedValueOnce({ ...gear, revision: 6 });
  await expect(read()).rejects.toThrow(/changed/);
  post
    .mockResolvedValueOnce(gear)
    .mockResolvedValueOnce({ ...conditions, now: 4000 });
  await expect(read()).rejects.toThrow(/changed/);
  post
    .mockResolvedValueOnce(gear)
    .mockResolvedValueOnce({ ...conditions, sheetRevision: 4 });
  await expect(read()).rejects.toThrow(/changed/);
});
it("04.13 prints a compact saved record by default, preserves zeroes and blocks changed snapshots before printing", async () => {
  const print = vi.spyOn(window, "print").mockImplementation(() => {});
  const close = vi.fn();
  const { unmount } = render(
    <PrintSheet
      sheet={sheet}
      displayedGear={gear}
      displayedConditions={conditions}
      close={close}
    />,
  );
  const paper = await screen.findByRole("article", {
    name: "Reed printable character sheet",
  });
  expect(paper.textContent).not.toContain("DM ONLY");
  expect(paper.textContent).toContain("0 / 20");
  expect(paper.textContent).toContain("Base 0");
  expect(paper.querySelector(".paper-charts")).toBeNull();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(paper.querySelectorAll(".paper-armor tbody tr")).toHaveLength(2);
  expect(paper.querySelectorAll(".paper-matrix td")).toHaveLength(21);
  fireEvent.click(screen.getByRole("button", { name: "Print / Save PDF" }));
  await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  post.mockResolvedValueOnce({ ...gear, revision: 7 });
  fireEvent.click(screen.getByRole("button", { name: "Print / Save PDF" }));
  expect((await screen.findByRole("alert")).textContent).toContain("changed");
  expect(print).toHaveBeenCalledTimes(1);
  unmount();
  print.mockRestore();
});

it("13.7 shows adjusted stats, equipped attacks, five saves and carried gear without referee notes", async () => {
  const data = await printSnapshot(sheet, gear, conditions);
  const { container } = render(
    <CharacterReference data={data} editable={false} />,
  );
  const stats = container.querySelector(".reference-stats")!.textContent;
  expect(stats).toContain("0 / 20");
  expect(stats).toContain("AC-1");
  const groups = container.querySelectorAll("details");
  expect(groups[0].open).toBe(true);
  expect(groups[0].textContent).toContain("Dawn +2");
  expect(groups[0].textContent).toContain("+3 to hit");
  expect(groups[0].textContent).toMatch(/S\/M .* · L .* · \+4 damage/);
  expect(groups[0].textContent).not.toContain("Spare");
  expect(groups[1].querySelectorAll(".reference-row")).toHaveLength(5);
  expect(groups[2].textContent).toContain("Spare");
  expect(groups[2].textContent).not.toContain("Dagger");
  expect(container.textContent).toContain("Blessing");
  expect(container.textContent).not.toMatch(/DM ONLY|Memorized spells/);
  expect(container.querySelector("button")).toBeNull();
});
it("13.7 keeps missing HP unknown and shows prepared and used spells by class", async () => {
  const data = await printSnapshot(sheet, gear, conditions);
  data.sheet = {
    ...sheet,
    classes: [{ ...sheet.classes[0], label: "Cleric" }],
    fields: { ...sheet.fields, currentHp: undefined },
  };
  data.spells = [
    {
      id: "1",
      name: "Light",
      source: "Cleric",
      rank: 1,
      ready: 1,
      spent: 1,
      book: "",
      notes: "",
      custom: false,
    },
  ];
  const { container } = render(<CharacterReference data={data} editable />);
  expect(container.textContent).toContain("— / 20");
  expect(container.textContent).toContain("Memorized spells");
  expect(container.textContent).toContain("1 ready · 1 spent");
});
it("13.7 changes only current HP and protects the maximum, temporary bonuses and other drafts", async () => {
  const data = await printSnapshot(sheet, gear, conditions);
  data.conditions.entries[0] = {
    ...data.conditions.entries[0],
    adjustments: [{ target: "currentHp", mode: "add", value: 2 }],
  };
  post.mockClear();
  render(<CharacterReference data={data} editable />);
  fireEvent.click(
    screen.getByRole("button", { name: "Edit current HP, 2 / 20" }),
  );
  const input = screen.getByLabelText("Base current HP");
  expect(input).toHaveProperty("value", "0");
  const save = () => fireEvent.click(screen.getByLabelText("Save HP"));
  fireEvent.change(input, { target: { value: "21" } });
  save();
  expect((await screen.findByRole("alert")).textContent).toMatch(/maximum HP/);
  fireEvent.change(input, { target: { value: "-2" } });
  const draft = {
    characterId: sheet.characterId,
    base: 3,
    changes: { strength: 15 },
  };
  stageSheet(sheet.characterId, null, draft);
  try {
    save();
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /pending sheet edits/,
    );
    expect(post).not.toHaveBeenCalled();
  } finally {
    stageSheet(sheet.characterId, draft, null);
  }
  post.mockResolvedValueOnce({ characterId: "hero", revision: 4 });
  save();
  await screen.findByRole("button", { name: /Edit current HP/ });
  expect(post).toHaveBeenCalledTimes(1);
  expect(post).toHaveBeenCalledWith("sheet.update", {
    characterId: "hero",
    section: "basics",
    expectedRevision: 3,
    changes: { currentHp: -2 },
  });
});
it("13.7 prevents saving a stale HP edit", async () => {
  const data = await printSnapshot(sheet, gear, conditions);
  const { rerender } = render(<CharacterReference data={data} editable />);
  fireEvent.click(screen.getByRole("button", { name: /Edit current HP/ }));
  fireEvent.change(screen.getByLabelText("Current HP"), {
    target: { value: "4" },
  });
  rerender(
    <CharacterReference
      data={{ ...data, sheet: { ...sheet, revision: 4 } }}
      editable
    />,
  );
  expect(screen.getByLabelText("Save HP")).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByLabelText("Cancel HP edit"));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(post).not.toHaveBeenCalledWith("sheet.update", expect.anything());
});
