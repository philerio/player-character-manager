import {
  saveTerritory,
  updateTerritory,
  uploadTerritoryMap,
  uploadTerritoryPoiMap,
  importTerritoryWorkbook,
  deleteTerritory,
  type SheetTerritory,
  type TerritoryWorkbookRow,
  type SheetTerritoryHex,
} from "../../google-sheets-api";
import { fileToDataUrl } from "../workbook";
import { appStorage } from "../storage";
import { checkCharacter, withResourceWrite } from "./campaign";
import { AppError } from "../errors";

function checkTerritory(
  characterId: string,
  row: { characterId: string; territoryId: string },
  expectedId?: string,
) {
  checkCharacter(characterId, row);
  if (!row.territoryId || (expectedId && row.territoryId !== expectedId))
    throw new AppError(
      "uncertain",
      "The campaign returned a different territory. Check the saved record before continuing.",
    );
}

export type TerritoryInput = {
  name: string;
  hexNumber: string;
  scoutingWebhookUrl: string;
  mapFile?: File;
  poiMapFile?: File;
  workbookFile?: File;
  workbookRows?: TerritoryWorkbookRow[];
};

// File uploads are separate, ordered requests. Do not repeat territory
// creation automatically if a subsequent file operation fails.
export function saveTerritoryRecord(
  characterId: string,
  existingTerritory: SheetTerritory | null,
  input: TerritoryInput,
  isDm: boolean,
) {
  return withResourceWrite("territories", characterId, async (session) => {
    if (existingTerritory) checkCharacter(characterId, existingTerritory);
    const result = existingTerritory
      ? await updateTerritory({
          characterId,
          territoryId: existingTerritory.territoryId,
          name: input.name,
          hexNumber: input.hexNumber,
          scoutingWebhookUrl: input.scoutingWebhookUrl,
        })
      : await saveTerritory({
          characterId,
          name: input.name,
          hexNumber: input.hexNumber,
          scoutingWebhookUrl: input.scoutingWebhookUrl,
        });

    let territory = result.territory;
    session.check();
    checkTerritory(characterId, territory, existingTerritory?.territoryId);
    let hexes: SheetTerritoryHex[] | undefined;
    if (input.mapFile && isDm) {
      const base64 = await fileToDataUrl(input.mapFile);
      session.check();
      const upload = await uploadTerritoryMap({
        characterId,
        territoryId: territory.territoryId,
        fileName: input.mapFile.name,
        mimeType: input.mapFile.type,
        base64,
      });
      session.check();
      checkTerritory(characterId, upload.territory, territory.territoryId);
      territory = upload.territory;
    }
    if (input.poiMapFile && isDm) {
      const base64 = await fileToDataUrl(input.poiMapFile);
      session.check();
      const upload = await uploadTerritoryPoiMap({
        characterId,
        territoryId: territory.territoryId,
        fileName: input.poiMapFile.name,
        mimeType: input.poiMapFile.type,
        base64,
      });
      session.check();
      checkTerritory(characterId, upload.territory, territory.territoryId);
      territory = upload.territory;
    }
    if (input.workbookFile && input.workbookRows && isDm) {
      const base64 = await fileToDataUrl(input.workbookFile);
      session.check();
      const imported = await importTerritoryWorkbook({
        characterId,
        territoryId: territory.territoryId,
        fileName: input.workbookFile.name,
        mimeType:
          input.workbookFile.type ||
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        base64,
        rows: input.workbookRows,
      });
      session.check();
      checkTerritory(characterId, imported.territory, territory.territoryId);
      territory = imported.territory;
      hexes = imported.hexes;
      for (const hex of hexes)
        checkTerritory(characterId, hex, territory.territoryId);
    }
    return { territory, hexes };
  });
}
export function removeTerritoryRecord(
  characterId: string,
  territory: SheetTerritory,
) {
  return withResourceWrite("territories", characterId, async (session) => {
    checkTerritory(characterId, territory);
    const deleted = await deleteTerritory(characterId, territory.territoryId);
    session.check();
    if (deleted.deletedTerritoryId !== territory.territoryId)
      throw new AppError(
        "uncertain",
        "The territory deletion could not be confirmed.",
      );
    appStorage.removeItem(`pcm-territory-tap-reveals:${territory.territoryId}`);
  });
}
