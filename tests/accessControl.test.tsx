import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createMockBootstrap } from "../src/app/mockData";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function savedSession() {
  vi.stubEnv("VITE_API_BACKEND", "d1");
  vi.stubEnv("VITE_API_URL", "http://127.0.0.1:8788/");
  vi.stubEnv("VITE_DEMO_MODE", "false");
  vi.stubEnv("VITE_DATABASE_WALLET", "true");
  vi.resetModules();
  const api = await import("../src/google-sheets-api");
  const { appStorage } = await import("../src/app/storage");
  const drafts = await import("../src/app/territoryStorage");
  const { captureSession } = await import("../src/app/services/campaign");
  const player = createMockBootstrap(),
    dm = createMockBootstrap("dm");
  dm.currentPlayer = { ...player.currentPlayer, role: "dm" };
  dm.characters[0].discordThreadId = "private";
  const characterId = dm.selectedCharacterId;
  const draft = {
    characterId,
    territories: dm.territories,
    scoutingMissions: [],
    customMissions: [],
    territoryHexes: dm.territoryHexes,
    operations: [],
    updatedAt: "2026-11-01T00:00:00Z",
  };
  appStorage.setItem("pcm-session-token", "synthetic");
  appStorage.setItem("pcm-pending-command", "keep");
  api.saveSharedRosterCache(dm);
  api.saveCachedSheetData(dm);
  drafts.saveTerritoryDraft(draft);
  const network = vi.spyOn(globalThis, "fetch");
  const roster = (data: typeof dm) =>
    network.mockImplementation(async () =>
      Response.json({
        ok: true,
        currentPlayer: data.currentPlayer,
        characters: data.characters,
        players: data.players,
      }),
    );
  return {
    api,
    appStorage,
    player,
    dm,
    network,
    roster,
    characterId,
    drafts,
    draft,
    captureSession,
  };
}

it("04.12 reuses identical roster bytes only for checks and immediately sees access changes", async () => {
  const { api, player, appStorage } = await savedSession();
  const first = api.rosterForCheck()!;
  expect(first.currentPlayer.role).toBe("dm");
  expect(api.rosterForCheck()?.characters).toBe(first.characters);
  const editable = api.loadSharedRosterCache()!;
  editable.characters.length = 0;
  expect(api.rosterForCheck()?.characters.length).toBeGreaterThan(0);
  api.saveSharedRosterCache(player);
  expect(api.rosterForCheck()?.currentPlayer.role).toBe("player");
  expect(api.rosterForCheck()?.characters).not.toBe(first.characters);
  appStorage.setItem("pcm-session-token", "new-session");
  expect(api.rosterForCheck()).toBeNull();
});

it("04.3 only remembers an authorized choice in the same verified session", async () => {
  const { api, appStorage, dm, characterId } = await savedSession();
  api.rememberCharacter(characterId);
  expect(api.rememberedCharacter(dm.characters)).toBe(characterId);
  expect(
    api.rememberedCharacter(
      dm.characters.filter((c) => c.characterId !== characterId),
    ),
  ).toBe("");
  appStorage.setItem("pcm-session-token", "another");
  expect(api.rememberedCharacter(dm.characters)).toBe("");
  appStorage.setItem("pcm-session-token", "synthetic");
  api.rememberCharacter("");
  expect(api.rememberedCharacter(dm.characters)).toBe("");
  expect(api.loadCachedSheetData()).toBeNull();
});

it("03.4 discards stale DM snapshots and stops old saves without destroying working drafts", async () => {
  const {
    api,
    appStorage,
    player,
    dm,
    roster,
    characterId,
    drafts,
    draft,
    captureSession,
  } = await savedSession();
  expect(api.loadCachedSheetData()).toBeNull();
  expect(api.loadCachedSheetData(characterId)?.permissions.isDm).toBe(true);
  const saving = captureSession();
  roster(player);
  await api.loadAccountRoster();
  expect(() => saving.check()).toThrow(/account or session changed/);
  expect(api.loadCachedSheetData(characterId)).toBeNull();
  api.saveCachedSheetData(dm);
  expect(api.loadCachedSheetData(characterId)).toBeNull();
  expect(drafts.loadTerritoryDraft(characterId)).toBeNull();
  expect(appStorage.getItem("pcm-pending-command")).toBe("keep");
  drafts.saveTerritoryDraft({ ...draft, updatedAt: "new" });
  roster(dm);
  await api.loadPlayerRoster();
  expect(drafts.loadTerritoryDraft(characterId)).toEqual(draft);
});

it("03.4 checks territory access and roster membership when restoring a draft", async () => {
  const { api, player, roster, characterId, drafts, draft } =
    await savedSession();
  roster(player);
  await api.loadAccountRoster();
  drafts.saveTerritoryDraft(draft);
  api.saveCachedSheetData(player);
  expect(api.loadCachedSheetData()?.permissions.isDm).toBe(false);
  roster({
    ...player,
    currentPlayer: { ...player.currentPlayer, territoriesEnabled: false },
  });
  await api.loadAccountRoster();
  expect(drafts.loadTerritoryDraft(characterId)).toBeNull();
  expect(() => drafts.saveTerritoryDraft(draft)).toThrow(/access/);
  expect(api.loadCachedSheetData()).toBeNull();
  roster(player);
  await api.loadAccountRoster();
  expect(drafts.loadTerritoryDraft(characterId)).toEqual(draft);
  api.saveCachedSheetData(player);
  roster({ ...player, characters: [] });
  await api.loadAccountRoster();
  expect(drafts.loadTerritoryDraft(characterId)).toBeNull();
  expect(api.loadCachedSheetData()).toBeNull();
});

