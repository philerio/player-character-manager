import { afterEach, expect, it, vi } from "vitest";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
  renderHook,
} from "@testing-library/react";
import { createMockBootstrap } from "../src/app/mockData";
import { webcrypto } from "node:crypto";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function setup(role: "dm" | "player" = "player") {
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788/");
  vi.resetModules();
  const api = await import("../src/google-sheets-api");
  const { appStorage } = await import("../src/app/storage");
  const { journalService } = await import("../src/app/services/journal");
  const { loadJournalDraft } = await import("../src/app/journalStorage");
  const { loadRetainerDraft, saveRetainerDraft } =
    await import("../src/app/retainerStorage");
  const { inspectDraft } = await import("../src/app/services/review");
  const { reconcileDraft } = await import("../src/app/services/recovery");
  const storage = await import("../src/app/territoryStorage");
  const campaign = createMockBootstrap(role),
    pc = campaign.characters[0],
    id = pc.characterId;
  const revisions = { retainers: 1, territories: 1, journal: 1, wallet: 0 };
  appStorage.setItem("pcm-session-token", "secret-token");
  api.saveSharedRosterCache(campaign);
  api.rememberCharacter(id);
  vi.spyOn(api, "loadTabSyncRevisions").mockResolvedValue(revisions);
  vi.spyOn(api, "loadJournalData").mockImplementation(async () => ({
    ok: true,
    characterId: id,
    journal: structuredClone(campaign.journal),
  }));
  vi.spyOn(api, "loadRetainerData").mockImplementation(async () => ({
    ok: true,
    characterId: id,
    retainers: structuredClone(campaign.retainers),
  }));
  vi.spyOn(api, "loadTerritoryStatus").mockImplementation(async () => ({
    ...structuredClone(campaign),
    customMissions: structuredClone(campaign.customMissions ?? []),
    characterId: id,
  }));
  const edit = (notes: string) =>
    journalService.saveDraft(
      pc,
      campaign.journal,
      { title: "Watch", notes, tags: ["Orders"] },
      campaign.journal[0],
    );
  return {
    revisions,
    api,
    appStorage,
    storage,
    pc,
    id,
    edit,
    campaign,
    loadJournalDraft,
    loadRetainerDraft,
    saveRetainerDraft,
    reconcileDraft,
    inspectDraft,
  };
}

it("03.6 refuses to submit an open form against a version that arrived after editing began", async () => {
  const { pc, id, campaign, loadRetainerDraft, loadJournalDraft } =
    await setup("dm");
  const { journalService } = await import("../src/app/services/journal");
  const { retainerService } = await import("../src/app/services/retainers");
  const entry = campaign.journal[0],
    hire = campaign.retainers[0];
  const visible = [{ ...entry, notes: "Newer note" }];
  expect(() =>
    journalService.saveDraft(
      pc,
      visible,
      { title: "Watch", notes: "Old editor", tags: [] },
      entry,
    ),
  ).toThrow(/changed while/);
  expect(() => journalService.removeDraft(id, visible, entry)).toThrow(
    /changed while/,
  );
  const roster = [{ ...hire, name: "Newer name" }];
  expect(() =>
    retainerService.saveDraft(
      id,
      roster,
      {
        type: "individual",
        name: "Old editor",
        role: "Guard",
        amount: 1,
        costCoin: "gp",
        wageFrequency: "monthly",
      },
      hire,
    ),
  ).toThrow(/changed while/);
  expect(() => retainerService.removeDraft(id, roster, hire)).toThrow(
    /roster changed/,
  );
  expect(loadJournalDraft(id)).toBeNull();
  expect(loadRetainerDraft(id)).toBeNull();
});
async function autosaveFixture(role: "dm" | "player" = "dm") {
  const data = await setup(role);
  const { api, campaign, revisions } = data;
  const { useAppController } = await import("../src/app/useAppController");
  vi.spyOn(api, "postSheetAction").mockRejectedValue(
    new Error("Wallet is separate"),
  );
  vi.spyOn(api, "loadAccountRoster").mockResolvedValue({
    ...campaign,
    ok: true,
  });
  const update = vi
    .spyOn(api, "updateJournalEntry")
    .mockImplementation(async (input) => {
      expect(input.expectedUpdatedAt).toBe(campaign.journal[0].updatedAt);
      revisions.journal++;
      const row = {
        ...campaign.journal[0],
        title: input.title,
        notes: input.notes,
        category: input.tags.join(", "),
        updatedAt: "2026-12-18T12:00:00Z",
      };
      campaign.journal[0] = row;
      return row;
    });
  async function start() {
    const hook = renderHook(() => useAppController());
    if (role === "dm") {
      expect(hook.result.current.section).toBe("command-center");
      expect(hook.result.current.selectedCharacterId).toBe("");
      expect(update).not.toHaveBeenCalled();
      await act(async () => {
        await hook.result.current.selectCharacter(data.id);
        expect(hook.result.current.selectedCharacterId).toBe("");
        hook.result.current.manageRecord(data.id, "wallet");
      });
    }
    await waitFor(() =>
      expect(hook.result.current.background.resources.retainers.status).toBe(
        "ready",
      ),
    );
    await waitFor(() =>
      expect(hook.result.current.background.refreshing).toBe(false),
    );
    return hook;
  }
  return { ...data, start, update };
}

