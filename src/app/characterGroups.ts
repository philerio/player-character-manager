import { useMemo } from "react";
import type { SheetCharacter } from "../google-sheets-api";

export function useCharacterGroups(characters: SheetCharacter[]) {
  return useMemo(() => {
    const groups = new Map<string, SheetCharacter[]>();
    for (const character of characters) {
      const group = groups.get(character.playerId);
      if (group) group.push(character);
      else groups.set(character.playerId, [character]);
    }
    return groups;
  }, [characters]);
}
