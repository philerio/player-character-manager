import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CharacterModal } from "../src/components/CharacterRegistration";
import { AppError } from "../src/app/errors";
import type { SheetPlayer } from "../src/google-sheets-api";

const player: SheetPlayer = {
  playerId: "p1",
  displayName: "Player",
  role: "player",
  active: true,
  territoriesEnabled: true,
  retainersEnabled: true,
};
const dm: SheetPlayer = {
  ...player,
  playerId: "dm",
  role: "dm",
  displayName: "DM",
};
const old = {
  characterId: "old",
  playerId: "p1",
  name: "Sable Grey",
  class: "Thief",
  level: 3,
};
const props = {
  currentPlayer: player,
  canClose: true,
  onClose: () => {},
};
function set(label: string | RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const save = () => click("Create Character");
function fill() {
  set("Character name", "Sable Grey");
  set("Class", "Fighter");
  set("Strength", "18");
  set("Intelligence", "14");
  set("Wisdom", "10");
  set("Dexterity", "15");
  set("Constitution", "15");
  set("Charisma", "12");
}

it("04.4 lists missing entries, validates the adjusted scores and submits three distinct careers only once", () => {
  const onSave = vi.fn();
  render(<CharacterModal {...props} onSave={onSave} />);
  set("Character name", "Sable Grey");
  save();
  expect(screen.getByRole("alert").textContent).toBe(
    "Sable Grey needs Class, Strength, Intelligence, Wisdom, Dexterity, Constitution, Charisma.",
  );
  expect(document.activeElement).toBe(screen.getByLabelText("Class"));
  fill();
  set(/Exceptional Strength/, "00");
  set("Wisdom", "26");
  save();
  expect(screen.getByRole("alert").textContent).toMatch(/Wisdom.*25/);
  set("Wisdom", "10");
  click("Add class");
  set("Class 2", "Fighter");
  save();
  expect(screen.getByRole("alert").textContent).toMatch(/different class/);
  set("Class 2", "Magic-User");
  set("Starting level 2", "4");
  click("Add class");
  set("Class 3", "Thief");
  set("Starting level 3", "2");
  expect(onSave).not.toHaveBeenCalled();
  save();
  fireEvent.submit(screen.getByLabelText("Character name").closest("form")!);
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({
      name: "Sable Grey",
      className: "Fighter",
      level: 1,
      exceptionalStrength: 100,
      additionalClasses: [
        { label: "Magic-User", level: 4 },
        { label: "Thief", level: 2 },
      ],
    }),
  );
});

it("04.4 offers the owner's saved sheet and resets permission for a duplicate if the matches change", () => {
  const onSave = vi.fn(),
    onPreview = vi.fn();
  const other = { ...old, characterId: "private", playerId: dm.playerId };
  const view = render(
    <CharacterModal
      {...props}
      onPreview={onPreview}
      characters={[other, old]}
      onSave={onSave}
    />,
  );
  set("Character name", "  SABLE    grey ");
  click("Review Sable Grey’s sheet");
  expect(onPreview).toHaveBeenCalledWith("old");
  fill();
  save();
  expect(screen.getByRole("alert").textContent).toMatch(/separate character/);
  fireEvent.click(screen.getByRole("checkbox"));
  view.rerender(
    <CharacterModal
      {...props}
      onPreview={onPreview}
      characters={[old, other, { ...old, characterId: "another" }]}
      onSave={onSave}
    />,
  );
  save();
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  save();
  expect(onSave).toHaveBeenCalledWith(
    expect.objectContaining({ confirmedSameNameIds: ["old", "another"] }),
  );
});

it("06.4 never renders a registration form for DMs", () => {
  const view = render(
    <CharacterModal {...props} currentPlayer={dm} onSave={vi.fn()} />,
  );
  expect(view.container.querySelector("form")).toBeNull();
});
it("04.4 keeps input after a conflict and drops hidden percentile and class fields", async () => {
  const onSave = vi
    .fn()
    .mockRejectedValueOnce(
      new AppError("conflict", "Check this player's roster."),
    )
    .mockResolvedValue(undefined);
  const refreshRoster = vi.fn().mockResolvedValue(undefined);
  render(
    <CharacterModal
      {...props}
      onSave={onSave}
      refreshRoster={refreshRoster}
      characters={[{ ...old, playerId: "dm" }]}
    />,
  );
  fill();
  expect(screen.queryByLabelText("Player")).toBeNull();
  expect(screen.queryByRole("checkbox")).toBeNull();
  set(/Exceptional Strength/, "00");
  set("Strength", "17");
  expect(screen.queryByLabelText(/Exceptional Strength/)).toBeNull();
  click("Add class");
  click("Remove last class");
  save();
  await waitFor(() => expect(refreshRoster).toHaveBeenCalledTimes(1));
  expect((await screen.findByRole("alert")).textContent).toMatch(
    /Check this player/,
  );
  save();
  expect(onSave).toHaveBeenCalledTimes(2);
  expect(onSave.mock.calls[1][0]).toEqual(onSave.mock.calls[0][0]);
  expect(onSave.mock.calls[1][0]).toMatchObject({
    playerName: "Player",
    name: "Sable Grey",
    additionalClasses: [],
    scores: { strength: 17 },
    exceptionalStrength: undefined,
  });
});