it("04.3 a delayed screen save cannot replace newer journal, hireling or territory data", async () => {
  const { start, api, campaign, id } = await autosaveFixture("player");
  const timers = vi.spyOn(window, "setTimeout");
  const { result } = await start();
  const oldWrite = timers.mock.calls
    .filter(([, delay]) => delay === 200)
    .at(-1)?.[0];
  if (typeof oldWrite !== "function")
    throw Error("Expected the delayed screen save");
  campaign.journal[0].title = "New report";
  campaign.retainers[0].name = "New guard";
  campaign.territories[0].name = "New land";
  await act(() => result.current.background.refreshNow());
  // Simulate a timer already queued when the database response arrived.
  oldWrite();
  const copy = api.loadCachedSheetData(id);
  expect(copy?.journal[0].title).toBe("New report");
  expect(copy?.retainers[0].name).toBe("New guard");
  expect(copy?.territories[0].name).toBe("New land");
});

it("03.8a checks revisions while idle, refreshes changed data and rechecks a stale area on opening", async () => {
  const { start, api, revisions } = await autosaveFixture("player");
  const { result } = await start();
  vi.useFakeTimers({ toFake: ["Date"] });
  const advance = async (ms: number) => {
    vi.setSystemTime(Date.now() + ms);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
  };
  await advance(130_000);
  expect(api.loadAccountRoster).toHaveBeenCalled();
  expect(api.loadTabSyncRevisions).toHaveBeenCalledTimes(2);
  expect(api.loadJournalData).toHaveBeenCalledOnce();
  expect(api.loadRetainerData).toHaveBeenCalledOnce();
  expect(api.loadTerritoryStatus).toHaveBeenCalledOnce();
  revisions.journal++;
  await advance(30_000);
  expect(api.loadJournalData).toHaveBeenCalledTimes(2);
  expect(api.loadTerritoryStatus).toHaveBeenCalledOnce();
  await act(async () => result.current.setSection("territories"));
  expect(api.loadTerritoryStatus).toHaveBeenCalledTimes(2);
  expect(api.loadRetainerData).toHaveBeenCalledTimes(2);
  await advance(610_000);
  expect(api.loadJournalData).toHaveBeenCalledTimes(3);
  await act(() => result.current.background.refreshNow());
  expect(api.loadJournalData).toHaveBeenCalledTimes(4);
});

it("03.8a pauses periodic checks in the background and checks on return", async () => {
  const { start, api } = await autosaveFixture();
  vi.useFakeTimers({ toFake: ["Date"] });
  const scheduled = vi.spyOn(globalThis, "setInterval");
  const stopped = vi.spyOn(globalThis, "clearInterval");
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");
  await start();
  const reads = vi.mocked(api.loadTabSyncRevisions);
  expect(reads).toHaveBeenCalledOnce();
  const timer = scheduled.mock.calls.findIndex(([, ms]) => ms === 30_000);
  expect(timer).toBeGreaterThanOrEqual(0);
  visibility.mockReturnValue("hidden");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    vi.setSystemTime(Date.now() + 90_000);
  });
  expect(stopped).toHaveBeenCalledWith(scheduled.mock.results[timer].value);
  expect(reads).toHaveBeenCalledOnce();
  visibility.mockReturnValue("visible");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(reads).toHaveBeenCalledTimes(2);
  expect(scheduled.mock.calls.filter(([, ms]) => ms === 30_000)).toHaveLength(
    2,
  );
});