it("03.4 limits recovery downloads to the active account, characters and role", async () => {
  const { api, appStorage, player, roster, characterId } = await savedSession();
  const { currentWorkingCopy } = await import("../src/app/workingCopy");
  appStorage.setItem("pcm-journal-draft:other:" + characterId, "other account");
  appStorage.setItem("pcm-retainer-draft:demo-player:removed", "removed");
  appStorage.setItem(
    "pcm-journal-draft:demo-player:" + characterId,
    "entitled",
  );
  const prior = currentWorkingCopy();
  expect(prior.map((r) => r.kind).sort()).toEqual([
    "pcm-bootstrap-cache",
    "pcm-journal-draft",
    "pcm-territory-draft",
  ]);
  roster(player);
  await api.loadAccountRoster();
  expect(currentWorkingCopy().map((r) => r.data)).toEqual(["entitled"]);
  api.clearSession();
  expect(currentWorkingCopy()).toEqual([]);
  expect(appStorage.getItem("pcm-retainer-draft:demo-player:removed")).toBe(
    "removed",
  );
});

it("03.4 stops stale work after a role change in another tab, ignoring ordinary refreshes", async () => {
  const { api, appStorage, player, dm, captureSession } = await savedSession();
  const { appStorageKey } = await import("../src/app/storage");
  const key = Array.from({ length: appStorage.length }, (_, i) =>
    appStorage.key(i),
  ).find((k) => k?.startsWith("pcm-shared-roster:"))!;
  const request = captureSession(),
    refresh = vi.fn();
  const stop = api.watchSessionChanges(refresh);
  function replace(data: typeof dm) {
    const oldValue = appStorage.getItem(key);
    api.saveSharedRosterCache(data);
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: appStorageKey(key),
        oldValue,
        newValue: appStorage.getItem(key),
      }),
    );
  }
  try {
    replace(dm);
    expect(refresh).not.toHaveBeenCalled();
    replace(player);
    expect(refresh).toHaveBeenCalledOnce();
    expect(request.current()).toBe(false);
    expect(api.loadCachedSheetData()).toBeNull();
  } finally {
    stop?.();
  }
});

it.each(["working copy", "remembered choice", "roster recovery"])(
  "06.2 DM startup skips %s and retains device drafts",
  async (state) => {
    const { api, appStorage, dm, drafts, draft, characterId, network, roster } =
      await savedSession();
    if (state !== "working copy") {
      api.clearBootstrapCache();
      if (state === "remembered choice") api.saveSharedRosterCache(dm);
      api.rememberCharacter(characterId);
    }
    roster(dm);
    const rosterRead = vi.spyOn(api, "loadAccountRoster");
    const { renderHook, waitFor } = await import("@testing-library/react");
    const { useAppController } = await import("../src/app/useAppController");
    const { result } = renderHook(() => useAppController());
    await waitFor(() => expect(result.current.rosterReady).toBe(true));
    expect(result.current.permissions.isDm).toBe(true);
    expect(result.current.section).toBe("command-center");
    expect(result.current.selectedCharacterId).toBe("");
    expect(result.current.selectedCharacterIdRef.current).toBe("");
    expect(result.current.territoryDraftDirty).toBe(false);
    expect(rosterRead).toHaveBeenCalledTimes(
      state === "roster recovery" ? 1 : 0,
    );
    expect(network).toHaveBeenCalledTimes(state === "roster recovery" ? 1 : 0);
    expect(appStorage.getItem("pcm-pending-command")).toBe("keep");
    expect(drafts.loadTerritoryDraft(characterId)?.characterId).toBe(
      draft.characterId,
    );
    if (state === "working copy") {
      const { DeviceSaves } = await import("../src/components/DeviceSaves");
      const { commandRoster } =
        await import("../src/app/services/commandCenter");
      const actor = dm.currentPlayer.playerId;
      const rows = commandRoster(dm.currentPlayer, dm.players, dm.characters);
      const resume = vi.fn();
      const panel = render(
        <DeviceSaves actor={actor} rows={rows} resume={resume} />,
      );
      expect(screen.getByText(/Drafts in Territories/)).toBeTruthy();
      expect(resume).not.toHaveBeenCalled();
      screen.getByRole("button", { name: /^Resume / }).click();
      expect(resume).toHaveBeenCalledWith(characterId);
      panel.rerender(
        <DeviceSaves actor="another-dm" rows={rows} resume={resume} />,
      );
      expect(screen.queryByText(/Drafts in Territories/)).toBeNull();
      expect(screen.getByRole("alert").textContent).toMatch(/Cannot verify/);
      expect(network).not.toHaveBeenCalled();
    }
  },
);

it("03.4 hides an expired saved campaign on reload and returns to email login", async () => {
  const { api, network } = await savedSession();
  network.mockImplementation(async () =>
    Response.json({ ok: false, error: "Session expired." }, { status: 401 }),
  );
  const { default: App } = await import("../src/App");
  render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  expect(screen.getByRole("status").textContent).toMatch(
    /Checking campaign access/,
  );
  expect(screen.queryByText(/Rowan Ashford/)).toBeNull();
  await screen.findByLabelText("Email");
  expect(api.getSessionToken()).toBe("");
  expect(network).toHaveBeenCalledOnce();
});

it("03.4 keeps cached campaign data closed when access cannot be verified", async () => {
  const { appStorage, network } = await savedSession();
  network.mockImplementation(async () =>
    Response.json({ ok: false, error: "Access denied." }, { status: 403 }),
  );
  const { default: App } = await import("../src/App");
  render(<App />);
  await screen.findByRole("alert");
  expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
  expect(screen.queryByText(/Rowan Ashford/)).toBeNull();
  expect(appStorage.getItem("pcm-pending-command")).toBe("keep");
});
