import { describe, expect, it, vi } from "vitest";
import * as api from "../src/google-sheets-api";
import { createMockBootstrap } from "../src/app/mockData";
import { AppError } from "../src/app/errors";
import { loadJournalDraft } from "../src/app/journalStorage";
import { loadRetainerDraft } from "../src/app/retainerStorage";
import { loadTerritoryDraft } from "../src/app/territoryStorage";
import {
  createJournalService,
  journalService,
} from "../src/app/services/journal";
import {
  createRetainerService,
  retainerService,
} from "../src/app/services/retainers";
import {
  createTerritoryService,
  territoryService,
  territoryState,
} from "../src/app/services/territories";
import { resources, hasPendingChanges } from "../src/app/services/resources";
import {
  saveTerritoryRecord,
  removeTerritoryRecord,
} from "../src/app/services/territoryRecords";

// No React hook, rendered component or controller is required by these flows.
const fixture = createMockBootstrap();
const character = fixture.characters[0],
  id = character.characterId;
const input = {
  title: "Watchtower",
  tags: ["Orders", "Patrol"],
  notes: "At dawn",
};
const hire = {
  name: "Kal",
  type: "individual" as const,
  role: "Scout",
  amount: 3,
  costCoin: "gp" as const,
  wageFrequency: "monthly" as const,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("journal service", () => {
  it("loads, creates, edits and deletes through the existing campaign adapter", async () => {
    const initial = await journalService.load(id);
    const draft = journalService.saveDraft(character, initial.journal, input);
    const createId = draft.operations[0].id;
    expect(hasPendingChanges("journal", id)).toBe(true);
    await journalService.sync(id);
    const saved = await resources.journal.load(id);
    const entry = saved.journal.find(
      (row) => row.clientMutationId === createId,
    )!;
    expect(entry).toMatchObject({
      notes: "At dawn",
      category: "Orders, Patrol",
      characterId: id,
    });
    expect(entry.entryId).not.toBe(draft.entries[0].entryId);
    const update = vi.spyOn(api, "updateJournalEntry");
    journalService.saveDraft(
      character,
      saved.journal,
      { ...input, notes: "At dusk" },
      entry,
    );
    await journalService.sync(id);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        entryId: entry.entryId,
        expectedUpdatedAt: entry.updatedAt,
      }),
    );
    const updated = await journalService.load(id);
    const edited = updated.journal.find(
      (row) => row.entryId === entry.entryId,
    )!;
    expect(edited.notes).toBe("At dusk");
    journalService.removeDraft(id, updated.journal, edited);
    await journalService.sync(id);
    expect(await journalService.load(id)).toEqual(initial);
    expect(loadJournalDraft(id)).toBeNull();
  });

  it("collapses an unsent create and lets a deletion cancel it during the first read", async () => {
    const first = journalService.saveDraft(character, [], input);
    const second = journalService.saveDraft(
      character,
      first.entries,
      { ...input, notes: "Correction" },
      first.entries[0],
    );
    expect(second.operations).toHaveLength(1);
    expect(second.operations[0].id).toBe(first.operations[0].id);
    const read = deferred<Awaited<ReturnType<typeof api.loadJournalData>>>();
    const create = vi.fn<typeof api.saveJournalEntry>();
    const service = createJournalService({
      ...api,
      saveJournalEntry: create,
      loadJournalData: () => read.promise,
    });
    const saving = service.sync(id);
    service.removeDraft(id, second.entries, second.entries[0]);
    read.resolve({ ok: true, characterId: id, journal: [] });
    await saving;
    expect(create).not.toHaveBeenCalled();
    expect(loadJournalDraft(id)).toBeNull();
  });

  it("shares the write lock across consumers and rebases an edit made during a create", async () => {
    const first = journalService.saveDraft(character, [], input);
    const entered = deferred<void>(),
      reply = deferred<api.SheetJournalEntry>();
    const service = createJournalService({
      ...api,
      saveJournalEntry: () => {
        entered.resolve();
        return reply.promise;
      },
    });
    const saving = service.sync(id);
    await entered.promise;
    await expect(journalService.sync(id)).rejects.toMatchObject({
      code: "conflict",
    });
    service.saveDraft(
      character,
      first.entries,
      { ...input, notes: "New instructions" },
      first.entries[0],
    );
    reply.resolve({
      ...first.entries[0],
      entryId: "remote",
      updatedAt: "server-stamp",
      clientMutationId: first.operations[0].id,
    });
    await saving;
    expect(loadJournalDraft(id)?.operations).toMatchObject([
      {
        kind: "update",
        entryId: "remote",
        entry: { notes: "New instructions" },
      },
    ]);
    expect(loadJournalDraft(id)?.baseEntries[0].updatedAt).toBe("server-stamp");
  });

  it("reconciles a lost create from the mutation ID and never duplicates the row", async () => {
    const create = vi.fn(
      async (payload: Parameters<typeof api.saveJournalEntry>[0]) => {
        await api.saveJournalEntry(payload);
        throw new AppError("uncertain", "Response lost");
      },
    );
    const service = createJournalService({ ...api, saveJournalEntry: create });
    const first = service.saveDraft(character, [], input);
    await expect(service.sync(id)).rejects.toMatchObject({ code: "uncertain" });
    service.saveDraft(
      character,
      first.entries,
      { ...input, notes: "Edited after timeout" },
      first.entries[0],
    );
    const recovered = await service.sync(id);
    expect(create).toHaveBeenCalledTimes(1);
    expect(recovered?.entries[0]).toMatchObject({
      notes: "Edited after timeout",
      syncPending: false,
    });
    expect(
      (await service.load(id)).journal.filter(
        (row) => row.title === input.title,
      ),
    ).toHaveLength(1);
    expect(loadJournalDraft(id)).toBeNull();
  });

  it("preserves local notes when another client changes the tags", async () => {
    const original = fixture.journal[0];
    const update = vi.fn<typeof api.updateJournalEntry>();
    const service = createJournalService({
      ...api,
      updateJournalEntry: update,
      loadJournalData: async () => ({
        ok: true,
        characterId: id,
        journal: [{ ...original, category: "Changed elsewhere" }],
      }),
    });
    service.saveDraft(character, [original], input, original);
    await expect(service.sync(id)).rejects.toMatchObject({ code: "conflict" });
    expect(update).not.toHaveBeenCalled();
    expect(loadJournalDraft(id)?.entries[0].notes).toBe(input.notes);
  });

  it("does not acknowledge a response for another character", async () => {
    const first = journalService.saveDraft(character, [], input);
    const service = createJournalService({
      ...api,
      saveJournalEntry: async () => ({
        ...first.entries[0],
        characterId: "other",
      }),
    });
    await expect(service.sync(id)).rejects.toMatchObject({
      code: "validation",
    });
    expect(loadJournalDraft(id)?.uncertain).toEqual([first.operations[0].id]);
  });

  it("stops the original request sequence on sign-out even if draft ownership is unchanged", async () => {
    const token = vi
      .spyOn(api, "getSessionToken")
      .mockReturnValue("original-session");
    vi.spyOn(api, "getDraftScope").mockReturnValue("same-player");
    const first = journalService.saveDraft(character, [], input);
    journalService.saveDraft(character, first.entries, {
      ...input,
      title: "Second",
    });
    const create = vi.fn(async () => {
      token.mockReturnValue("");
      return { ...first.entries[0], entryId: "saved" };
    });
    const service = createJournalService({ ...api, saveJournalEntry: create });
    await expect(service.sync(id)).rejects.toMatchObject({ code: "uncertain" });
    expect(create).toHaveBeenCalledTimes(1);
    expect(loadJournalDraft(id)?.operations).toHaveLength(2);
  });
});