it("03.6 holds earlier DM drafts through refresh, additional edits and reload until reviewed", async () => {
  const { edit, id, loadJournalDraft, start, update, campaign, inspectDraft } =
    await autosaveFixture();
  const { saveJournalDraft } = await import("../src/app/journalStorage");
  saveJournalDraft({ ...edit("Written before autosave"), autoSave: undefined });
  edit("Still private");
  const { result } = await start();
  expect(result.current.currentPlayer?.role).toBe("dm");
  expect(result.current.dmOwnsSelectedCharacter).toBe(false);
  await act(() => result.current.background.refreshNow());
  expect(loadJournalDraft(id)?.autoSave).not.toBe(true);
  expect(update).not.toHaveBeenCalled();
  const first = await inspectDraft("journal", id, () => true);
  expect(first.approve).toBeDefined();
  campaign.journal[0].notes = "Another player edited this";
  await expect(first.approve!()).rejects.toMatchObject({ code: "conflict" });
  expect(loadJournalDraft(id)?.autoSave).not.toBe(true);
  campaign.journal[0].notes = loadJournalDraft(id)!.baseEntries[0].notes;
  const current = await inspectDraft("journal", id, () => true);
  await current.approve!();
  await act(() => result.current.background.retryResource("journal"));
  expect(campaign.journal[0].notes).toBe("Still private");
  expect(loadJournalDraft(id)).toBeNull();
});

it.each(["dm", "player"] as const)(
  "03.6 resumes a %s draft after reload and picks up subsequent remote edits on focus",
  async (role) => {
    const { edit, id, loadJournalDraft, start, update, campaign, revisions } =
      await autosaveFixture(role);
    edit("Save me when the connection returns");
    const { result } = await start();
    await waitFor(() => expect(loadJournalDraft(id)).toBeNull(), {
      timeout: 5500,
    });
    expect(update).toHaveBeenCalledTimes(1);
    expect(campaign.journal[0].notes).toBe(
      "Save me when the connection returns",
    );
    expect(result.current.journalDraftDirty).toBe(false);
    campaign.journal[0] = {
      ...campaign.journal[0],
      notes: "Changed on the other device",
    };
    revisions.journal++;
    // A second tab can accept this revision before the first has rendered it.
    const { saveAcceptedTabSyncRevisions } =
      await import("../src/app/syncStorage");
    saveAcceptedTabSyncRevisions(id, revisions);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31_000);
    act(() => window.dispatchEvent(new Event("focus")));
    await waitFor(() =>
      expect(result.current.journalEntries[0].notes).toBe(
        "Changed on the other device",
      ),
    );
    expect(update).toHaveBeenCalledTimes(1);
  },
);

it.each([true, false])(
  "03.6 keeps the original target when switching before autosave, initially online %s",
  async (online) => {
    const { start, api, id, campaign, update, loadJournalDraft } =
      await autosaveFixture();
    const next = "another-character";
    campaign.characters.push({
      ...campaign.characters[0],
      characterId: next,
      name: "Second character",
    });
    api.saveSharedRosterCache(campaign);
    const read = vi.mocked(api.loadJournalData).getMockImplementation()!;
    vi.mocked(api.loadJournalData).mockImplementation(async (target, fresh) =>
      target === id
        ? read(target, fresh)
        : { ok: true, characterId: target, journal: [] },
    );
    vi.mocked(api.loadRetainerData).mockImplementation(async (target) => ({
      ok: true,
      characterId: target,
      retainers: [],
    }));
    vi.mocked(api.loadTerritoryStatus).mockImplementation(async (target) => ({
      ...campaign,
      characterId: target,
      territories: [],
      territoryHexes: [],
      retainers: [],
      scoutingMissions: [],
      customMissions: [],
    }));
    const { result } = await start();
    const network = vi
      .spyOn(navigator, "onLine", "get")
      .mockReturnValue(online);
    if (!online) act(() => window.dispatchEvent(new Event("offline")));
    act(() =>
      result.current.setEditingJournalEntry(result.current.journalEntries[0]),
    );
    await act(() =>
      result.current.saveCampaignJournalEntry({
        title: "Watch",
        notes: "Before switch",
        tags: ["Orders"],
      }),
    );
    act(() => result.current.manageRecord(next, "wallet"));
    expect(result.current.selectedCharacterId).toBe(next);
    if (!online) {
      expect(update).not.toHaveBeenCalled();
      expect(loadJournalDraft(id)).toBeTruthy();
      network.mockReturnValue(true);
      act(() => window.dispatchEvent(new Event("online")));
    }
    await waitFor(() => expect(loadJournalDraft(id)).toBeNull());
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0].characterId).toBe(id);
    expect(result.current.journalEntries).toEqual([]);
    expect(result.current.selectedCharacterId).toBe(next);
  },
);

