import { stronghold, type Site } from "../../shared/knowledge";
import {
  cellSites,
  siteFields,
  validDraft,
  type MapDraft,
} from "../../shared/mapEditor";
import { matchesMarker, type DirectorySite } from "../../shared/siteDirectory";

// Only placement changes the map. Moving a place does not carry a previous
// cell's visibility, terrain, report, route or other landmarks along with it.
export function placeSite(
  draft: MapDraft,
  place: DirectorySite,
  registerIndex?: number,
  visibility?: "private" | "automatic" | "scout" | "ruled",
): MapDraft {
  const { cellKey: key, id, kind, name } = place;
  if (!key || kind === "Settlement")
    throw Error("Choose a specific type and subhex first.");
  const cells = { ...draft.cells };
  const target = cellSites(cells[key]);
  const prior = Object.keys(cells).find((k) =>
    cellSites(cells[k]).some((s) => s.directoryId === id),
  );
  const linked = target.findIndex((s) => s.directoryId === id);
  const matches = target.filter(
    (s) => !s.directoryId && matchesMarker(place, key, s),
  );
  if (registerIndex !== undefined) {
    const symbol = target[registerIndex];
    if (
      !symbol ||
      symbol.directoryId ||
      prior ||
      symbol.landmark !== kind ||
      (symbol.siteName?.trim() && symbol.siteName.trim() !== name)
    )
      throw Error(
        "Select the original name, type and subhex to link this symbol.",
      );
    target[registerIndex] = { ...symbol, siteName: name, directoryId: id };
  } else if (linked >= 0) {
    const old = target[linked];
    if (old.landmark !== kind && matches.length)
      throw Error("Another symbol matches this place. Check it in Edit map.");
    target[linked] = {
      ...old,
      siteName: name,
      landmark: kind,
      ...(old.landmark === kind
        ? {}
        : { access: "private", ruled: stronghold(kind) ? false : undefined }),
    };
  } else {
    const previous = prior
      ? cellSites(cells[prior]).find((s) => s.directoryId === id)
      : undefined;
    if (prior) {
      const remaining = cellSites(cells[prior]).filter(
        (s) => s.directoryId !== id,
      );
      cells[prior] = { ...cells[prior], ...siteFields(remaining) };
    }
    if (matches.length > 1 || (matches.length && prior))
      throw Error(
        "Check the matching symbols in Edit map before linking this place.",
      );
    if (matches.length === 1)
      target[target.indexOf(matches[0])] = { ...matches[0], directoryId: id };
    else {
      if (target.some((s) => matchesMarker(place, key, s)))
        throw Error("That symbol already has a directory entry.");
      const marker = {
        siteNotes: previous?.siteNotes,
        landmark: kind,
        siteName: name,
        directoryId: id,
        access: "private" as const,
        ruled: stronghold(kind) ? false : undefined,
      };
      target.push(marker);
    }
  }
  if (visibility) {
    const i = target.findIndex((s) => s.directoryId === id);
    target[i] = {
      ...target[i],
      access:
        visibility === "automatic" || visibility === "ruled"
          ? undefined
          : visibility,
      ...(stronghold(kind) ? { ruled: visibility === "ruled" } : {}),
    };
  }
  cells[key] = { ...cells[key], ...siteFields(target) };
  const next = { ...draft, cells };
  if (!validDraft(next))
    throw Error(
      "This draft has no room for another symbol. Review the map in the editor.",
    );
  return next;
}
