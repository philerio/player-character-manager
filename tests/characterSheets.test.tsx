import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
import { CharacterSheetEditor } from "../src/components/CharacterSheetEditor";
import { CharacterModal } from "../src/components/CharacterRegistration";
import { createMockBootstrap } from "../src/app/mockData";
import { appStorage } from "../src/app/storage";
import {
  openSheet,
  confirmSheet,
  stageSheet,
  loadSheetDraft,
} from "../src/app/services/characterSheet";
import {
  saveSheetCharacter,
  readCharacterSheet,
  postSheetAction,
} from "../src/google-sheets-api";
import { validateResponse } from "../src/app/validation";
import { abilities, fieldNames } from "../shared/characterSheet";

const scores = {
  strength: 18,
  intelligence: 17,
  wisdom: 10,
  dexterity: 14,
  constitution: 11,
  charisma: 9,
};
const register = () =>
  saveSheetCharacter({
    playerName: "Player",
    className: "Fighter",
    name: "Beryl",
    level: 3,
    scores,
    exceptionalStrength: 100,
    additionalClasses: [{ label: "Magic-User", level: 4 }],
  });
it("04.2 requires all six scores, records adjusted paper values and keeps class levels distinct", async () => {
  const onSave = vi.fn();
  const view = render(
    <CharacterModal
      currentPlayer={createMockBootstrap().currentPlayer}
      canClose
      onSave={onSave}
      onClose={() => {}}
    />,
  );
  for (const k of abilities) {
    const field = screen.getByLabelText(fieldNames[k]) as HTMLInputElement;
    expect(field.required).toBe(true);
    fireEvent.change(field, { target: { value: String(scores[k]) } });
  }
  fireEvent.change(screen.getByLabelText(/Exceptional Strength/), {
    target: { value: "100" },
  });
  fireEvent.change(screen.getByLabelText("Class"), {
    target: { value: "Fighter" },
  });
  fireEvent.change(screen.getByLabelText("Character name"), {
    target: { value: "Beryl" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add class" }));
  fireEvent.change(screen.getByLabelText("Class 2"), {
    target: { value: "Magic-User" },
  });
  fireEvent.change(screen.getByLabelText("Starting level 2"), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Create Character" }));
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({
      scores,
      exceptionalStrength: 100,
      additionalClasses: [{ label: "Magic-User", level: 4 }],
    }),
  );
  view.unmount();
  const pc = await register();
  expect(pc.classLevels).toEqual([3, 4]);
  const sheet = await readCharacterSheet(pc.characterId);
  expect(sheet.fields).toEqual({ ...scores, exceptionalStrength: 100 });
  expect(sheet.classes.map((c) => c.level)).toEqual([3, 4]);
  expect(() =>
    validateResponse("sheet.read", { ok: true, sheet }, "another-id"),
  ).toThrow();
  expect(() =>
    validateResponse(
      "sheet.read",
      {
        ok: true,
        sheet: { ...sheet, fields: { ...sheet.fields, alignment: "" } },
      },
      pc.characterId,
    ),
  ).toThrow();
});
it("13.7 lets a player set current HP from their normal sheet without switching to Edit Sheet", async () => {
  const character = await register();
  const { characterId } = character;
  await postSheetAction("sheet.update", {
    characterId,
    expectedRevision: 1,
    section: "basics",
    changes: { currentHp: 4, maximumHp: 12, armorClass: 0 },
  });
  const onSnapshot = vi.fn();
  render(
    <CharacterSheetEditor
      character={character}
      isDm={false}
      onSnapshot={onSnapshot}
    />,
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Edit current HP, 4 / 12" }),
  );
  fireEvent.change(screen.getByLabelText("Current HP"), {
    target: { value: "0" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save HP" }));
  await screen.findByRole("button", { name: "Edit current HP, 0 / 12" });
  expect((await readCharacterSheet(characterId, true)).fields).toMatchObject({
    currentHp: 0,
    maximumHp: 12,
    armorClass: 0,
  });
  // The editor publishes the roster snapshot in an effect after rendering HP.
  await waitFor(() =>
    expect(onSnapshot.mock.calls.at(-1)?.[0]?.fields.currentHp).toBe(0),
  );
  expect(loadSheetDraft(characterId)).toBeNull();
});
it("04.4 shows only the confirmed paper values, including 18/00 and zeroes, without changing a pending draft", async () => {
  const character = await register();
  const { characterId } = character;
  await postSheetAction("sheet.update", {
    characterId,
    expectedRevision: 1,
    section: "basics",
    changes: { currentHp: 0, maximumHp: 12, armorClass: 0 },
  });
  const draft = { characterId, base: 2, changes: { armorClass: -3 } };
  stageSheet(characterId, null, draft);
  const onSnapshot = vi.fn();
  render(
    <CharacterSheetEditor
      character={character}
      isDm={false}
      onSnapshot={onSnapshot}
    />,
  );
  await screen.findByRole("button", { name: "Edit Sheet" });
  const record = screen.getByRole("region", {
    name: "Beryl character sheet",
  });
  expect(record.textContent).toContain(
    "Fighter · Level 3 / Magic-User · Level 4",
  );
  expect(record.textContent).toContain("Beryl needs Race, Alignment.");
  expect(record.textContent).toContain("pending changes");
  expect(
    [
      ...record.querySelectorAll(
        ".record-details .record-value,.record-abilities .record-value",
      ),
    ].map((e) => e.textContent),
  ).toEqual(["—", "—", "0 / 12", "0", "18/00", "17", "10", "14", "11", "9"]);
  expect(record.querySelector("input,select,textarea")).toBeNull();
  await waitFor(() => expect(onSnapshot).toHaveBeenCalledTimes(1));
  expect(loadSheetDraft(characterId)).toEqual(draft);
  expect((await readCharacterSheet(characterId)).revision).toBe(2);
  fireEvent.click(screen.getByRole("button", { name: "Edit Sheet" }));
  expect((screen.getByLabelText("AC") as HTMLInputElement).value).toBe("-3");
  fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Done" })[0]);
  expect((await readCharacterSheet(characterId)).revision).toBe(2);
  expect(record.querySelector("textarea")).toBeNull();
});
it("04.5 previews only the active draft, restores discarded scores and keeps recorded HP and AC", async () => {
  const character = await register();
  const { characterId } = character;
  const changes = { currentHp: 0, maximumHp: 22, armorClass: -1 };
  await postSheetAction("sheet.update", {
    characterId,
    expectedRevision: 1,
    section: "basics",
    changes,
  });
  stageSheet(characterId, null, {
    characterId,
    base: 2,
    changes: { exceptionalStrength: 51, constitution: 18, dexterity: 17 },
  });
  const input = { character, isDm: false, onSnapshot: vi.fn() };
  const ui = render(<CharacterSheetEditor {...input} />);
  const value = (key: string) =>
    screen.getByText(key, { selector: "dt" }).nextElementSibling?.textContent;
  const edit = async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Edit Sheet" }));
  const done = () =>
    fireEvent.click(screen.getAllByRole("button", { name: "Done" })[0]);
  const put = (name: string, value: string) =>
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  await screen.findByText("Ability modifiers");
  expect(value("Melee damage")).toBe("+6");
  expect(value("AC adjustment")).toBe("0");
  await edit();
  expect(screen.getByText("Ability modifiers · preview")).toBeDefined();
  expect(value("Melee damage")).toBe("+3");
  expect(value("AC adjustment")).toBe("-3");
  expect(value("Fighter · levels 1–9")).toBe("+4");
  expect(value("Magic-User · levels 1–11")).toBe("+2");
  fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
  expect(value("Melee damage")).toBe("+6");
  expect(value("AC adjustment")).toBe("0");
  put("Strength", "17");
  put("Dexterity", "18");
  put("Constitution", "18");
  put("Race", "Elf");
  expect(value("Melee damage")).toBe("+1");
  expect(value("Additional languages")).toBe("2");
  expect(value("AC adjustment")).toBe("-4");
  done();
  await screen.findByRole("button", { name: "Edit Sheet" });
  const saved = await readCharacterSheet(characterId);
  expect(saved.fields).toEqual({
    ...scores,
    ...changes,
    race: "Elf",
    strength: 17,
    dexterity: 18,
    constitution: 18,
  });
  ui.unmount();
  render(<CharacterSheetEditor {...input} />);
  await screen.findByText("Ability modifiers");
  expect(value("AC adjustment")).toBe("-4");
  expect(screen.getByText("0 / 22")).toBeDefined();
  await edit();
  put("Dexterity", "19");
  expect(screen.getByText(/No table entry/)).toBeDefined();
  expect(screen.queryByText("AC adjustment")).toBeNull();
  put("Dexterity", "");
  expect(screen.getByText("Enter Dexterity to see modifiers.")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
  done();
  expect((await readCharacterSheet(characterId)).revision).toBe(saved.revision);
});
it("04.6 edits a career path in place, protects drafts and uses only active classes", async () => {
  const character = await register();
  const input = { character, isDm: false, onSnapshot: vi.fn() };
  const view = render(<CharacterSheetEditor {...input} />);
  const edit = async () =>
    fireEvent.click(await screen.findByRole("button", { name: "Edit Sheet" }));
  const put = (key: string, value: string) =>
    fireEvent.change(screen.getByLabelText(key), { target: { value } });
  const done = async () => {
    fireEvent.click(screen.getAllByText("Done")[0]);
    await screen.findByRole("button", { name: "Edit Sheet" });
  };
  await edit();
  put("Race", "Human");
  put("Strength table", "Male");
  put("Career progression", "sequential");
  put("Class 2 level", "3");
  expect(screen.getByText(/Earlier abilities return/)).toBeDefined();
  expect(screen.queryByText(/Standard melee rate/)).toBeNull();
  expect(screen.getByText(/previous class is inactive/)).toBeDefined();
  expect(loadSheetDraft(character.characterId)?.careers?.sequential).toBe(true);
  await done();
  const record = await readCharacterSheet(character.characterId);
  expect(record.classes.map((c) => [c.kind, c.level])).toEqual([
    ["single", 3],
    ["single", 3],
  ]);
  expect(record.fields.strength).toBe(18);
  view.unmount();
  render(<CharacterSheetEditor {...input} />);
  await edit();
  put("Class 2 level", "4");
  expect(screen.getByText(/Standard melee rate/)).toBeDefined();
  expect(screen.queryByText(/before dividing/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
  expect(screen.getByText(/Earlier abilities return/)).toBeDefined();
  put("Class 2 level", "4");
  await done();
  expect(screen.getByText(/Only the current profession/)).toBeDefined();
  expect(loadSheetDraft(character.characterId)).toBeNull();
});
it("04.7 previews career changes and keeps weapon checks separate from paper values and writes", async () => {
  const character = await register();
  const { characterId } = character;
  await postSheetAction("sheet.update", {
    characterId,
    expectedRevision: 1,
    section: "basics",
    changes: {
      weapons: "Longsword\nDagger",
      currentHp: 5,
      maximumHp: 12,
      armorClass: -3,
    },
  });
  const original = await readCharacterSheet(characterId);
  const { container } = render(
    <CharacterSheetEditor
      character={character}
      isDm={false}
      onSnapshot={vi.fn()}
    />,
  );
  const attack = () =>
    container.querySelector(".combat-attack h5")?.textContent;
  const preview = () => container.querySelector(".attack-preview")?.textContent;
  const choose = (name: string, value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name }), {
      target: { value },
    });
  const card = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Weapon vs. armor" }));
    await screen.findByRole("combobox", { name: "Weapon" });
    return screen.getByRole("dialog", {
      name: "Weapon vs. armor",
    }) as HTMLDialogElement;
  };
  const edit = await screen.findByRole("button", { name: "Edit Sheet" });
  expect(attack()).toContain("THAC0 18");
  expect(container.querySelector(".weapon-rows")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Combat" }));
  const popup = await card();
  fireEvent.click(screen.getByText("Longsword", { selector: "h6" }));
  expect(popup.open).toBe(true);
  expect(container.querySelectorAll(".weapon-rows section")).toHaveLength(3);
  expect(preview()).toContain("Roll modifier +3");
  expect(preview()).not.toContain("requires");
  choose("Armor type", "Full Plate");
  expect(preview()).toContain("Roll modifier +1");
  choose("Target AC", "-1");
  expect(preview()).toContain("AC -1 requires a total of 19");
  choose("Armor type", "Field Plate");
  expect(preview()).toContain("Roll modifier +2");
  expect(preview()).toContain("AC -1 requires a total of 19");
  choose("Weapon", "Thrown dagger");
  choose("Range", "Medium");
  expect(preview()).toContain("Roll modifier -6");
  fireEvent.click(popup);
  expect(popup.open).toBe(false);
  expect(document.activeElement).toBe(
    container.querySelector(".weapon-toggle"),
  );
  expect(container.querySelector(".weapon-rows")).toBeNull();
  await card();
  expect(preview()).toContain("No armor adjustment");
  expect(preview()).not.toContain("requires");
  expect(loadSheetDraft(characterId)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close weapon card" }));
  expect(popup.open).toBe(false);
  fireEvent.click(edit);
  fireEvent.change(screen.getByLabelText("Class 1 level"), {
    target: { value: "4" },
  });
  expect(attack()).toContain("THAC0 17");
  await card();
  choose("Target AC", "0");
  expect(preview()).toContain("AC 0 requires a total of 17");
  expect(preview()).toContain("Roll modifier +3");
  fireEvent(popup, new Event("cancel", { cancelable: true }));
  expect(popup.open).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Discard draft" }));
  expect(attack()).toContain("THAC0 18");
  expect(await readCharacterSheet(characterId)).toEqual(original);
});
it("04.4 edits a paper sheet in place and confirms the optional equipment and skills before returning to reading", async () => {
  const character = await register();
  const { characterId } = character;
  const input = { character, isDm: false, onSnapshot: vi.fn() };
  const ui = render(<CharacterSheetEditor {...input} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Sheet" }));
  const put = (k: string, value: string) =>
    fireEvent.change(screen.getByLabelText(k), { target: { value } });
  put("Current HP", "13");
  put("Maximum HP", "10");
  expect((screen.getAllByText("Done")[0] as HTMLButtonElement).disabled).toBe(
    true,
  );
  put("Current HP", "0");
  put("Exceptional Strength", "01");
  put("Weapons", "Longsword\nBow");
  put("Armor and shields", "Chain mail");
  put("Carried gear", "Rope\nLantern\n");
  put("Other equipment", "Spare saddle");
  put("Weapon proficiencies", "Longsword");
  put("Secondary skills", "Carpenter");
  fireEvent.click(screen.getAllByText("Done")[0]);
  await screen.findByRole("button", { name: "Edit Sheet" });
  expect(screen.getByText("18/01")).toBeDefined();
  expect(loadSheetDraft(characterId)).toBeNull();
  expect((await readCharacterSheet(characterId)).fields).toMatchObject({
    exceptionalStrength: 1,
    currentHp: 0,
    maximumHp: 10,
    weapons: "Longsword\nBow",
    armorAndShields: "Chain mail",
    carriedGear: "Rope\nLantern\n",
    otherEquipment: "Spare saddle",
    weaponProficiencies: "Longsword",
    secondarySkills: "Carpenter",
  });
  ui.unmount();
  render(<CharacterSheetEditor {...input} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Sheet" }));
  expect(
    (screen.getByLabelText("Carried gear") as HTMLTextAreaElement).value,
  ).toBe("Rope\nLantern\n");
  put("Carried gear", "");
  put("Exceptional Strength", "00");
  fireEvent.click(screen.getAllByText("Done")[1]);
  await screen.findByRole("button", { name: "Edit Sheet" });
  expect(screen.getByText("18/00")).toBeDefined();
  expect(
    (await readCharacterSheet(characterId)).fields.carriedGear,
  ).toBeUndefined();
});
it("04.2 scopes drafts by account and character, detects competing edits and acknowledges only matching readback", async () => {
  const { characterId } = await register();
  const { sheet } = await openSheet(characterId);
  const draft = {
    characterId,
    base: sheet.revision,
    changes: { armorClass: 0 },
  };
  stageSheet(characterId, null, draft);
  expect(loadSheetDraft("other")).toBeNull();
  appStorage.setItem("pcm-draft-account", "another-owner");
  expect(loadSheetDraft(characterId)).toBeNull();
  appStorage.removeItem("pcm-draft-account");
  expect(() => stageSheet(characterId, null, draft)).toThrow(/another tab/);
  await postSheetAction("sheet.update", {
    characterId,
    expectedRevision: 1,
    section: "basics",
    changes: { armorClass: 4 },
  });
  const newer = await openSheet(characterId);
  expect(newer.draft).toEqual(draft);
  await expect(confirmSheet(newer.sheet, draft)).rejects.toMatchObject({
    code: "conflict",
  });
  expect(loadSheetDraft(characterId)).toEqual(draft);
  await postSheetAction("sheet.update", {
    characterId,
    expectedRevision: 2,
    section: "basics",
    changes: { armorClass: 0 },
  });
  expect((await openSheet(characterId)).draft).toBeNull();
  expect(loadSheetDraft(characterId)).toBeNull();
});
it("04.2 closing the editor flushes a valid pending edit to the original character", async () => {
  const pc = await register();
  const ui = render(<CharacterSheetEditor character={pc} isDm={false} />);
  const hp = await screen.findByLabelText("Current HP");
  fireEvent.change(hp, { target: { value: "0" } });
  expect(loadSheetDraft(pc.characterId)?.changes).toEqual({ currentHp: 0 });
  ui.unmount();
  await waitFor(() => expect(loadSheetDraft(pc.characterId)).toBeNull());
  expect((await readCharacterSheet(pc.characterId)).fields.currentHp).toBe(0);
});