it("03.6 allows a new hireling to save while conflicting notes remain on the device", async () => {
  const {
    edit,
    id,
    loadJournalDraft,
    start,
    update,
    campaign,
    api,
    loadRetainerDraft,
  } = await autosaveFixture();
  edit("Keep mine");
  campaign.journal[0].notes = "Keep theirs";
  const hire = vi
    .spyOn(api, "saveRetainer")
    .mockImplementation(async (input) => {
      const retainer = {
        ...campaign.retainers[0],
        name: input.name,
        retainerId: "confirmed",
        clientMutationId: input.clientMutationId,
      };
      campaign.retainers.unshift(retainer);
      return { ok: true, retainer, schedule: null };
    });
  const { result } = await start();
  expect(result.current.background.resources.journal.conflict).toBe(true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(() =>
    result.current.saveRetainerRecord({
      type: "individual",
      name: "New hire",
      role: "Scribe",
      amount: 1,
      costCoin: "gp",
      wageFrequency: "monthly",
    }),
  );
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2500);
  });
  vi.useRealTimers();
  await waitFor(() => expect(loadRetainerDraft(id)).toBeNull());
  expect(hire).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
  expect(loadJournalDraft(id)?.entries[0].notes).toBe("Keep mine");
  expect(campaign.journal[0].notes).toBe("Keep theirs");
});

it("03.5 opens the right draft without a bootstrap cache and shows a concurrent change for review", async () => {
  const { api, campaign, id, edit, loadJournalDraft } = await setup();
  edit("Pending note");
  campaign.journal[0].notes = "Other device";
  const { useAppController } = await import("../src/app/useAppController");
  vi.spyOn(api, "postSheetAction").mockRejectedValue(
    new Error("No wallet in this fixture"),
  );
  const { result } = renderHook(() => useAppController());
  await waitFor(() =>
    expect(result.current.background.resources.journal.conflict).toBe(true),
  );
  expect(result.current.selectedCharacterId).toBe(id);
  expect(result.current.journalEntries[0].notes).toBe("Pending note");
  expect(result.current.journalDraftDirty).toBe(true);
  expect(loadJournalDraft(id)?.entries[0].notes).toBe("Pending note");
});

it("03.5 compares both copies and rejects stale local or remote replacement decisions", async () => {
  const { id, edit, campaign, inspectDraft, loadJournalDraft } = await setup();
  edit("My copy");
  campaign.journal[0].notes = "Campaign copy";
  const original = await inspectDraft("journal", id, () => true);
  expect(original.differences[0].local).toContain("My copy");
  expect(original.differences[0].campaign).toContain("Campaign copy");
  edit("More typing");
  await expect(original.accept()).rejects.toMatchObject({ code: "conflict" });
  const next = await inspectDraft("journal", id, () => true);
  campaign.journal[0].notes = "Later campaign edit";
  await expect(next.accept()).rejects.toMatchObject({ code: "conflict" });
  expect(loadJournalDraft(id)?.entries[0].notes).toBe("More typing");
  const last = await inspectDraft("journal", id, () => true);
  expect(await last.accept()).toEqual({ journal: campaign.journal });
  expect(loadJournalDraft(id)).toBeNull();
});

it("03.5 keeps the draft on cancel and shows only the reviewed journal text", async () => {
  const { id, edit, campaign, loadJournalDraft } = await setup();
  const { ReviewDialog } = await import("../src/components/Recovery");
  edit("Tentative plans");
  campaign.journal[0].notes = "Confirmed orders";
  const apply = vi.fn(),
    close = vi.fn();
  render(<ReviewDialog id={id} name="journal" apply={apply} close={close} />);
  await screen.findByText(/Tentative plans/);
  expect(screen.getByText(/Confirmed orders/)).toBeDefined();
  fireEvent.click(screen.getByText("Keep working copy"));
  expect(close).toHaveBeenCalledOnce();
  expect(apply).not.toHaveBeenCalled();
  expect(loadJournalDraft(id)?.operations).toHaveLength(1);
});

