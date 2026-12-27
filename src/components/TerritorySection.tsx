import type { useAppController } from "../app/useAppController";
import { territoryActions } from "../app/territoryActions";
import { useTerritoryCommands } from "../app/useTerritoryCommands";
import { TerritoriesView } from "./TerritoryViews";
import { usePropertyMap, type PropertyController } from "./usePropertyMap";
import "./Estates.css";
export { TerritoryModal } from "./TerritoryViews";

export function TerritorySection({
  controller,
  onRefresh,
}: {
  controller: ReturnType<typeof useAppController>;
  onRefresh: () => Promise<void>;
}) {
  const property = usePropertyMap(controller);
  if (property.screen) return property.screen;
  return (
    <>
      {property.warning}
      <TerritoryContent
        controller={controller}
        onRefresh={onRefresh}
        checkingLinks={property.checking}
        links={
          new Map(
            property.holdings.map((h) => [
              h.territoryId,
              {
                code: h.code,
                hexId: h.hexId,
                open: () => property.open(h, "My territories"),
              },
            ]),
          )
        }
      />
    </>
  );
}

export function TerritoryContent({
  controller,
  onRefresh,
  links,
  checkingLinks,
  task,
}: {
  controller: PropertyController;
  onRefresh: () => Promise<void>;
  links?: Map<string, { code: string; hexId: string; open: () => void }>;
  checkingLinks?: boolean;
  task?: {
    id: string;
    hexId: string;
    kind: "manage" | "missions" | "recruit";
    close: () => void;
  };
}) {
  const {
    background,
    territories,
    retainers,
    scoutingMissions,
    customMissions,
    territoryHexes,
    selectedCharacter,
    platinum,
    gold,
    silver,
    copper,
    interfaceIsDm,
    territoryDraftDirty,
    territorySyncing,
    territorySyncError,
    territoryLastSyncedAt,
  } = controller;
  const commands = useTerritoryCommands(controller);
  return (
    <TerritoriesView
      propertyLinks={links}
      checkingLinks={checkingLinks}
      propertyTask={task}
      actions={territoryActions}
      retainersReady={background.resources.retainers.hasData}
      dataFresh={background.resources.territories.status === "ready"}
      territories={territories}
      fightingForces={retainers.filter((item) => item.type === "force")}
      officerRetainers={retainers.filter((item) => item.type === "individual")}
      scoutingMissions={scoutingMissions}
      customMissions={customMissions}
      territoryHexes={territoryHexes}
      characterName={selectedCharacter?.name || ""}
      character={selectedCharacter ?? null}
      characterId={selectedCharacter?.characterId || ""}
      balances={{ pp: platinum, gp: gold, sp: silver, cp: copper }}
      isDm={interfaceIsDm}
      hasUnsyncedChanges={territoryDraftDirty}
      syncing={territorySyncing}
      syncError={territorySyncError}
      lastSyncedAt={territoryLastSyncedAt}
      onRefresh={onRefresh}
      {...commands}
    />
  );
}