describe("retainer and territory services", () => {
  it("preserves a later hireling edit when reconciling a lost creation response", async () => {
    const create = vi.fn(
      async (payload: Parameters<typeof api.saveRetainer>[0]) => {
        await api.saveRetainer(payload);
        throw new AppError("uncertain", "Response lost");
      },
    );
    const service = createRetainerService({ ...api, saveRetainer: create });
    const initial = await service.load(id);
    const added = service.saveDraft(id, initial.retainers, hire);
    await expect(service.sync(id)).rejects.toMatchObject({ code: "uncertain" });
    service.saveDraft(
      id,
      added.retainers,
      { ...hire, name: "Kal the Elder" },
      added.retainers[0],
    );
    await service.sync(id);
    expect(create).toHaveBeenCalledTimes(1);
    const roster = await service.load(id);
    expect(
      roster.retainers.filter((row) => row.name.startsWith("Kal")),
    ).toMatchObject([{ name: "Kal the Elder" }]);
    expect(loadRetainerDraft(id)).toBeNull();
  });

  it("keeps another player's new hireling during an ordinary roster save", async () => {
    const initial = await retainerService.load(id);
    retainerService.saveDraft(id, initial.retainers, hire);
    const other = await api.saveRetainer({
      ...hire,
      characterId: id,
      name: "Other guide",
    });
    const remove = vi.spyOn(api, "deleteRetainer");
    const saved = await retainerService.sync(id);
    expect(saved?.retainers).toContainEqual(other.retainer);
    expect(remove).not.toHaveBeenCalled();
  });

  it("cancels a replacement when the working copy changes during the read", async () => {
    const initial = await retainerService.load(id);
    const first = retainerService.saveDraft(id, initial.retainers, hire);
    const refresh = retainerService.replaceDraft(id, () => true);
    retainerService.saveDraft(
      id,
      first.retainers,
      { ...hire, name: "Keep me" },
      first.retainers[0],
    );
    await expect(refresh).rejects.toMatchObject({ code: "conflict" });
    expect(loadRetainerDraft(id)?.retainers[0].name).toBe("Keep me");
  });

  it("saves territory orders without applying unrelated tabs from the status response", async () => {
    const status = await territoryService.load(id);
    const current = territoryState(status);
    const territory = current.territories[0];
    const payChurchTithe = !territory.payChurchTithe;
    territoryService.stage(
      id,
      current,
      { territories: [{ ...territory, payChurchTithe }] },
      {
        kind: "tithe",
        territoryId: territory.territoryId,
        id: "tithe",
        payChurchTithe,
      },
    );
    await territoryService.sync(id);
    const confirmed = await resources.territories.load(id, true);
    expect(confirmed.territories[0].payChurchTithe).toBe(payChurchTithe);
    expect(confirmed).not.toHaveProperty("retainers");
    expect(confirmed).not.toHaveProperty("journal");
    expect(loadTerritoryDraft(id)).toBeNull();
  });

  it("does not acknowledge a reply for a different hex", async () => {
    const state = await resources.territories.load(id, true);
    const hex = state.territoryHexes[0];
    const service = createTerritoryService({
      ...api,
      upsertTerritoryHex: async () => ({
        ok: true,
        hex: { ...hex, territoryId: "other" },
      }),
    });
    service.stage(
      id,
      state,
      {},
      {
        kind: "hex",
        id: "reveal",
        territoryId: hex.territoryId,
        localHexId: hex.hexId,
        hexNumber: hex.hexNumber,
        mapX: hex.mapX,
        mapY: hex.mapY,
        dmRevealed: true,
      },
    );
    await expect(service.sync(id)).rejects.toMatchObject({ code: "uncertain" });
    expect(loadTerritoryDraft(id)?.operations[0].id).toBe("reveal");
  });

  it("rejects a mismatched target before submitting territory edits or deletions", async () => {
    const save = vi.spyOn(api, "updateTerritory"),
      remove = vi.spyOn(api, "deleteTerritory");
    await expect(
      saveTerritoryRecord(
        "other",
        fixture.territories[0],
        { name: "test", hexNumber: "4.4", scoutingWebhookUrl: "" },
        true,
      ),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(async () =>
      removeTerritoryRecord("other", fixture.territories[0]),
    ).rejects.toThrow("different character");
    expect(save).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