it("03.5 reads back a completed update without writing again and merges unrelated additions", async () => {
  const { api, campaign, id, edit, reconcileDraft, loadJournalDraft } =
    await setup();
  const draft = edit("Same");
  campaign.journal = [
    {
      ...draft.entries[0],
      syncPending: false,
      updatedAt: "2026-12-01T10:00:00Z",
    },
    { ...campaign.journal[0], entryId: "added" },
  ];
  const save = vi.spyOn(api, "updateJournalEntry");
  const result = await reconcileDraft("journal", id, true, () => true);
  expect(result?.pending).toBe(false);
  expect(result?.view).toEqual({ journal: campaign.journal });
  expect(loadJournalDraft(id)).toBeNull();
  expect(save).not.toHaveBeenCalled();
});

it("03.5 preserves concurrent roster additions, handles lost edit and delete replies, and flags competing edits", async () => {
  const { campaign, id, saveRetainerDraft, loadRetainerDraft, reconcileDraft } =
    await setup();
  const original = campaign.retainers[0],
    local = { ...original, name: "New name" },
    other = { ...original, retainerId: "other", name: "Another unit" };
  const stage = () =>
    saveRetainerDraft({
      characterId: id,
      baseRetainers: [original],
      retainers: [local],
      updatedAt: original.createdAt,
    });
  stage();
  campaign.retainers = [other, original];
  expect(
    (await reconcileDraft("retainers", id, true, () => true))?.conflict,
  ).toBe(false);
  expect(loadRetainerDraft(id)?.retainers.map((r) => r.name)).toEqual([
    "New name",
    "Another unit",
  ]);
  campaign.retainers = [other, { ...original, name: "Rival edit" }];
  expect(
    (await reconcileDraft("retainers", id, true, () => true))?.conflict,
  ).toBe(true);
  expect(loadRetainerDraft(id)?.retainers[0].name).toBe(local.name);
  campaign.retainers = [other, local];
  expect(
    (await reconcileDraft("retainers", id, true, () => true))?.pending,
  ).toBe(false);
  saveRetainerDraft({
    characterId: id,
    baseRetainers: [local],
    retainers: [],
    updatedAt: original.createdAt,
  });
  campaign.retainers = [other];
  expect(
    (await reconcileDraft("retainers", id, true, () => true))?.view,
  ).toEqual({ retainers: [other] });
  expect(loadRetainerDraft(id)).toBeNull();
});

it("03.7 uses the server clock and campaign calendar for display despite a wrong device clock", async () => {
  const { campaign } = await setup("dm");
  const { requestCampaign } = await import("../src/app/transport");
  const { campaignNow, campaignDate } =
    await import("../src/app/campaignClock");
  const stamp = "2028-03-01T04:00:00.000Z";
  vi.setSystemTime(new Date("2001-01-01T00:00:00Z"));
  await requestCampaign(
    "http://127.0.0.1:8788/?action=bootstrap",
    undefined,
    async () =>
      Response.json(
        { ...campaign, campaignTimeZone: "America/New_York" },
        { headers: { "X-Campaign-Time": stamp } },
      ),
  );
  expect(campaignDate()).toBe("2028-02-29");
  vi.setSystemTime(new Date("2038-01-01T00:00:00Z"));
  expect(Math.abs(campaignNow() - Date.parse(stamp))).toBeLessThan(2000);
});

it("03.7 confirms a new patrol with one command and never builds a device timer from a DM deadline", async () => {
  const { id, campaign, storage, api } = await setup("dm");
  const { territoryService } = await import("../src/app/services/territories");
  const { territories, territoryHexes } = campaign;
  const op = {
    id: "scout",
    kind: "scouting-start" as const,
    localMissionId: "local-test",
    territoryId: territories[0].territoryId,
    hexNumber: "2",
    mapX: 1,
    mapY: 2,
    allocations: [{ retainerId: "force", soldierType: "Footman", men: 10 }],
  };
  const saved = {
    ...campaign.scoutingMissions[0],
    missionId: "server-test",
    clientMissionId: op.localMissionId,
    hexNumber: op.hexNumber,
    territoryId: op.territoryId,
    characterId: id,
    status: "active" as const,
    startedAt: "2026-09-01T00:00:00Z",
    durationDays: 2,
    completesAt: "2026-09-03T00:00:00Z",
  };
  const start = vi
    .spyOn(api, "startScoutingMission")
    .mockImplementation(async () => {
      campaign.scoutingMissions.push(saved);
      return { ok: true, mission: saved };
    });
  territoryService.stage(
    id,
    { territories, territoryHexes, scoutingMissions: [], customMissions: [] },
    {},
    op,
  );
  const result = await territoryService.sync(id);
  expect(start.mock.calls).toEqual([
    [
      {
        characterId: id,
        territoryId: op.territoryId,
        clientMissionId: op.localMissionId,
        hexNumber: "2",
        mapX: 1,
        mapY: 2,
        allocations: op.allocations,
        officerRetainerId: undefined,
      },
    ],
  ]);
  expect(result?.scoutingMissions).toContainEqual(saved);
  expect(storage.loadLocalScoutingTimers(id)).toEqual([]);
  expect(storage.loadTerritoryDraft(id)).toBeNull();
});

