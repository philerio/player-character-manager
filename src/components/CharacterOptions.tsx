import { memo } from "react";
import type { DelegateOption } from "./Treasury";

export const CharacterOptions = memo(function CharacterOptions({
  characters,
  prefix = "",
}: {
  characters: DelegateOption[];
  prefix?: string;
}) {
  const names = new Map<string, number>();
  for (const { name } of characters)
    names.set(name, (names.get(name) ?? 0) + 1);
  return characters.map(({ name, characterId }) => (
    <option key={characterId} value={prefix + characterId}>
      {name}
      {names.get(name)! > 1 ? " (" + characterId + ")" : ""}
    </option>
  ));
});
