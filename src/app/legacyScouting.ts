import type {
  LegacyRecord,
  LegacyTerritory,
  OldReport,
} from "../../shared/legacyScouting";
import { landmarks, terrains } from "../../shared/knowledge";
import { unsafeSummary } from "../../shared/scoutSigns";

export type DraftSummary = Pick<
  OldReport,
  "terrain" | "landmark" | "date" | "description" | "source"
>;
export type Evidence = { draft?: DraftSummary; citation?: string };
export type ReviewFile = { matches: Map<string, Evidence>; unmatched: number };
export const eligible = (t: LegacyTerritory, r: LegacyRecord) =>
  !!(
    t.controlled &&
    t.hexId &&
    r.canReview &&
    r.state === "Opened" &&
    r.territoryId === t.territoryId &&
    r.characterId === t.characterId &&
    r.cellKey &&
    r.opened
  );

export function reportIdentity(t: LegacyTerritory, row: LegacyRecord) {
  return {
    mission: row.id,
    characterId: row.characterId,
    territoryId: t.territoryId,
    hexId: t.hexId!,
    cellKey: row.cellKey!,
    opened: row.opened,
  };
}

export function reportKit(
  campaignId: string,
  t: LegacyTerritory,
  code: string,
  rows: LegacyRecord[],
) {
  return {
    campaignId,
    character: t.character,
    territory: t.name,
    code,
    instructions:
      "Use only what the named character learned. Fill date, source, description and optional terrain and landmark. Leave unsupported reports out. No numbers, secret details or monster counts. Use Ruins for a dungeon. Keep IDs and opened unchanged.",
    terrains,
    landmarks: landmarks.filter((l) => l !== "Dungeon"),
    reports: rows
      .filter((r) => eligible(t, r))
      .map((r) => ({
        ...reportIdentity(t, r),
        date: "",
        source: "",
        description: "",
        terrain: "",
        landmark: "",
      })),
  };
}

// Files are local evidence, never commands. Only the filled fields of an
// exact, eligible identity can be proposed. Reject conflicting duplicates.
export function readHistory(
  text: string,
  markdown: boolean,
  campaignId: string,
  t: LegacyTerritory,
  code: string,
  rows: LegacyRecord[],
): ReviewFile {
  const matches = new Map<string, Evidence>(),
    seen = new Set<string>();
  const candidates = new Map(
    rows.filter((r) => eligible(t, r)).map((r) => [r.id, r]),
  );
  let unmatched = 0;
  function add(id: string, entry: Evidence) {
    if (seen.has(id))
      throw Error(
        "More than one entry for " + id + ". Check the sources separately.",
      );
    seen.add(id);
    matches.set(JSON.stringify(reportIdentity(t, candidates.get(id)!)), entry);
  }
  if (markdown) {
    const section = text
      .split(/^##\s+Scouting and reveals\s*$/im)[1]
      ?.split(/^##\s+/m)[0];
    if (!section)
      throw Error(
        "Use the Scouting and reveals table from the territory history template.",
      );
    for (const line of section.split(/\r?\n/)) {
      if (!/^\s*\|/.test(line)) continue;
      const cols = line
        .trim()
        .slice(1)
        .split("|")
        .map((s) => s.trim());
      const [ref, mission, character, place, outcome, received, source] = cols;
      if (!ref || /^:?-{2,}|^event reference$/i.test(ref)) continue;
      const r = candidates.get(mission);
      const where = place?.split("/").map((s) => s.trim());
      if (
        !r ||
        (character !== r.characterId &&
          character !== t.character + " (" + r.characterId + ")") ||
        where?.length !== 3 ||
        where[0] !== "Damocles" ||
        where[1] !== code ||
        where[2] !== r.cellKey ||
        !source ||
        /^(unknown|n\/a|-|\[.+\])$/i.test(source) ||
        !outcome ||
        !received
      ) {
        unmatched++;
        continue;
      }
      add(mission, {
        citation: [ref, outcome, received, source].join(" · ").slice(0, 1000),
      });
    }
  } else {
    const data = JSON.parse(text);
    if (!data || data.campaignId !== campaignId || !Array.isArray(data.reports))
      throw Error("Use the report kit for this campaign.");
    for (const item of data.reports) {
      const r = candidates.get(item?.mission);
      if (
        !r ||
        Object.entries(reportIdentity(t, r)).some(([k, v]) => item[k] !== v)
      ) {
        unmatched++;
        continue;
      }
      const { date, description, source, landmark, terrain } = item;
      if (
        [date, description, source].some(
          (v) => typeof v !== "string" || !v.trim(),
        ) ||
        date.length > 60 ||
        source.length > 80 ||
        description.length > 500 ||
        unsafeSummary({ description, date, source }) ||
        (terrain && !terrains.includes(terrain)) ||
        (landmark && (!landmarks.includes(landmark) || landmark === "Dungeon"))
      ) {
        unmatched++;
        continue;
      }
      add(r.id, {
        draft: {
          date,
          source,
          description,
          landmark: landmark || undefined,
          terrain: terrain || undefined,
        },
      });
    }
  }
  return { matches, unmatched };
}