it("03.5 links timers by order across sessions and never retires a different patrol on the same hex", async () => {
  const { campaign, id, storage, api, appStorage } = await setup();
  const row = campaign.scoutingMissions[0],
    clientMissionId = "local-2";
  const timer = {
    characterId: id,
    territoryId: row.territoryId,
    clientMissionId,
    hexNumber: row.hexNumber,
    mapX: 1,
    mapY: 2,
    startedAt: "2026-10-01T00:00:00Z",
    durationDays: 1,
    completesAt: "2026-10-02T00:00:00Z",
    allocations: row.allocations,
  };
  storage.upsertLocalScoutingTimer(timer);
  api.clearSession();
  appStorage.setItem("pcm-session-token", "new-token");
  api.saveSharedRosterCache(campaign);
  storage.reconcileLocalScoutingTimersWithAuthoritative(id, [
    { ...row, clientMissionId: "local-1", status: "completed" },
  ]);
  expect(storage.loadLocalScoutingTimers(id)).toEqual([timer]);
  storage.reconcileLocalScoutingTimersWithAuthoritative(id, [
    { ...row, clientMissionId, status: "active" },
  ]);
  expect(storage.loadLocalScoutingTimers(id)[0].serverMissionId).toBe(
    row.missionId,
  );
  const { currentWorkingCopy } = await import("../src/app/workingCopy");
  expect(currentWorkingCopy().map((row) => row.kind)).toContain(
    "pcm-scouting-timers",
  );
  expect(JSON.stringify(currentWorkingCopy())).not.toContain("new-token");
  storage.reconcileLocalScoutingTimersWithAuthoritative(id, [
    { ...row, clientMissionId, status: "completed" },
  ]);
  expect(storage.loadLocalScoutingTimers(id)).toEqual([]);
});

it("03.5 never treats a draft as a confirmed patrol after interruption before the timer write", async () => {
  const { campaign, id, storage } = await setup();
  const clientMissionId = "local-patrol";
  const pending = {
    ...campaign.scoutingMissions[0],
    missionId: clientMissionId,
    clientMissionId,
    status: "active" as const,
    startedAt: "2026-10-01T00:00:00Z",
    completesAt: "2026-10-02T00:00:00Z",
    durationDays: 1,
  };
  storage.migrateExistingScoutingTimers(id, [pending]);
  expect(storage.loadLocalScoutingTimers(id)).toEqual([]);
  // An earlier build could have saved this placeholder as the server ID.
  storage.upsertLocalScoutingTimer({
    ...pending,
    serverMissionId: clientMissionId,
    mapX: 1,
    mapY: 2,
    allocations: [],
  });
  expect(
    storage.loadLocalScoutingTimers(id)[0].serverMissionId,
  ).toBeUndefined();
  storage.reconcileLocalScoutingTimersWithAuthoritative(id, [
    { ...pending, missionId: "confirmed-patrol" },
  ]);
  expect(storage.loadLocalScoutingTimers(id)[0].serverMissionId).toBe(
    "confirmed-patrol",
  );
});

it("03.5 checks a durable receipt without resubmitting its payment or leaking request text", async () => {
  vi.stubGlobal("crypto", webcrypto);
  const { api, id, pc, appStorage } = await setup();
  const { PendingSaves } = await import("../src/components/Recovery");
  const { pendingSaves } = await import("../src/app/d1Commands");
  const send = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new TypeError("Lost reply"))
    .mockImplementation(async (_url, init) => {
      const { action, originalAction, reference, requestHash, characterId } =
        JSON.parse(String(init?.body));
      expect(action).toBe("recovery.check");
      return Response.json({
        ok: true,
        originalAction,
        reference,
        requestHash,
        characterId,
        confirmed: true,
      });
    });
  await expect(
    api.postSheetAction("finance.post", {
      characterId: id,
      accountId: "a",
      version: 1,
      kind: "income",
      coin: "gp",
      amount: 3,
      label: "Secret payment",
    }),
  ).rejects.toMatchObject({ code: "uncertain" });
  const item = pendingSaves(pc.playerId, id)[0];
  expect(appStorage.getItem(item.key)).not.toMatch(
    /Secret payment|secret-token/,
  );
  expect(pendingSaves("another", id)).toEqual([]);
  render(<PendingSaves actor={pc.playerId} id={id} />);
  fireEvent.click(screen.getByText("Check save"));
  await screen.findByText(/recorded that change/);
  expect(send).toHaveBeenCalledTimes(2);
  expect(pendingSaves(pc.playerId, id)).toEqual([]);
});

