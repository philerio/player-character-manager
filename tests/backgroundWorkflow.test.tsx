import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAppController } from "../src/app/useAppController";
import { createMockBootstrap } from "../src/app/mockData";
import { loadJournalDraft } from "../src/app/journalStorage";
import { getDemoBootstrap } from "../src/app/demoApi";
import * as api from "../src/google-sheets-api";
const fixture = createMockBootstrap();
afterEach(() => vi.useRealTimers());
async function ready(result: { current: ReturnType<typeof useAppController> }) {
  await waitFor(
    () =>
      expect(
        Object.values(result.current.background.resources).every(
          (resource) => resource.status === "ready",
        ) && !result.current.background.refreshing,
      ).toBe(true),
    { timeout: 5000 },
  );
}
it("sends ordinary journal edits after a debounce without clicking Sync", async () => {
  const { result } = renderHook(() => useAppController());
  await ready(result);
  const create = vi.spyOn(api, "saveJournalEntry");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(() =>
    result.current.saveCampaignJournalEntry({
      title: "Automatic notes",
      tags: [],
      notes: "No Sync click needed",
    }),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2499);
  });
  expect(create).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  vi.useRealTimers();
  await waitFor(() => expect(loadJournalDraft("demo-character")).toBeNull(), {
    timeout: 5000,
  });
  expect(create).toHaveBeenCalledTimes(1);
  expect(
    getDemoBootstrap("demo-character").journal.some(
      (entry) => entry.title === "Automatic notes",
    ),
  ).toBe(true);
}, 30_000);
it("keeps notes queued offline and resumes safely after reconnecting", async () => {
  const { result } = renderHook(() => useAppController());
  await ready(result);
  const connection = vi
    .spyOn(navigator, "onLine", "get")
    .mockReturnValue(false);
  act(() => window.dispatchEvent(new Event("offline")));
  await act(() =>
    result.current.saveCampaignJournalEntry({
      title: "Offline notes",
      tags: [],
      notes: "Preserve me",
    }),
  );
  expect(loadJournalDraft("demo-character")?.operations).toHaveLength(1);
  expect(result.current.background.online).toBe(false);
  expect(
    getDemoBootstrap("demo-character").journal.some(
      (entry) => entry.title === "Offline notes",
    ),
  ).toBe(false);
  connection.mockReturnValue(true);
  act(() => window.dispatchEvent(new Event("online")));
  await waitFor(() => expect(loadJournalDraft("demo-character")).toBeNull(), {
    timeout: 5000,
  });
  expect(
    getDemoBootstrap("demo-character").journal.filter(
      (entry) => entry.title === "Offline notes",
    ),
  ).toHaveLength(1);
}, 30_000);
it("ignores a late read even after switching A to B and back to A", async () => {
  let resolve!: (
    value: Awaited<ReturnType<typeof api.loadJournalData>>,
  ) => void;
  let aCalls = 0;
  vi.spyOn(api, "loadJournalData").mockImplementation(async (id) => {
    if (id === "demo-character" && ++aCalls === 1)
      return new Promise((done) => {
        resolve = done;
      });
    return {
      ok: true,
      characterId: id,
      journal:
        id === "demo-character"
          ? [{ ...fixture.journal[0], title: "Newest notes" }]
          : [],
    };
  });
  const { result } = renderHook(() => useAppController());
  await waitFor(() => expect(resolve).toBeTypeOf("function"));
  await act(() => result.current.selectCharacter("demo-character-2"));
  await ready(result);
  await act(() => result.current.selectCharacter("demo-character"));
  await ready(result);
  await act(async () => {
    resolve({
      ok: true,
      characterId: "demo-character",
      journal: [{ ...fixture.journal[0], title: "Obsolete notes" }],
    });
    await Promise.resolve();
  });
  expect(result.current.journalEntries[0].title).toBe("Newest notes");
  expect(api.loadCachedSheetData("demo-character")?.journal[0].title).toBe(
    "Newest notes",
  );
}, 30_000);

async function dmController() {
  window.history.replaceState({}, "", "/?demo=dm");
  vi.resetModules();
  const { useAppController: useDmController } =
    await import("../src/app/useAppController");
  const dmApi = await import("../src/google-sheets-api");
  const storage = await import("../src/app/journalStorage");
  const { result } = renderHook(() => useDmController());
  await ready(result);
  expect(result.current.currentPlayer?.role).toBe("dm");
  return { result, dmApi, storage };
}
it("automatically saves DM changes on a player’s character once after the last edit", async () => {
  const { result, dmApi, storage } = await dmController();
  expect(result.current.dmOwnsSelectedCharacter).toBe(false);
  const create = vi.spyOn(dmApi, "saveJournalEntry");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  await act(() =>
    result.current.saveCampaignJournalEntry({
      title: "DM note",
      tags: [],
      notes: "First draft",
    }),
  );
  await advance(1500);
  act(() =>
    result.current.setEditingJournalEntry(result.current.journalEntries[0]),
  );
  await act(() =>
    result.current.saveCampaignJournalEntry({
      title: "DM note",
      tags: [],
      notes: "Final draft",
    }),
  );
  await advance(2499);
  expect(create).not.toHaveBeenCalled();
  await advance(1);
  vi.useRealTimers();
  await waitFor(() =>
    expect(storage.loadJournalDraft("demo-character")).toBeNull(),
  );
  expect(create).toHaveBeenCalledTimes(1);
  expect(create.mock.calls[0][0].notes).toBe("Final draft");
  expect((await dmApi.loadTabSyncRevisions("demo-character")).journal).toBe(1);
}, 30000);
it("continues automatically saving journal changes for a DM-owned character", async () => {
  const { result, dmApi, storage } = await dmController();
  await expect(
    result.current.createCharacter({
      playerName: "Demo DM",
      targetPlayerId: "demo-dm",
      name: "New PC",
      className: "Fighter",
      level: 1,
      scores: {
        strength: 17,
        intelligence: 10,
        wisdom: 12,
        dexterity: 13,
        constitution: 16,
        charisma: 11,
      },
    }),
  ).rejects.toThrow(/Players can register/);
  // Simulate a pre-existing DM-owned PC without granting creation rights.
  act(() =>
    result.current.setCharacters((items) =>
      items.map((c) =>
        c.characterId === result.current.selectedCharacterId
          ? { ...c, playerId: "demo-dm" }
          : c,
      ),
    ),
  );
  expect(result.current.dmOwnsSelectedCharacter).toBe(true);
  const id = result.current.selectedCharacterId;
  const create = vi.spyOn(dmApi, "saveJournalEntry");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(() =>
    result.current.saveCampaignJournalEntry({
      title: "My character note",
      tags: [],
      notes: "Automatic save",
    }),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2500);
  });
  vi.useRealTimers();
  await waitFor(() => expect(storage.loadJournalDraft(id)).toBeNull());
  expect(create).toHaveBeenCalledTimes(1);
}, 30_000);
