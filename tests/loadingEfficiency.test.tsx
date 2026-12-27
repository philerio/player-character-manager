import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";
import App from "../src/App";
import { useAppController } from "../src/app/useAppController";
import * as api from "../src/google-sheets-api";
import { createMockBootstrap } from "../src/app/mockData";
const fixture = createMockBootstrap();
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function ready(result: { current: ReturnType<typeof useAppController> }) {
  await waitFor(
    () =>
      expect(
        !result.current.background.refreshing &&
          Object.values(result.current.background.resources).every(
            (row) => row.status === "ready",
          ),
      ).toBe(true),
    { timeout: 5000 },
  );
}
it("starts independent reads together and makes each dataset usable before a slow peer finishes", async () => {
  const journal = deferred<Awaited<ReturnType<typeof api.loadJournalData>>>();
  const retainers =
    deferred<Awaited<ReturnType<typeof api.loadRetainerData>>>();
  const territories =
    deferred<Awaited<ReturnType<typeof api.loadTerritoryStatus>>>();
  const roster = vi.spyOn(api, "loadAccountRoster");
  const journalRead = vi
    .spyOn(api, "loadJournalData")
    .mockReturnValue(journal.promise);
  const retainerRead = vi
    .spyOn(api, "loadRetainerData")
    .mockReturnValue(retainers.promise);
  const territoryRead = vi
    .spyOn(api, "loadTerritoryStatus")
    .mockReturnValue(territories.promise);
  const { result } = renderHook(() => useAppController());
  await waitFor(() => {
    expect(journalRead).toHaveBeenCalledOnce();
    expect(retainerRead).toHaveBeenCalledOnce();
    expect(territoryRead).toHaveBeenCalledOnce();
  });
  expect(roster).not.toHaveBeenCalled();
  await act(async () => {
    retainers.resolve({
      ok: true,
      characterId: fixture.selectedCharacterId,
      retainers: fixture.retainers,
    });
    territories.resolve({
      ...fixture,
      customMissions: [],
      characterId: fixture.selectedCharacterId,
    });
  });
  expect(result.current.background.resources.territories.status).toBe("ready");
  expect(result.current.background.resources.retainers.status).toBe("ready");
  expect(result.current.background.resources.journal.status).toBe("loading");
  expect(result.current.background.refreshing).toBe(true);
  await act(async () =>
    journal.resolve({
      ok: true,
      characterId: fixture.selectedCharacterId,
      journal: fixture.journal,
    }),
  );
  await ready(result);
});
it("reuses fresh character data and cached roster, but reloads a dataset when its published revision changes", async () => {
  const roster = vi.spyOn(api, "loadAccountRoster");
  const journal = vi.spyOn(api, "loadJournalData");
  const retainers = vi.spyOn(api, "loadRetainerData");
  const territories = vi.spyOn(api, "loadTerritoryStatus");
  const { result } = renderHook(() => useAppController());
  await ready(result);
  await act(() => result.current.selectCharacter("demo-character-2"));
  await ready(result);
  await act(() => result.current.selectCharacter("demo-character"));
  await ready(result);
  const callsForFirst = (
    spy: typeof journal | typeof retainers | typeof territories,
  ) => spy.mock.calls.filter((call) => call[0] === "demo-character").length;
  expect(callsForFirst(journal)).toBe(1);
  expect(callsForFirst(retainers)).toBe(1);
  expect(callsForFirst(territories)).toBe(1);
  expect(roster).not.toHaveBeenCalled();
  await api.saveJournalEntry({
    characterId: "demo-character",
    title: "New entry",
    notes: "Campaign update",
    tags: [],
  });
  await act(() => result.current.selectCharacter("demo-character-2"));
  await ready(result);
  await act(() => result.current.selectCharacter("demo-character"));
  await ready(result);
  expect(callsForFirst(journal)).toBe(2);
  expect(callsForFirst(retainers)).toBe(1);
  expect(callsForFirst(territories)).toBe(1);
});
it("keeps refresh progress with the character name and inside Characters", async () => {
  const journal = deferred<Awaited<ReturnType<typeof api.loadJournalData>>>();
  vi.spyOn(api, "loadJournalData").mockReturnValue(journal.promise);
  const view = render(<App />);
  const selector = await screen.findByRole("group", {
    name: "Rowan Ashford",
    hidden: true,
  });
  expect(
    within(selector).getByRole("progressbar", {
      hidden: true,
      name: "Loading data for Rowan Ashford",
    }),
  ).toBeTruthy();
  expect(
    view.container.querySelector(".page-content > .workflow-status"),
  ).toBeNull();
  expect(
    screen.queryByRole("progressbar", {
      hidden: true,
      name: "Refreshing journal",
    }),
  ).toBeNull();
  expect(
    view.container.querySelector(".character-menu, .character-button"),
  ).toBeNull();
  fireEvent.click(view.container.querySelector(".desktop-nav .roster-link")!);
  await screen.findByRole("complementary", {
    hidden: true,
    name: "Data and save status",
  });
  const roster = view.container.querySelector<HTMLElement>(".page-content")!;
  expect(
    within(roster).getByRole("complementary", {
      hidden: true,
      name: "Data and save status",
    }),
  ).toBeTruthy();
  expect(
    within(roster).getAllByRole("progressbar", { hidden: true }),
  ).toHaveLength(1);
  await act(async () =>
    journal.resolve({
      ok: true,
      characterId: fixture.selectedCharacterId,
      journal: fixture.journal,
    }),
  );
  await waitFor(() =>
    expect(
      within(selector).queryByRole("progressbar", { hidden: true }),
    ).toBeNull(),
  );
});
it("keeps automatic checks quiet beside the character name but shows manual refresh progress", async () => {
  const view = render(<App />);
  const selector = await screen.findByRole("group", {
    name: "Rowan Ashford",
    hidden: true,
  });
  await waitFor(() =>
    expect(
      within(selector).queryByRole("progressbar", { hidden: true }),
    ).toBeNull(),
  );
  const revisions =
    deferred<Awaited<ReturnType<typeof api.loadTabSyncRevisions>>>();
  const read = vi
    .spyOn(api, "loadTabSyncRevisions")
    .mockReturnValue(revisions.promise);
  const journalRefresh =
    deferred<Awaited<ReturnType<typeof api.loadJournalData>>>();
  const journalRead = vi
    .spyOn(api, "loadJournalData")
    .mockReturnValueOnce(journalRefresh.promise);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 121_000);
  fireEvent.focus(window);
  await waitFor(() => expect(read).toHaveBeenCalled());
  expect(
    within(selector).queryByRole("progressbar", { hidden: true }),
  ).toBeNull();
  expect(
    view.container.querySelector(".character-menu, .character-button"),
  ).toBeNull();
  fireEvent.click(view.container.querySelector(".desktop-nav .roster-link")!);
  await screen.findByRole("complementary", {
    hidden: true,
    name: "Data and save status",
  });
  const roster = view.container.querySelector<HTMLElement>(".page-content")!;
  await waitFor(() =>
    expect(
      within(
        roster.querySelector<HTMLElement>(".workflow-status")!,
      ).getByRole<HTMLButtonElement>("button", {
        hidden: true,
        name: "Refresh now",
      }).disabled,
    ).toBe(true),
  );
  expect(
    within(roster.querySelector<HTMLElement>(".workflow-status")!).queryByRole(
      "progressbar",
      { hidden: true },
    ),
  ).toBeNull();
  expect(within(roster).getByText("Campaign changes confirmed")).toBeTruthy();
  expect(within(roster).queryByText("Checking campaign updates…")).toBeNull();
  await act(async () =>
    revisions.resolve({ wallet: 0, journal: 0, retainers: 0, territories: 0 }),
  );
  await waitFor(() => expect(journalRead).toHaveBeenCalled());
  expect(
    within(roster.querySelector<HTMLElement>(".workflow-status")!).queryByRole(
      "progressbar",
      { hidden: true },
    ),
  ).toBeNull();
  expect(within(roster).getByText("Campaign changes confirmed")).toBeTruthy();
  await act(async () =>
    journalRefresh.resolve({
      ok: true,
      characterId: fixture.selectedCharacterId,
      journal: fixture.journal,
    }),
  );
  const refresh = within(
    roster.querySelector<HTMLElement>(".workflow-status")!,
  ).getByRole<HTMLButtonElement>("button", {
    hidden: true,
    name: "Refresh now",
  });
  await waitFor(() => expect(refresh.disabled).toBe(false));
  const manual =
    deferred<Awaited<ReturnType<typeof api.loadTabSyncRevisions>>>();
  read.mockReturnValue(manual.promise);
  fireEvent.click(refresh);
  await waitFor(() =>
    expect(
      within(selector).getByRole("progressbar", { hidden: true }),
    ).toBeTruthy(),
  );
  expect(
    within(roster).getByRole("progressbar", { hidden: true }),
  ).toBeTruthy();
  await act(async () =>
    manual.resolve({ wallet: 0, journal: 0, retainers: 0, territories: 0 }),
  );
});