it("03.8 lets a DM review drafts and check lost receipts for just the selected character without resending them", async () => {
  const { api, id, edit, appStorage, storage } = await setup("dm");
  const { SaveDiagnostics } = await import("../src/components/SaveDiagnostics");
  const actor = api.getDraftScope();
  const working = edit("Private DM note");
  const broken = storage.territoryKeys(id)[0];
  appStorage.setItem(broken, "private-malformed");
  for (const [key, owner, characterId] of [
    ["known", actor, id],
    ["unknown", actor, id],
    ["another", "other", id],
    ["different", actor, "elsewhere"],
  ]) {
    appStorage.setItem(
      "pcm-pending-command:" + key,
      JSON.stringify({
        actor: owner,
        characterId,
        originalAction: "finance.post",
        reference: key,
        requestHash: "a".repeat(43) + "=",
        startedAt: "2027-01-01T00:00:00Z",
      }),
    );
  }
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (_url, init) => {
      const { action, originalAction, reference, requestHash, characterId } =
        JSON.parse(String(init?.body));
      expect(action).toBe("recovery.check");
      expect(characterId).toBe(id);
      return Response.json({
        ok: true,
        originalAction,
        reference,
        requestHash,
        characterId,
        confirmed: reference === "known",
      });
    });
  const ready = {
    status: "ready" as const,
    error: "",
    updatedAt: "",
    hasData: true,
  };
  const review = vi.fn(),
    recheck = vi.fn();
  render(
    <SaveDiagnostics
      actor={actor}
      id={id}
      name="Test character"
      busy={false}
      states={{
        journal: ready,
        territories: ready,
        retainers: { ...ready, status: "error", error: "private-error" },
      }}
      review={review}
      recheck={recheck}
    />,
  );
  expect(screen.getByText("Unreadable draft")).toBeTruthy();
  expect(screen.getByText("Download private working copy")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(
    /private-error|private-malformed|Private DM note|secret-token/,
  );
  fireEvent.click(screen.getByText("Review journal"));
  expect(review).toHaveBeenCalledWith("journal");
  fireEvent.click(screen.getByText("Recheck personnel"));
  expect(recheck).toHaveBeenCalledWith("retainers");
  expect(fetcher).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Check pending saves"));
  await screen.findByText(/1 of 2 confirmed/);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(appStorage.getItem("pcm-pending-command:known")).toBeNull();
  for (const key of ["unknown", "another", "different"])
    expect(appStorage.getItem("pcm-pending-command:" + key)).toBeTruthy();
  expect(appStorage.getItem(broken)).toBe("private-malformed");
  expect(working).toBeTruthy();
});

