import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TerritoriesView } from "../src/components/TerritoryViews";
import { territoryActions } from "../src/app/territoryActions";
import * as api from "../src/google-sheets-api";
import { workforce } from "../shared/census";
import { rentRow } from "../shared/rent";
import type { ComponentProps } from "react";
// @ts-expect-error Synthetic workbook fixture shared with the D1 seed.
import { fixtureSheets } from "../scripts/d1-fixture.mjs";
function renderTerritory(
  withMap = true,
  storedMap = false,
  overrides: Partial<ComponentProps<typeof TerritoriesView>> = {},
) {
  const fixture = fixtureSheets();
  const territory = { ...fixture.Territories[0], assets: [] };
  if (storedMap) {
    territory.mapFileId = "d1:synthetic-file";
    territory.mapUrl = "https://campaign.example/files/synthetic-file";
  }
  if (!withMap) {
    delete territory.mapUrl;
    delete territory.mapFileId;
  }
  return render(
    <TerritoriesView
      actions={territoryActions}
      territories={[territory]}
      fightingForces={[]}
      officerRetainers={[]}
      scoutingMissions={[]}
      customMissions={[]}
      territoryHexes={[]}
      characterName="Test player"
      character={fixture.Characters[0]}
      characterId="player-character"
      balances={{ pp: 0, gp: 0, sp: 0, cp: 0 }}
      isDm={false}
      hasUnsyncedChanges={false}
      syncing={false}
      syncError=""
      lastSyncedAt=""
      onAdd={vi.fn()}
      onEdit={vi.fn()}
      onRevealHex={vi.fn()}
      onStartScouting={vi.fn()}
      onCreateCustomMission={vi.fn()}
      onCompleteScoutingForTesting={vi.fn()}
      onPromoteScoutingSerjeants={vi.fn()}
      onViewScoutingResults={vi.fn()}
      onDismissScoutingResult={vi.fn()}
      onSaveHex={vi.fn()}
      onRecruitmentComplete={vi.fn()}
      onFieldAllocationSaved={vi.fn()}
      onTitheChanged={vi.fn()}
      onRefresh={vi.fn()}
      {...overrides}
    />,
  );
}
it("reads the selected holding once for income, rejecting mismatched land and excluding duplicate old allocations", async () => {
  const address = {
    territoryId: "territory",
    characterId: "player-character",
    hexId: "damocles/I2",
  };
  const record = {
    ...address,
    ok: true as const,
    controlled: true,
    character: "Test player",
    name: "Test Territory",
    campaignId: "test",
    parcels: [],
    rentRoll: [
      rentRow("2.4", 360, 320),
      rentRow("4.4", 120, 120),
      rentRow("4.7", 60, 60),
      rentRow("6.4", 180, 180),
    ],
    assets: [],
    taxRateSp: 7,
    workforce: workforce(720, 720, 680, false, 0, 0),
    capacity: {
      fields: {
        cereal: 480000,
        cotton: 80000,
        pasture: 240000,
        orchard: 0,
        idle: 0,
      },
      sites: [],
      provisional: [],
      goods: [],
      revision: 1,
      inProgress: 0,
      timberArea: 0,
      legacyFields: 0,
    },
  };
  const load = vi
    .spyOn(api, "postSheetAction")
    .mockResolvedValueOnce({ ...record, characterId: "other" })
    .mockResolvedValueOnce(record);
  const { container } = renderTerritory(false, false, {
    propertyTask: {
      id: "territory",
      hexId: address.hexId,
      kind: "manage",
      close: vi.fn(),
    },
    territoryHexes: [
      {
        ...fixtureSheets()["Territory Hexes"][0],
        hexNumber: "4.4",
        isDiscovered: true,
        cerealFields: 8,
      },
    ],
  });

  fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await screen.findByText("48 / 8 / 24");
  expect(load).toHaveBeenLastCalledWith("world.holding", address);
  expect(load).toHaveBeenCalledTimes(2);
  const amounts = container.querySelector(
    ".territory-income-grid",
  )!.textContent;
  // 620 taxable hamlet residents at 40% and 60 thorp residents at 30%.
  expect(amounts).toContain((1862).toLocaleString() + " sp");
  expect(screen.getByText(/1,775 sp short/)).toBeTruthy();
  expect(amounts).toContain((1123).toLocaleString() + " sp");
  expect(amounts).not.toContain("gp");
  expect(screen.queryByText(/deposited on the last day/)).toBeNull();
});
it("opens the seeded Test Territory map for Test player from the card and View Map button", () => {
  const { container } = renderTerritory();
  fireEvent.click(screen.getByRole("button", { name: /Test Territory/ }));
  fireEvent.click(
    screen.getByRole("button", { name: "Open map for Test Territory" }),
  );
  expect(
    screen.getByRole("dialog", { name: "Map of Test Territory" }),
  ).toBeTruthy();
  expect(
    container.querySelector(".tap-reveal-base-map")?.getAttribute("src"),
  ).toBe("/demo-territory-player.svg");
  expect(screen.queryByRole("button", { name: "Unlock mode" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Close map" }));
  fireEvent.click(
    screen.getByRole("button", { name: "View map of Test Territory" }),
  );
  expect(
    screen.getByRole("dialog", { name: "Map of Test Territory" }),
  ).toBeTruthy();
});
it("explains why a territory without an assigned map cannot be opened", () => {
  renderTerritory(false);
  fireEvent.click(screen.getByRole("button", { name: /Test Territory/ }));
  expect(
    screen.getByText("No map has been assigned to this territory."),
  ).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Open map for Test Territory" }),
  ).toBeNull();
});
it("opens a D1 map directly without first requesting a Google Drive thumbnail", () => {
  const { container } = renderTerritory(true, true);
  fireEvent.click(screen.getByRole("button", { name: /Test Territory/ }));
  fireEvent.click(
    screen.getByRole("button", { name: "Open map for Test Territory" }),
  );
  expect(
    container.querySelector(".tap-reveal-base-map")?.getAttribute("src"),
  ).toBe("https://campaign.example/files/synthetic-file");
});