it("03.5 retries only the original journal creation after review and preserves a later edit", async () => {
  const { api, id, pc, campaign, loadJournalDraft, inspectDraft } =
    await setup();
  const { journalService } = await import("../src/app/services/journal");
  const { AppError } = await import("../src/app/errors");
  const input = { title: "Watch", notes: "Before", tags: ["Watch"] };
  const first = journalService.saveDraft(pc, campaign.journal, input);
  const sent = first.operations[0];
  const request = vi
    .spyOn(api, "saveJournalEntry")
    .mockRejectedValueOnce(new AppError("uncertain", "Lost reply"))
    .mockResolvedValueOnce({
      ...first.entries[0],
      entryId: "confirmed",
      clientMutationId: sent.id,
    });
  await expect(journalService.sync(id)).rejects.toMatchObject({
    code: "uncertain",
  });
  journalService.saveDraft(
    pc,
    first.entries,
    { ...input, notes: "After" },
    first.entries[0],
  );
  const review = await inspectDraft("journal", id, () => true);
  expect(request).toHaveBeenCalledOnce();
  expect(review.retry).toBeDefined();
  await review.retry!();
  expect(request.mock.calls[0]).toEqual(request.mock.calls[1]);
  const draft = loadJournalDraft(id)!;
  expect(draft.operations).toHaveLength(1);
  expect(draft.operations[0]).toMatchObject({
    entryId: "confirmed",
    kind: "update",
    entry: { notes: "After" },
  });
});
it("03.5 refuses to overwrite malformed drafts or discard them during a background read", async () => {
  const { id, pc, appStorage, storage, edit, loadJournalDraft } = await setup();
  const mapKey = storage.territoryKeys(id)[0],
    journalKey = "pcm-journal-draft:" + pc.playerId + ":" + id;
  appStorage.setItem(mapKey, "invalid-map");
  appStorage.setItem(journalKey, "invalid-journal");
  expect(loadJournalDraft(id)).toBeNull();
  expect(() => edit("New")).toThrow(/cannot be read/);
  storage.clearTerritoryDraft(id);
  expect(appStorage.getItem(mapKey)).toBe("invalid-map");
  expect(appStorage.getItem(journalKey)).toBe("invalid-journal");
  const { currentWorkingCopy } = await import("../src/app/workingCopy");
  expect(currentWorkingCopy().map((row) => row.data)).toEqual(
    expect.arrayContaining(["invalid-map", "invalid-journal"]),
  );
});
it("03.5 migrates only the signed-in session's old timer and remaps dependent field edits", async () => {
  const { id, storage, campaign, appStorage } = await setup();
  const hex = campaign.territoryHexes[0],
    territoryId = hex.territoryId;
  const timer = {
    characterId: id,
    clientMissionId: "timer",
    hexNumber: "3",
    territoryId,
    mapX: 3,
    mapY: 2,
    allocations: [],
    durationDays: 2,
    startedAt: "2026-01-01T00:00:00Z",
    completesAt: "2026-01-03T00:00:00Z",
  };
  const [now, old] = storage.timerKeys(id);
  appStorage.setItem(old, JSON.stringify([timer]));
  appStorage.setItem(old.replace("secret-token", "another-token"), "unrelated");
  storage.migrateExistingScoutingTimers(id, []);
  expect(appStorage.getItem(now)).toBe(JSON.stringify([timer]));
  expect(appStorage.getItem(old)).toBeNull();
  expect(appStorage.getItem(old.replace("secret-token", "another-token"))).toBe(
    "unrelated",
  );
  const op = {
    id: "edit",
    kind: "hex" as const,
    localHexId: "local",
    territoryId,
    hexNumber: hex.hexNumber,
    mapX: 2,
    mapY: 2,
  };
  const fields = {
    id: "fields",
    kind: "fields" as const,
    territoryId,
    hexId: "local",
    pastureFields: 3,
    cerealFields: 0,
    cottonFields: 0,
  };
  storage.saveTerritoryDraft({
    characterId: id,
    territories: campaign.territories,
    scoutingMissions: [],
    customMissions: [],
    territoryHexes: [{ ...hex, hexId: "local", pastureFields: 3 }],
    operations: [op, fields],
    updatedAt: hex.createdAt,
  });
  const staged = storage.checkpointTerritoryHex(id, op, hex);
  expect(staged.operations[1]).toMatchObject({ hexId: hex.hexId });
  expect(staged.territoryHexes[0].pastureFields).toBe(3);
});
it("03.5 keeps separate character creation identities through interleaved replies and a reload", async () => {
  const { api, pc } = await setup();
  const payload = {
    name: "Rowan",
    className: "Fighter",
    scores: {
      strength: 17,
      intelligence: 10,
      wisdom: 12,
      dexterity: 13,
      constitution: 16,
      charisma: 11,
    },
    level: 1,
    playerName: "Player",
  };
  const network = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new TypeError("Lost reply"))
    .mockImplementation(async () =>
      Response.json({
        ok: true,
        sheetRevision: 1,
        character: { ...pc, version: 1, sheetRevision: 1 },
      }),
    );
  await expect(api.saveSheetCharacter(payload)).rejects.toMatchObject({
    code: "uncertain",
  });
  await api.saveSheetCharacter({ ...payload, name: "Alex" });
  vi.resetModules();
  const reloaded = await import("../src/google-sheets-api");
  await reloaded.saveSheetCharacter(payload);
  const ids = network.mock.calls.map(
    ([, init]) => JSON.parse(String(init?.body)).clientMutationId,
  );
  expect(ids[0]).toEqual(ids[2]);
  expect(ids[0]).not.toEqual(ids[1]);
});
